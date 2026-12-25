#!/usr/bin/env python3
"""Adds the official alternate forms (Megas, regional forms, other varieties) to data/species.json, their Mega
Stones to data/items.json, and corrects evolutions that belong to a form and not to the ordinary species.

Reads PokeAPI's CSV tables (cached in .pokeapi-cache/csv) and tools/form-sources.json, which holds everything that is
not in PokeAPI: which varieties to leave out, which stone belongs to which form, and corrections ("fill").

A form's id is its dex number plus the part of its PokeAPI name after the species ("<dex>-mega", "<dex>-alola").
A form states its learnset only where it differs from its base species': one without "learnset" takes the base's
when the data is loaded, and Megas never have one of their own. Entries that exist keep what was written by hand;
only their learnset is dropped if it equals the base's, and missing evolutions and teachable moves are added.

Usage (from the project root): python3 tools/import-forms.py [--dry]
"""
import csv, json, os, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA, CACHE = os.path.join(REPO, "data"), os.path.join(REPO, ".pokeapi-cache", "csv")
SOURCE = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv"
TABLES = ["pokemon", "pokemon_species", "pokemon_forms", "pokemon_types", "pokemon_stats", "pokemon_abilities", "pokemon_moves",
          "pokemon_evolution", "evolution_triggers", "types", "abilities", "moves", "items", "item_names", "natures", "version_groups"]
GROUPS = ["scarlet-violet", "sword-shield", "ultra-sun-ultra-moon"]  # the first with level-up moves counts, as for the species
STATS = ["", "hp", "atk", "def", "spa", "spd", "spe"]
METHODS = {"2": "egg", "3": "tutor", "4": "machine"}
# what an evolution can ask for that the engine doesn't know
EXTRAS = {"held_item_id": "held_item", "known_move_type_id": "known_move_type", "location_id": "location",
          "minimum_affection": "min_affection", "minimum_beauty": "min_beauty", "needs_overworld_rain": "needs_overworld_rain",
          "party_species_id": "party_species", "party_type_id": "party_type", "relative_physical_stats": "relative_physical_stats",
          "time_of_day": "time_of_day", "trade_species_id": "trade_species", "turn_upside_down": "turn_upside_down",
          "used_move_id": "used_move", "minimum_damage_taken": "damage_taken", "minimum_steps": "steps", "needs_multiplayer": "multiplayer"}


def fetch(name):
    path = os.path.join(CACHE, name + ".csv")
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        with urllib.request.urlopen(f"{SOURCE}/{name}.csv", timeout=60) as r, open(path, "wb") as f:
            f.write(r.read())
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def load(name):
    with open(os.path.join(DATA, name), encoding="utf-8") as f:
        return json.load(f)


def save(name, value):
    with open(os.path.join(DATA, name), "w", encoding="utf-8") as f:
        json.dump(value, f, indent=2, ensure_ascii=False)
        f.write("\n")


def whole(x):
    """1.0 -> 1, the way the other tools write numbers"""
    return int(x) if x == int(x) else x


