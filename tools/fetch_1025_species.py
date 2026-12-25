#!/usr/bin/env python3
"""
fetch_1025_species.py

Builds the engine's canonical data files from PokeAPI (https://pokeapi.co), then runs the
Ashveil converter so base species and Ashveil forms validate together.

Writes (merging with what is already there; fetched ids replace, everything else is kept):
  data/species.json     from pokemon/{id} + pokemon-species/{id} + evolution-chain/{id}
  data/moves.json       from move/{slug} for every move in any learnset
  data/abilities.json   from ability/{slug} for every referenced ability (hooks empty, marked stub)
  data/typechart.json   from type/{id}
  data/natures.json     from nature/{id}
Then runs: npx tsx tools/convert-ashveil.ts --data <data dir>

Learnsets use ONE version group per species, the first of VERSION_GROUPS that has level-up data
for it. The chosen group is recorded per species in data/fetch-report.json.

Usage (from the project root, on your own machine):
  python3 tools/fetch_1025_species.py                # all 1025, cached in .pokeapi-cache/
  python3 tools/fetch_1025_species.py --limit 151    # quicker partial run
  python3 tools/fetch_1025_species.py --no-convert   # skip the converter step

Alternate forms and Megas (not fetched by default), plus moves/abilities outside the learnsets:
  python3 tools/fetch_1025_species.py --extras-only \
      --forms necrozma-dusk-mane,thundurus-therian,salamence-mega=salamencite \
      --moves supercell-slam,scorching-sands --abilities gorilla-tactics --items leftovers
  A form "name=stone" also creates the Mega stone item. Forms get ids like "800-dusk-mane"
  and "373-mega" and point at their base species.

If pokeapi.co is unreachable, --mirror reads PokeAPI's static copy on GitHub instead
(raw.githubusercontent.com/PokeAPI/api-data), which has the same payloads.

Needs Python 3.8+ and Node (for the converter). No third-party packages.
macOS python.org builds: if you get SSL certificate errors, run
  "/Applications/Python 3.x/Install Certificates.command" once.
"""
import argparse
import datetime
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = "https://pokeapi.co/api/v2"
MIRROR = "https://raw.githubusercontent.com/PokeAPI/api-data/master/data/api/v2"
VERSION_GROUPS = ["scarlet-violet", "sword-shield", "ultra-sun-ultra-moon"]
USER_AGENT = "TamerEngineDataBuilder/2.0"

STAT_MAP = {"hp": "hp", "attack": "atk", "defense": "def", "special-attack": "spa", "special-defense": "spd", "speed": "spe"}
BOOST_MAP = {**STAT_MAP, "accuracy": "acc", "evasion": "eva"}
TARGET_MAP = {
    "selected-pokemon": "normal", "selected-pokemon-me-first": "normal", "random-opponent": "normal",
    "all-opponents": "allAdjacentFoes", "all-other-pokemon": "allAdjacent",
    "user": "self", "user-or-ally": "self", "specific-move": "self", "fainting-pokemon": "self",
    "ally": "ally", "users-field": "allySide", "user-and-allies": "allySide", "all-allies": "allySide",
    "opponents-field": "foeSide", "entire-field": "field", "all-pokemon": "field",
}
SELF_TARGETS = {"user", "users-field", "user-and-allies", "all-allies", "user-or-ally"}
AILMENTS = {"burn": "brn", "paralysis": "par", "poison": "psn", "sleep": "slp", "freeze": "frz"}
VOLATILES = {
    # only volatiles the engine defines (data/standard_fields.json "volatiles", or built in)
    "infatuation": "infatuation", "torment": "torment", "confusion": "confusion", "leech-seed": "leech-seed",
    "yawn": "yawn", "disable": "disable", "trap": "bound", "perish-song": "perish-song", "ingrain": "ingrain",
}
SKIP_TYPES = {"unknown", "shadow", "stellar"}
EVO_EXTRA_CONDITIONS = [
    "held_item", "known_move", "known_move_type", "location", "min_affection", "min_beauty",
    "needs_overworld_rain", "party_species", "party_type", "relative_physical_stats",
    "time_of_day", "trade_species", "turn_upside_down",
]


