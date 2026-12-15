#!/usr/bin/env python3
"""Adds weightKg to every species in data/species.json that lacks one, from PokeAPI (or its GitHub mirror).

Numeric ids use pokemon/<id>. Official forms ("38-alola", "260-mega") use the matching variety of
species/<dex>. Custom forms with no PokeAPI entry are left alone: the engine falls back to the weight of
their base dex species. Usage: python3 tools/backfill-weights.py [--mirror]
"""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
import importlib.util
spec = importlib.util.spec_from_file_location("fetch", os.path.join(os.path.dirname(__file__), "fetch_1025_species.py"))
fetch = importlib.util.module_from_spec(spec); spec.loader.exec_module(fetch)

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
path = os.path.join(REPO, "data", "species.json")
mirror = "--mirror" in sys.argv
api = fetch.Api(fetch.MIRROR if mirror else fetch.API, os.path.join(REPO, ".pokeapi-cache"), index_json=mirror)

with open(path, encoding="utf-8") as f:
    species = json.load(f)

def weight_of(entry):
    sid = entry["id"]
    if sid.isdigit():
        p = api.get(f"pokemon/{sid}")
        return p and p.get("weight")
    dex, _, suffix = sid.partition("-")
    if not dex.isdigit():
        return None
    sp = api.get(f"species/{dex}") or api.get(f"pokemon-species/{dex}")
    for v in (sp or {}).get("varieties", []):
        if v["pokemon"]["name"].endswith("-" + suffix):
            p = api.get(api.path_of(v["pokemon"]["url"]))
            return p and p.get("weight")
    return None

todo = [e for e in species if "weightKg" not in e]
with ThreadPoolExecutor(8) as ex:
    results = list(ex.map(weight_of, todo))
done = 0
for e, w in zip(todo, results):
    if w:
        e["weightKg"] = w / 10
        done += 1
print(f"weights added: {done}; left without (custom forms use their base species): {len(todo) - done}")
with open(path, "w", encoding="utf-8") as f:
    json.dump(species, f, indent=2, ensure_ascii=False)
