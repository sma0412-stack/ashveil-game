#!/usr/bin/env python3
"""Adds TM/HM, egg and tutor moves to data/species.json as each species' "teachable" list.

Each species gets {"machine": [ids], "egg": [ids], "tutor": [ids]} (empty lists left out) from the same game
(version group) its level-up learnset came from (data/fetch-report.json versionGroupBySpecies), so the
moves are legal together in one game. Egg moves are also inherited down evolution lines (a creature
can carry the egg moves of the species it evolved from). Only the numbered species get a list here: forms keep
the one tools/import-forms.py gave them, or fall back to their base species' at runtime (GameData.teachableMoves).

Moves that aren't in data/moves.json are left out and listed; fetch them with
  python3 tools/fetch_1025_species.py --extras-only --mirror --moves a,b,c
then run this again.

Usage (from the project root): python3 tools/import-learnsets.py [--mirror]
Reads .pokeapi-cache/ and fetches what is missing (from PokeAPI, or its GitHub mirror with --mirror).
"""
import importlib.util, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("fetch", os.path.join(HERE, "fetch_1025_species.py"))
fetch = importlib.util.module_from_spec(spec); spec.loader.exec_module(fetch)
REPO = os.path.dirname(HERE)
DATA = os.path.join(REPO, "data")
METHODS = ("machine", "egg", "tutor")


def main():
    mirror = "--mirror" in sys.argv
    api = fetch.Api(fetch.MIRROR if mirror else fetch.API, os.path.join(REPO, ".pokeapi-cache"), index_json=mirror)
    species = json.load(open(os.path.join(DATA, "species.json")))
    groups = json.load(open(os.path.join(DATA, "fetch-report.json")))["versionGroupBySpecies"]
    known = {m["id"] for m in json.load(open(os.path.join(DATA, "moves.json")))}
    by_id = {s["id"]: s for s in species}
    missing, counts = set(), {m: 0 for m in METHODS}

    def payload(s):
        return api.get(f"pokemon/{s['id']}") if s["id"].isdigit() else None

    def group_for(s):
        return groups.get(s["id"])

    own = {}
    for s in species:
        p, g = payload(s), group_for(s)
        if not p or not g:
            continue
        out = {}
        for m in p["moves"]:
            name = m["move"]["name"]
            for d in m["version_group_details"]:
                meth = d["move_learn_method"]["name"]
                if d["version_group"]["name"] != g or meth not in METHODS:
                    continue
                if name not in known:
                    missing.add(name)
                    continue
                out.setdefault(name, meth)
        own[s["id"]] = out

    # egg moves pass down evolution lines
    parents = {}
    for s in species:
        for e in s.get("evolutions", []):
            parents.setdefault(str(e["to"]), []).append(s["id"])

    def eggs_of(sid, seen):
        if sid in seen:
            return set()
        seen.add(sid)
        s = by_id[sid]
        mine = {m for m, meth in own.get(sid, {}).items() if meth == "egg"} | (set() if sid.isdigit() else set(s.get("teachable", {}).get("egg", [])))
        for par in parents.get(sid, []):
            mine |= eggs_of(par, seen)
        return mine

    for s in species:
        if s["id"] not in own:
            if s["id"].isdigit():
                s.pop("teachable", None)
            continue
        moves = dict(own[s["id"]])
        for m in eggs_of(s["id"], set()):
            moves.setdefault(m, "egg")
        level_up = {l["move"] for l in s.get("learnset", [])}
        t = {}
        for m, meth in sorted(moves.items()):
            if m not in level_up:
                t.setdefault(meth, []).append(m)
                counts[meth] += 1
        s["teachable"] = {k: t[k] for k in METHODS if k in t}

    with open(os.path.join(DATA, "species.json"), "w") as f:
        json.dump(species, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"teachable moves: {counts} across {len(own)} species")
    if missing:
        print(f"{len(missing)} moves not in data/moves.json were left out: {','.join(sorted(missing))}")


if __name__ == "__main__":
    main()