# ---------------------------------------------------------------- HTTP with on-disk cache
class Api:
    def __init__(self, base, cache_dir, index_json=False):
        self.base = base.rstrip("/")
        self.index_json = index_json  # static mirror layout: <path>/index.json
        self.cache_dir = cache_dir
        if cache_dir:
            os.makedirs(cache_dir, exist_ok=True)

    def numeric_path(self, path):
        """The static mirror only has numeric paths; 'move/tackle' -> 'move/33' via the list index."""
        parts = path.split("/")
        if len(parts) != 2 or parts[1].isdigit():
            return path
        resource, name = parts
        if not hasattr(self, "_indexes"):
            self._indexes = {}
        if resource not in self._indexes:
            listing = self.get(resource) or {}
            self._indexes[resource] = {r["name"]: self.path_of(r["url"]) for r in listing.get("results", [])}
        return self._indexes[resource].get(name)

    def path_of(self, url):
        """Turns a full PokeAPI url into a path like 'evolution-chain/1'."""
        marker = "/api/v2/"
        if marker in url:
            url = url.split(marker, 1)[1]
        return url.strip("/")

    def get(self, path):
        path = path.strip("/")
        if self.index_json:
            path = self.numeric_path(path)
            if path is None:
                return None
        cache_file = os.path.join(self.cache_dir, path.replace("/", "__") + ".json") if self.cache_dir else None
        if cache_file and os.path.exists(cache_file):
            with open(cache_file, encoding="utf-8") as f:
                return json.load(f)
        url = f"{self.base}/{path}/index.json" if self.index_json else f"{self.base}/{path}"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=20) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                break
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return None
                if attempt == 3:
                    raise RuntimeError(f"GET {url} failed: HTTP {e.code}")
            except (FileNotFoundError, IsADirectoryError):
                return None  # file:// fixtures
            except urllib.error.URLError as e:
                if isinstance(e.reason, (FileNotFoundError, IsADirectoryError)) or url.startswith("file:"):
                    return None
                if attempt == 3:
                    raise RuntimeError(f"GET {url} failed: {e}")
            time.sleep(1.5 * (attempt + 1))
        if cache_file:
            with open(cache_file, "w", encoding="utf-8") as f:
                json.dump(data, f)
        return data


def english(entries, key="name", fallback=""):
    for e in entries or []:
        if e.get("language", {}).get("name") == "en":
            return e.get(key) or fallback
    return fallback


def id_from_url(url):
    return int(url.rstrip("/").split("/")[-1])


def cap(slug):
    return slug[:1].upper() + slug[1:]


# ---------------------------------------------------------------- species
def build_learnset(pokemon):
    for vg in VERSION_GROUPS:
        entries = set()
        for m in pokemon.get("moves", []):
            for d in m.get("version_group_details", []):
                if d["version_group"]["name"] == vg and d["move_learn_method"]["name"] == "level-up":
                    # level 0 = learned on evolution (the engine teaches these when evolving)
                    entries.add((int(d["level_learned_at"]), m["move"]["name"]))
        if entries:
            return vg, [{"level": lv, "move": mv} for lv, mv in sorted(entries)]
    return None, []


def map_evolution(det, to_id, to_slug):
    trig = det.get("trigger", {}).get("name")
    extras = [k for k in EVO_EXTRA_CONDITIONS if det.get(k)]
    gender = {1: "F", 2: "M"}.get(det.get("gender"))
    evo = {"to": str(to_id)}
    if trig == "level-up" and det.get("min_happiness"):
        evo.update(method="happiness", happiness=det["min_happiness"])
    elif trig == "level-up" and det.get("min_level") and gender:
        evo.update(method="level_gender", level=det["min_level"], gender=gender)
    elif trig == "level-up" and det.get("min_level"):
        evo.update(method="level", level=det["min_level"])
    elif trig == "level-up" and det.get("known_move"):
        evo.update(method="level", level=1, knows=det["known_move"]["name"], **({"gender": gender} if gender else {}))
        extras.remove("known_move")
    elif trig == "use-item" and det.get("item"):
        evo.update(method="item", item=det["item"]["name"], **({"gender": gender} if gender else {}))
    else:
        evo.update(method="flag", flag=f"evo-{to_slug}")
        extras.insert(0, f"trigger={trig}")
    if extras:
        evo["note"] = "unmodelled conditions: " + ", ".join(extras)
    return evo


