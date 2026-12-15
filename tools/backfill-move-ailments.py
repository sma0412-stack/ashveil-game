#!/usr/bin/env python3
"""Adds volatile side effects (confusion, Leech Seed, binding, Yawn...) that the first import skipped.

Reads each move's meta.ailment from PokeAPI (or its GitHub mirror with --mirror) and, when it maps to a
volatile in fetch_1025_species.VOLATILES and the move has no such effect yet, appends
{"type": "volatile", "volatile": ..., "chance"?: ...}. Moves edited by data/move_effects.json are left
alone (re-run tools/apply-battle-data.mts afterwards anyway).
"""
import importlib.util, json, os, sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("fetch", os.path.join(HERE, "fetch_1025_species.py"))
fetch = importlib.util.module_from_spec(spec); spec.loader.exec_module(fetch)
REPO = os.path.dirname(HERE)
mirror = "--mirror" in sys.argv
api = fetch.Api(fetch.MIRROR if mirror else fetch.API, os.path.join(REPO, ".pokeapi-cache"), index_json=mirror)

path = os.path.join(REPO, "data", "moves.json")
moves = json.load(open(path, encoding="utf-8"))
with open(os.path.join(REPO, "data", "move_effects.json"), encoding="utf-8") as f:
    hand = {k for k in json.load(f) if not k.startswith("_")}
todo = [m for m in moves if m["id"] not in hand and not m.get("custom")]

def meta(m):
    raw = api.get(f"move/{m['id']}")
    return (raw or {}).get("meta") or {}

with ThreadPoolExecutor(8) as ex:
    metas = list(ex.map(meta, todo))
added = {}
for m, me in zip(todo, metas):
    ailment = (me.get("ailment") or {}).get("name")
    v = fetch.VOLATILES.get(ailment)
    if not v:
        continue
    effects = m.setdefault("onHitEffects", [])
    if any(e.get("type") == "volatile" and e.get("volatile") == v for e in effects):
        continue
    e = {"type": "volatile", "volatile": v}
    if me.get("ailment_chance"):
        e["chance"] = me["ailment_chance"]
    effects.append(e)
    added[v] = added.get(v, 0) + 1
print("added:", added)
with open(path, "w", encoding="utf-8") as f:
    f.write(json.dumps(moves, indent=2, ensure_ascii=False) + "\n")