def main():
    with ThreadPoolExecutor(8) as ex:
        t = dict(zip(TABLES, ex.map(fetch, TABLES)))
    with open(os.path.join(REPO, "tools", "form-sources.json"), encoding="utf-8") as f:
        src = json.load(f)
    leave_out = re.compile("|".join(src["leaveOut"]))
    species, items = load("species.json"), load("items.json")
    by_id, item_ids = {s["id"]: s for s in species}, {i["id"] for i in items}
    known_moves = {m["id"] for m in load("moves.json")}

    name_of = {k: {r["id"]: r["identifier"] for r in t[k]} for k in ("types", "abilities", "moves", "items", "evolution_triggers", "natures", "version_groups", "pokemon_species")}
    dex = {r["id"]: r for r in t["pokemon_species"]}
    pokemon = {r["id"]: r for r in t["pokemon"]}

    # ---- our id for every variety we have or import
    ids = {}
    for p in t["pokemon"]:
        base = name_of["pokemon_species"][p["species_id"]]
        if p["is_default"] == "1":
            ids[p["id"]] = p["species_id"]
        elif p["identifier"] in src["keepId"]:
            ids[p["id"]] = src["keepId"][p["identifier"]]
        elif not leave_out.search(p["identifier"]):
            ids[p["id"]] = f"{p['species_id']}-{p['identifier'][len(base) + 1:]}"
    default_of = {p["species_id"]: ids[p["id"]] for p in t["pokemon"] if p["is_default"] == "1"}
    pokemon_of_form = {r["id"]: r["pokemon_id"] for r in t["pokemon_forms"] if r["is_default"] == "1"}

    by_pokemon = lambda table: (lambda out: [out.setdefault(r["pokemon_id"], []).append(r) for r in t[table]] and out)({})
    types, stats, abilities = by_pokemon("pokemon_types"), by_pokemon("pokemon_stats"), by_pokemon("pokemon_abilities")

    # ---- moves: the first of GROUPS with level-up moves
    groups = [next(k for k, v in name_of["version_groups"].items() if v == g) for g in GROUPS]
    wanted, rows = set(ids), {}
    for r in t["pokemon_moves"]:
        if r["pokemon_id"] in wanted and r["version_group_id"] in groups:
            rows.setdefault((r["pokemon_id"], r["version_group_id"]), []).append(r)

    def moves_of(pid):
        """(level-up list, {move: how} for the rest)"""
        for g in groups:
            mine = rows.get((pid, g), [])
            level = {(int(r["level"]), name_of["moves"][r["move_id"]]) for r in mine if r["pokemon_move_method_id"] == "1"}
            if level:
                rest = {}
                for r in mine:
                    if r["pokemon_move_method_id"] in METHODS:
                        rest.setdefault(name_of["moves"][r["move_id"]], METHODS[r["pokemon_move_method_id"]])
                return [{"level": a, "move": m} for a, m in sorted(level)], rest
        return [], {}

    # ---- evolutions
    form_id = lambda f: ids.get(pokemon_of_form.get(f, ""))
    links, region_bound = {}, []
    for r in t["pokemon_evolution"]:
        from_species = dex[r["evolved_species_id"]]["evolves_from_species_id"]
        a = form_id(r["required_pokemon_form_id"]) if r["required_pokemon_form_id"] else default_of.get(from_species)
        b = form_id(r["evolved_pokemon_form_id"]) if r["evolved_pokemon_form_id"] else default_of.get(r["evolved_species_id"])
        if not a or not b:
            continue  # a form that only looks different
        if r["region_id"]:
            region_bound.append((a, b))
            continue
        links.setdefault((a, b), []).append(r)

    def evolution(r, a, b):
        trig = name_of["evolution_triggers"][r["evolution_trigger_id"]]
        extras = [v for k, v in EXTRAS.items() if r[k] not in ("", "0")]
        gender = {"1": "F", "2": "M"}.get(r["gender_id"])
        target = by_id.get(b) or {}
        e = {"to": b}
        if trig == "level-up" and r["minimum_happiness"]:
            e.update(method="happiness", happiness=int(r["minimum_happiness"]))
        elif trig == "level-up" and r["minimum_level"]:
            gender = gender or target.get("genderLock")
            e.update(method="level_gender" if gender else "level", level=int(r["minimum_level"]), **({"gender": gender} if gender else {}))
        elif trig == "level-up" and r["known_move_id"]:
            e.update(method="level", level=1, knows=name_of["moves"][r["known_move_id"]], **({"gender": gender} if gender else {}))
        elif trig == "use-item":
            e.update(method="item", item=name_of["items"][r["trigger_item_id"]], **({"gender": gender} if gender else {}))
        elif trig == "trade" and not extras:
            e.update(method="item", item="linking-cord")  # the item that stands in for a trade
        else:
            to = name_of["pokemon_species"].get(b) or next(p["identifier"] for p in t["pokemon"] if ids.get(p["id"]) == b)
            e.update(method="flag", flag=f"evo-{to}")
            extras.insert(0, f"trigger={trig}")
        if r["nature_bitmask"]:  # bit n: the nature with the id n + 1
            e["natures"] = [name_of["natures"][str(n + 1)] for n in range(25) if int(r["nature_bitmask"]) >> n & 1]
        if extras:
            e["note"] = "unmodelled conditions: " + ", ".join(extras)
        return e

    def best(a, b):
        found = [evolution(r, a, b) for r in sorted(links[a, b], key=lambda r: r["is_default"] != "1")]
        return next((e for e in found if e["method"] != "flag" and "note" not in e), None) or next((e for e in found if e["method"] != "flag"), found[0])

    # ---- the forms
    added, touched = [], []
    base_moves = {}
    order = sorted((pid for pid in ids if pokemon[pid]["is_default"] != "1"), key=int)
    for pid in order:
        p, sid = pokemon[pid], ids[pid]
        root = by_id[p["species_id"]]
        fill = src["fill"].get(p["identifier"], {})
        own = by_id.get(sid)
        mega = bool(re.search(src["neverOwnMoves"], p["identifier"]))
        if own is None:
            slots = {int(r["slot"]): name_of["abilities"][r["ability_id"]] for r in abilities.get(pid, [])}
            suffix = sid[len(p["species_id"]) + 1:]
            rate = int(dex[p["species_id"]]["gender_rate"])
            own = {
                "id": sid, "baseDexId": int(p["species_id"]),
                "name": f"{root['name']} ({' '.join(w.capitalize() for w in suffix.split('-'))})",
                "types": [name_of["types"][r["type_id"]].capitalize() for r in sorted(types[pid], key=lambda r: int(r["slot"]))],
                "baseStats": {STATS[int(r["stat_id"])]: int(r["base_stat"]) for r in stats[pid] if int(r["stat_id"]) <= 6},
                "abilities": [slots[i] for i in (1, 2) if i in slots],
                "hiddenAbility": slots.get(3),
                "genderRatio": None if rate == -1 else whole((8 - rate) / 8),
                "learnset": None, "evolutions": [], "altForms": [],
                "catchRate": int(dex[p["species_id"]]["capture_rate"]),
                "baseExp": int(p["base_experience"] or root["baseExp"]),
                "weightKg": whole(int(p["weight"]) / 10),
                "baseSpecies": p["species_id"],
            }
            ev = {STATS[int(r["stat_id"])]: int(r["effort"]) for r in stats[pid] if int(r["stat_id"]) <= 6 and r["effort"] != "0"}
            if ev and ev != root.get("evYield"):
                own["evYield"] = ev
            own.update(fill)
            learnset, rest = ([], {}) if mega else moves_of(pid)
            species.append(own)
            by_id[sid] = own
            added.append(sid)
        else:
            learnset, rest = own.get("learnset", []), {} if mega else moves_of(pid)[1]
            if mega:
                learnset = []
                own.pop("learnset", None)
            touched.append(sid)
        if learnset and sorted((l["level"], l["move"]) for l in learnset) != sorted((l["level"], l["move"]) for l in root["learnset"]):
            unknown = sorted({l["move"] for l in learnset if l["move"] not in known_moves})
            if unknown:
                print(f"warning: {sid} learns moves that aren't in moves.json: {unknown}")
            own["learnset"] = [l for l in learnset if l["move"] in known_moves]
        elif own.get("learnset") is None or learnset:
            own.pop("learnset", None)
        base_moves[sid] = rest
        if sid not in root["altForms"]:
            root["altForms"].append(sid)

    # ---- forms PokeAPI only has as looks: the ordinary form's data under an id of their own
    for dexno, suffixes in src["looks"].items():
        root = by_id[dexno]
        for x in suffixes:
            sid = f"{dexno}-{x}"
            if sid in by_id:
                continue
            own = {k: v for k, v in root.items() if k not in ("id", "name", "learnset", "teachable", "altForms")}
            own = {"id": sid, "baseDexId": int(dexno), "name": f"{root['name']} ({x.capitalize()})", **own, "altForms": [], "baseSpecies": dexno}
            own["evolutions"] = [{**e, "to": f"{e['to']}-{x}" if f"{e['to']}-{x}" in by_id or x in src["looks"].get(e["to"], []) else e["to"]} for e in root["evolutions"]]
            species.append(own)
            by_id[sid] = own
            root["altForms"].append(sid)
            added.append(sid)

    # ---- fixed genders for species whose two genders are forms of their own
    for sid, g in src["genderLock"].items():
        by_id[sid]["genderLock"] = g

    # ---- evolutions of the forms, and of ordinary species with a target that has forms
    changed = []
    with_forms = {b for (a, b) in links} & set(ids.values())
    targets = {}
    for (a, b) in links:
        targets.setdefault(a, []).append(b)
    form_bound = {b.split("-")[0] for (a, b) in links if "-" in a or "-" in b}
    for a, tos in targets.items():
        s = by_id.get(a)
        if not s:
            continue
        mine = [best(a, b) for b in dict.fromkeys(tos) if b in by_id]
        if "-" in a:
            new = mine
        else:
            # ordinary species: only touch targets that are tied to a form somewhere
            old_way = {e["to"]: e["method"] for e in s["evolutions"]}
            take = {e["to"] for e in mine if e["to"].split("-")[0] in form_bound or (old_way.get(e["to"]) == "flag" and (e["method"] == "item" or "knows" in e)) or (e["method"] == "item" and "gender" in e)}
            new = [e for e in s["evolutions"] if e["to"] not in take and (e["to"].split("-")[0] not in form_bound or not e["to"].isdigit())]
            new = sorted(new + [e for e in mine if e["to"] in take], key=lambda e: ([str(x["to"]) for x in s["evolutions"]] + [e["to"]]).index(e["to"]))
        for e in new:  # the same conditions as another target (day or night, say): the form waits for a flag, which is asked first
            if not e["to"].isdigit() and any({**o, "to": e["to"]} == e for o in new if o is not e and o["to"].isdigit()):
                for k in ("level", "happiness", "item"):
                    e.pop(k, None)
                e.update(method="flag", flag="evo-" + next(p["identifier"] for p in t["pokemon"] if ids.get(p["id"]) == e["to"]))
        new.sort(key=lambda e: e["method"] != "flag" or e["to"].isdigit())
        if new != s["evolutions"]:
            changed.append((a, s["evolutions"], new))
            s["evolutions"] = new
    for a, s in by_id.items():  # targets only a form reaches
        if a.isdigit():
            keep = [e for e in s["evolutions"] if not (e["to"].isdigit() and e["to"] in form_bound and (a, e["to"]) not in links)]
            if keep != s["evolutions"]:
                changed.append((a, s["evolutions"], keep))
                s["evolutions"] = keep

    # ---- teachable moves; egg moves pass down the line
    parents = {}
    for s in species:
        for e in s["evolutions"]:
            parents.setdefault(e["to"], []).append(s["id"])

    def eggs(sid, seen=()):
        mine = {m for m, how in base_moves.get(sid, {}).items() if how == "egg"} | set(by_id[sid].get("teachable", {}).get("egg", []))
        for par in parents.get(sid, []):
            if par not in seen:
                mine |= eggs(par, (*seen, sid))
        return mine

    for sid, rest in base_moves.items():
        own, root = by_id[sid], by_id[str(by_id[sid]["baseDexId"])]
        if own.get("teachable") or not rest:
            continue
        level = {l["move"] for l in own.get("learnset", root["learnset"])}
        full = dict(rest)
        for m in eggs(sid):
            full.setdefault(m, "egg")
        teach = {}
        for m, how in sorted(full.items()):
            if m not in level and m in known_moves:
                teach.setdefault(how, []).append(m)
        teach = {k: teach[k] for k in ("machine", "egg", "tutor") if k in teach}
        if teach != root.get("teachable"):
            own["teachable"] = teach

    # ---- Mega Stones
    english = {r["item_id"]: r["name"] for r in t["item_names"] if r["local_language_id"] == "9"}
    item_row = {r["identifier"]: r["id"] for r in t["items"]}
    pid_of = {name: next(p["id"] for p in t["pokemon"] if p["species_id"] == sid and p["is_default"] == "1") for sid, name in name_of["pokemon_species"].items()}
    pid_of.update({p["identifier"]: p["id"] for p in t["pokemon"]})
    new_stones = 0
    for stone, pairs in src["megaStones"].items():
        made = [{"baseForm": ids[pid_of[a]], "megaForm": ids[pid_of[b]]} for a, b in pairs]
        for m in made:
            by_id[m["megaForm"]]["requiredItem"] = stone
        if stone in item_ids:
            continue
        items.append({"id": stone, "name": english.get(item_row[stone], stone.replace("-", " ").title()), "category": "megaStone",
                      "megaStone": {**made[0], **({"others": made[1:]} if made[1:] else {}), **src["stoneFill"].get(stone, {})}, "fling": {"power": 80}})
        new_stones += 1
    needed = sorted({e["item"] for s in species for e in s["evolutions"] if e.get("item")} - {i["id"] for i in items})
    for i in needed:
        items.append({"id": i, "name": english.get(item_row[i], i.replace("-", " ").title()), "category": "evolution", "stub": True, "fling": {"power": 30}})

    print(f"{len(added)} forms added, {len(touched)} already there, {new_stones} Mega Stones, evolution items added: {needed}")
    print("only in their own region (no way to evolve into them here):", ", ".join(f"{a} -> {b}" for a, b in dict.fromkeys(region_bound)))
    for a, old, new in changed:
        print(f"evolutions of {a} {by_id[a]['name']}:\n    was {json.dumps(old, ensure_ascii=False)}\n    now {json.dumps(new, ensure_ascii=False)}")
    if "--dry" not in sys.argv:
        save("species.json", species)
        save("items.json", items)


if __name__ == "__main__":
    main()