def evolutions_from_chain(chain, wanted_ids):
    """Returns {from_species_id: [evolution, ...]}."""
    out = {}

    def walk(node):
        from_id = id_from_url(node["species"]["url"])
        for child in node.get("evolves_to", []):
            to_id = id_from_url(child["species"]["url"])
            details = child.get("evolution_details") or [{}]
            # prefer a detail the engine can model directly
            mapped = [map_evolution(d, to_id, child["species"]["name"]) for d in details]
            best = next((m for m in mapped if m["method"] != "flag" and "note" not in m), mapped[0])
            if to_id in wanted_ids and from_id in wanted_ids:
                out.setdefault(from_id, []).append(best)
            walk(child)

    walk(chain["chain"])
    return out


def build_species(pokemon, species, evolutions):
    abilities = sorted(pokemon["abilities"], key=lambda a: a["slot"])
    rate = species.get("gender_rate", -1)
    learn_vg, learnset = build_learnset(pokemon)
    entry = {
        "id": str(pokemon["id"]),
        "baseDexId": species["id"],
        "name": english(species.get("names"), fallback=cap(species["name"])),
        "types": [cap(t["type"]["name"]) for t in sorted(pokemon["types"], key=lambda t: t["slot"])],
        "baseStats": {STAT_MAP[s["stat"]["name"]]: s["base_stat"] for s in pokemon["stats"] if s["stat"]["name"] in STAT_MAP},
        "abilities": [a["ability"]["name"] for a in abilities if not a["is_hidden"]],
        "hiddenAbility": next((a["ability"]["name"] for a in abilities if a["is_hidden"]), None),
        "genderRatio": None if rate == -1 else (8 - rate) / 8,
        "learnset": learnset,
        "evolutions": evolutions,
        "altForms": [],
        "catchRate": species.get("capture_rate"),
        "baseExp": pokemon.get("base_experience") or 60,
        "weightKg": (pokemon.get("weight") or 0) / 10,  # PokeAPI gives hectograms
    }
    return entry, learn_vg


def build_form(pokemon, species):
    """A non-default variety (regional form, Mega, alternate forme) as a form of its dex species."""
    dex = species["id"]
    base_slug = species["name"]
    suffix = pokemon["name"][len(base_slug) + 1:] if pokemon["name"].startswith(base_slug + "-") else pokemon["name"]
    entry, vg = build_species(pokemon, species, [])
    base_name = entry["name"]
    entry.update({
        "id": f"{dex}-{suffix}",
        "name": f"{base_name} ({' '.join(w.capitalize() for w in suffix.split('-'))})",
        "baseSpecies": str(dex),
    })
    return entry, vg


# ---------------------------------------------------------------- moves / abilities / types / natures
def build_move(raw, warnings):
    meta = raw.get("meta") or {}
    target_name = raw["target"]["name"]
    target = TARGET_MAP.get(target_name)
    if target is None:
        warnings.append(f"move {raw['name']}: unknown target '{target_name}', using 'normal'")
        target = "normal"
    effects = []
    ailment = (meta.get("ailment") or {}).get("name")
    a_chance = meta.get("ailment_chance") or 0
    if ailment in AILMENTS:
        e = {"type": "status", "status": AILMENTS[ailment]}
        if a_chance:
            e["chance"] = a_chance
        effects.append(e)
    elif ailment in VOLATILES:
        e = {"type": "volatile", "volatile": VOLATILES[ailment]}
        if a_chance:
            e["chance"] = a_chance
        effects.append(e)
    if meta.get("flinch_chance"):
        effects.append({"type": "volatile", "volatile": "flinch", "chance": meta["flinch_chance"]})
    changes = {BOOST_MAP[c["stat"]["name"]]: c["change"] for c in raw.get("stat_changes", []) if c["stat"]["name"] in BOOST_MAP}
    if changes:
        cat = (meta.get("category") or {}).get("name", "")
        who = "self" if cat == "damage+raise" or target_name in SELF_TARGETS else "target"
        e = {"type": "stat", "target": who, "stats": changes}
        if meta.get("stat_chance"):
            e["chance"] = meta["stat_chance"]
        effects.append(e)
    drain = meta.get("drain") or 0
    if drain > 0:
        effects.append({"type": "drain", "percentOfDamage": drain / 100})
    elif drain < 0:
        effects.append({"type": "recoil", "percentOfDamage": -drain / 100})
    if (meta.get("healing") or 0) > 0:
        effects.append({"type": "heal", "percent": meta["healing"] / 100})
    multi = None
    if meta.get("min_hits") and meta.get("max_hits"):
        lo, hi = meta["min_hits"], meta["max_hits"]
        multi = {"hits": lo} if lo == hi else {"min": lo, "max": hi}
    desc = english(raw.get("effect_entries"), key="short_effect").replace("$effect_chance", str(raw.get("effect_chance") or ""))
    return {
        "id": raw["name"],
        "name": english(raw.get("names"), fallback=cap(raw["name"])),
        "type": cap(raw["type"]["name"]),
        "category": raw["damage_class"]["name"],
        "power": raw.get("power") or 0,
        "accuracy": raw.get("accuracy"),
        "pp": raw.get("pp") or 5,
        "priority": raw.get("priority", 0),
        "target": target,
        "critRate": meta.get("crit_rate") or 0,
        "multiHit": multi,
        "onHitEffects": effects,
        # PokeAPI exposes no move flags (contact, sound, wind...). Add them by hand where abilities need them.
        "flags": [],
        "description": desc,
    }


def build_ability(raw):
    return {
        "id": raw["name"],
        "name": english(raw.get("names"), fallback=cap(raw["name"])),
        "description": english(raw.get("effect_entries"), key="short_effect"),
        # Behaviour isn't in PokeAPI: hooks stay empty until written by hand.
        "hooks": {},
        "stub": True,
    }


def build_typechart(type_payloads):
    types, chart = [], {}
    for t in type_payloads:
        if t["name"] in SKIP_TYPES:
            continue
        name = cap(t["name"])
        types.append(name)
        rel = t["damage_relations"]
        row = {}
        for key, mult in (("double_damage_to", 2), ("half_damage_to", 0.5), ("no_damage_to", 0)):
            for d in rel.get(key, []):
                if d["name"] not in SKIP_TYPES:
                    row[cap(d["name"])] = mult
        chart[name] = row
    return {"types": types, "chart": chart, "airborneTypes": ["Flying"] if "Flying" in types else []}


def build_nature(raw):
    inc = (raw.get("increased_stat") or {}).get("name")
    dec = (raw.get("decreased_stat") or {}).get("name")
    plus, minus = STAT_MAP.get(inc), STAT_MAP.get(dec)
    if plus == minus:
        plus = minus = None
    return {"id": raw["name"], "name": english(raw.get("names"), fallback=cap(raw["name"])), "plus": plus, "minus": minus}


# ---------------------------------------------------------------- merge + write
def load(path, default):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return default


def merge_by_id(fetched, existing, fetched_first=True):
    ids = {str(e["id"]) for e in fetched}
    kept = [e for e in existing if str(e["id"]) not in ids]
    return fetched + kept if fetched_first else kept + fetched


def write_json(path, value):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(value, f, indent=2, ensure_ascii=False)
        f.write("\n")


def pmap(fn, items, workers):
    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(fn, items))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default=os.path.join(REPO, "data"))
    ap.add_argument("--limit", type=int, default=1025, help="fetch dex ids 1..N")
    ap.add_argument("--base-url", default=API, help="API root (a file:// URL works for offline fixtures)")
    ap.add_argument("--cache-dir", default=os.path.join(REPO, ".pokeapi-cache"))
    ap.add_argument("--no-cache", action="store_true")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--no-convert", action="store_true", help="don't run tools/convert-ashveil.ts afterwards")
    ap.add_argument("--no-backup", action="store_true")
    ap.add_argument("--mirror", action="store_true", help="read PokeAPI's static GitHub mirror instead of pokeapi.co")
    ap.add_argument("--forms", default="", help="comma list of variety names, e.g. golem-alola,salamence-mega=salamencite")
    ap.add_argument("--moves", default="", help="comma list of extra move names to fetch")
    ap.add_argument("--abilities", default="", help="comma list of extra ability names to fetch")
    ap.add_argument("--items", default="", help="comma list of extra item names (written as stub held items)")
    ap.add_argument("--extras-only", action="store_true", help="fetch only --forms/--moves/--abilities and merge them in")
    args = ap.parse_args(argv)

    base_url = MIRROR if args.mirror and args.base_url == API else args.base_url
    api = Api(base_url, None if args.no_cache else args.cache_dir, index_json=args.mirror)
    if args.extras_only:
        return fetch_extras(args, api)
    data_dir = os.path.abspath(args.data)
    warnings = []
    ids = list(range(1, args.limit + 1))

    print(f"Fetching {len(ids)} species (pokemon + pokemon-species)...")
    pokemon = pmap(lambda i: api.get(f"pokemon/{i}"), ids, args.workers)
    species_raw = pmap(lambda i: api.get(f"pokemon-species/{i}"), ids, args.workers)
    pairs = [(p, s) for p, s in zip(pokemon, species_raw) if p and s]
    missing = [i for i, p, s in zip(ids, pokemon, species_raw) if not (p and s)]
    if missing:
        warnings.append(f"{len(missing)} dex ids returned 404 and were skipped: {missing[:20]}")
    wanted = {p["id"] for p, _ in pairs}

    chain_paths = sorted({api.path_of(s["evolution_chain"]["url"]) for _, s in pairs if s.get("evolution_chain")})
    print(f"Fetching {len(chain_paths)} evolution chains...")
    evo_map = {}
    for chain in pmap(api.get, chain_paths, args.workers):
        if chain:
            evo_map.update(evolutions_from_chain(chain, wanted))

    species_out, vg_used = [], {}
    for p, s in pairs:
        entry, vg = build_species(p, s, evo_map.get(p["id"], []))
        species_out.append(entry)
        vg_used[entry["id"]] = vg
        if vg is None:
            warnings.append(f"species {entry['id']} ({entry['name']}): no level-up data in {VERSION_GROUPS}")

    # Ashveil authoring files contribute references too (standard moves/abilities they use)
    ash_species = load(os.path.join(data_dir, "ashveil_species.json"), [])
    ash_moves = load(os.path.join(data_dir, "ashveil_moves.json"), {})
    ash_abilities = load(os.path.join(data_dir, "ashveil_abilities.json"), {})

    move_ids = {l["move"] for s in species_out for l in s["learnset"]}
    ability_ids = {a for s in species_out for a in s["abilities"] + ([s["hiddenAbility"]] if s["hiddenAbility"] else [])}
    for s in ash_species:
        move_ids |= {str(l["move"]) for l in s.get("learnset", [])}
        move_ids |= {e["onEvolveMove"] for e in s.get("evolutions", []) if e.get("onEvolveMove")}
        ability_ids |= set(s.get("abilities", [])) | ({s["hiddenAbility"]} if s.get("hiddenAbility") else set())
        if s.get("ability"):
            ability_ids.add(s["ability"])
        forms = s.get("altForms") if isinstance(s.get("altForms"), dict) else {}
        ability_ids |= {f["ability"] for f in forms.values() if f.get("ability")}
    move_ids -= set(ash_moves)
    ability_ids -= set(ash_abilities)

    print(f"Fetching {len(move_ids)} moves and {len(ability_ids)} abilities...")
    moves_raw = pmap(lambda m: api.get(f"move/{m}"), sorted(move_ids), args.workers)
    abilities_raw = pmap(lambda a: api.get(f"ability/{a}"), sorted(ability_ids), args.workers)
    moves_out = [build_move(m, warnings) for m in moves_raw if m]
    abilities_out = [build_ability(a) for a in abilities_raw if a]
    not_found = sorted(set(move_ids) - {m["id"] for m in moves_out}) + sorted(set(ability_ids) - {a["id"] for a in abilities_out})
    if not_found:
        warnings.append(f"{len(not_found)} referenced moves/abilities not found in the API (the converter will stub them): {not_found[:20]}")

    print("Fetching types and natures...")
    types_raw = [t for t in pmap(lambda i: api.get(f"type/{i}"), range(1, 20), args.workers) if t]
    natures_raw = [n for n in pmap(lambda i: api.get(f"nature/{i}"), range(1, 26), args.workers) if n]

    # ---- merge with existing files (fetched ids win; custom entries are kept)
    paths = {n: os.path.join(data_dir, f"{n}.json") for n in ("species", "moves", "abilities", "typechart", "natures")}
    if not args.no_backup:
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        bdir = os.path.join(data_dir, ".backup", stamp)
        os.makedirs(bdir, exist_ok=True)
        for p in paths.values():
            if os.path.exists(p):
                shutil.copy2(p, bdir)
        print(f"Backed up current files to {bdir}")

    write_json(paths["species"], merge_by_id(species_out, load(paths["species"], [])))
    write_json(paths["moves"], merge_by_id(moves_out, load(paths["moves"], [])))
    old_abilities = load(paths["abilities"], [])
    hand_written = {str(a["id"]) for a in old_abilities if not a.get("stub")}  # hooks written by hand survive re-runs
    write_json(paths["abilities"], merge_by_id([a for a in abilities_out if a["id"] not in hand_written], old_abilities))
    if natures_raw:
        write_json(paths["natures"], merge_by_id([build_nature(n) for n in natures_raw], load(paths["natures"], [])))
    if types_raw:
        tc = build_typechart(types_raw)
        old = load(paths["typechart"], {"types": [], "chart": {}, "airborneTypes": []})
        types_official = set(tc["types"])
        for t in old.get("types", []):  # keep custom types so custom content still validates
            if t not in tc["types"]:
                tc["types"].append(t)
                tc["chart"].setdefault(t, old.get("chart", {}).get(t, {}))
        tc["airborneTypes"] = sorted(set(tc["airborneTypes"]) | set(old.get("airborneTypes", [])))
        for attacker, row in old.get("chart", {}).items():  # and what the official types do to them
            for d, mult in row.items():
                if d not in types_official:
                    tc["chart"].setdefault(attacker, {})[d] = mult
        for key, value in old.items():  # immunities to statuses and flags, the Shadow type
            tc.setdefault(key, value)
        write_json(paths["typechart"], tc)

    from collections import Counter
    report = {
        "generatedAt": datetime.datetime.now().isoformat(timespec="seconds"),
        "versionGroupPreference": VERSION_GROUPS,
        "versionGroupCounts": dict(Counter(v or "none" for v in vg_used.values())),
        "versionGroupBySpecies": vg_used,
        "warnings": warnings,
    }
    write_json(os.path.join(data_dir, "fetch-report.json"), report)
    print(f"Wrote {len(species_out)} species, {len(moves_out)} moves, {len(abilities_out)} abilities. "
          f"Version groups used: {report['versionGroupCounts']}")
    for w in warnings[:15]:
        print("warning:", w)
    if len(warnings) > 15:
        print(f"... {len(warnings) - 15} more warnings in fetch-report.json")

    if args.no_convert:
        return 0
    print("Running Ashveil converter + validator...")
    npx = "npx.cmd" if os.name == "nt" else "npx"
    r = subprocess.run([npx, "tsx", "tools/convert-ashveil.ts", "--data", data_dir], cwd=REPO)
    return r.returncode


def split_list(v):
    return [x.strip() for x in (v or "").split(",") if x.strip()]


def fetch_extras(args, api):
    """Fetches named forms, moves and abilities and merges them into the existing data files."""
    data_dir = os.path.abspath(args.data)
    warnings = []
    form_specs = [f.split("=", 1) if "=" in f else [f, None] for f in split_list(args.forms)]
    paths = {n: os.path.join(data_dir, f"{n}.json") for n in ("species", "moves", "abilities", "items")}
    species = load(paths["species"], [])
    by_id = {str(s["id"]): s for s in species}

    forms_out, items_out, move_ids, ability_ids = [], [], set(split_list(args.moves)), set(split_list(args.abilities))
    print(f"Fetching {len(form_specs)} forms...")
    pokes = pmap(lambda fs: api.get(f"pokemon/{fs[0]}"), form_specs, args.workers)
    for (name, stone), p in zip(form_specs, pokes):
        if not p:
            warnings.append(f"form {name}: not found")
            continue
        sp = api.get(api.path_of(p["species"]["url"]))
        entry, _ = build_form(p, sp)
        if stone:
            entry["requiredItem"] = stone
            item = api.get(f"item/{stone}")
            items_out.append({
                "id": stone,
                "name": english((item or {}).get("names"), fallback=cap(stone)),
                "category": "megaStone",
                "megaStone": {"baseForm": entry["baseSpecies"], "megaForm": entry["id"]},
            })
            if not item:
                warnings.append(f"item {stone}: not found, created with a generated name")
        forms_out.append(entry)
        base = by_id.get(entry["baseSpecies"])
        if base is None:
            warnings.append(f"form {entry['id']}: base species {entry['baseSpecies']} is not in species.json")
        elif entry["id"] not in base.setdefault("altForms", []):
            base["altForms"].append(entry["id"])
        move_ids |= {l["move"] for l in entry["learnset"]}
        ability_ids |= set(entry["abilities"]) | ({entry["hiddenAbility"]} if entry["hiddenAbility"] else set())

    existing_moves = {str(m["id"]) for m in load(paths["moves"], [])}
    existing_abilities = {str(a["id"]) for a in load(paths["abilities"], [])}
    explicit_moves, explicit_abilities = set(split_list(args.moves)), set(split_list(args.abilities))
    move_ids = {m for m in move_ids if m in explicit_moves or m not in existing_moves}
    ability_ids = {a for a in ability_ids if a in explicit_abilities or a not in existing_abilities}
    print(f"Fetching {len(move_ids)} moves and {len(ability_ids)} abilities...")
    moves_out = [build_move(m, warnings) for m in pmap(lambda m: api.get(f"move/{m}"), sorted(move_ids), args.workers) if m]
    abilities_out = [build_ability(a) for a in pmap(lambda a: api.get(f"ability/{a}"), sorted(ability_ids), args.workers) if a]
    extra_items = split_list(args.items)
    for name, raw in zip(extra_items, pmap(lambda i: api.get(f"item/{i}"), extra_items, args.workers)):
        if not raw:
            warnings.append(f"item {name}: not found")
            continue
        items_out.append({
            "id": name,
            "name": english(raw.get("names"), fallback=cap(name)),
            "category": "held",
            "description": english(raw.get("effect_entries"), key="short_effect"),
            # behaviour isn't in PokeAPI: fill in "held" by hand, then drop "stub"
            "held": {},
            "stub": True,
        })
    for m in sorted(move_ids - {x["id"] for x in moves_out}):
        warnings.append(f"move {m}: not found")
    for a in sorted(ability_ids - {x["id"] for x in abilities_out}):
        warnings.append(f"ability {a}: not found")

    if not args.no_backup:
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        bdir = os.path.join(data_dir, ".backup", stamp)
        os.makedirs(bdir, exist_ok=True)
        for p in paths.values():
            if os.path.exists(p):
                shutil.copy2(p, bdir)
        print(f"Backed up current files to {bdir}")
    # forms go after existing species so file order stays stable; abilities never overwrite hand-written hooks
    write_json(paths["species"], merge_by_id(forms_out, species, fetched_first=False))
    write_json(paths["moves"], merge_by_id(moves_out, load(paths["moves"], []), fetched_first=False))
    kept_abilities = load(paths["abilities"], [])
    hand_written = {str(a["id"]) for a in kept_abilities if not a.get("stub")}
    write_json(paths["abilities"], merge_by_id([a for a in abilities_out if a["id"] not in hand_written], kept_abilities, fetched_first=False))
    if items_out:
        kept_items = load(paths["items"], [])
        hand_items = {str(i["id"]) for i in kept_items if not i.get("stub")}
        write_json(paths["items"], merge_by_id([i for i in items_out if i["id"] not in hand_items], kept_items, fetched_first=False))
    print(f"Merged {len(forms_out)} forms, {len(items_out)} items, {len(moves_out)} moves, {len(abilities_out)} abilities.")
    for w in warnings:
        print("warning:", w)
    if args.no_convert:
        return 0
    npx = "npx.cmd" if os.name == "nt" else "npx"
    return subprocess.run([npx, "tsx", "tools/convert-ashveil.ts", "--data", data_dir], cwd=REPO).returncode


if __name__ == "__main__":
    sys.exit(main())
