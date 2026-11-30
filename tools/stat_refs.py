"""List every modifier/effect key the game data uses, where it comes from, and every code line that reads it.

python -I tools/stat_refs.py  -> data/stat_refs.json  {key: {"sources": {table: n}, "reads": ["file:line: code", ...]}}
A "read" is a line outside the data tables that mentions the key as "key" or .key — i.e. where the game uses it.
"""
import collections
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src" / "0.2.15" / "scripts"
db = json.loads((ROOT / "data/db.json").read_text(encoding="utf-8"))

sources = collections.defaultdict(collections.Counter)


def take(table, d):
    for k in d or {}:
        sources[k][table] += 1


for t, fields in {"ITEMS": ["mods", "refine", "effects"], "CARDS": ["mods", "effects"], "SETS": ["mods", "effects", "full_mods", "full_effects"],
                  "PACTS": ["mods", "effects", "per_free"], "RECIPES": ["mods", "effects"], "PETS": ["mods", "effects"],
                  "UPGRADES": ["mods"], "PURPLE_TRAITS": ["fx"], "HOMUNCULI": ["aura"], "ALTARS": ["mods"], "TOWER_BLESSINGS": ["mods"],
                  "TITLES": ["effects"], "SAGE_UPGRADES": ["mods"], "MORROC_TOYS": ["mods", "fx"], "SKILL_POWERS": ["mods"], "LEGEND_POWERS": ["mods"],
                  "PET_POWERS": ["mods"], "POWER_DROPS": ["mods"], "HEXES": ["mods"]}.items():
    for row in db[t].values():
        for f in fields:
            take(t, row.get(f))
for row in db["POTENTIAL_LINES"].values():
    if row.get("mod"):
        sources[row["mod"]]["POTENTIAL_LINES"] += 1
    for e in row.get("fx", []):
        sources[e]["POTENTIAL_LINES"] += 1
for row in db["GEAR_GRADES"].values():
    for k in row["keys"]:
        sources[k]["GEAR_GRADES"] += 1
for s in db["SKILLS"].values():
    for k in s.get("bonus", []):
        sources[k]["SKILLS(bonus)"] += 1
for k in ["grade_mult", "wing_stat_cap", "wing_card", "wing_broken", "wing_fill", "wing_ymir", "wing_break_cd", "wing_stun"]:
    sources[k]["equipment"] += 1

lines = {}
for p in SRC.rglob("*.gd"):
    rel = p.relative_to(SRC).as_posix()
    if rel.startswith(("ui/debug_menu", "net/")):
        continue
    lines[rel] = p.read_text(encoding="utf-8").splitlines()

NOISE = re.compile(r"Vfx\.|spawn_fx|play_sound|_fx\(|fx_root|label|number\(|side_word|shake|visual|_look|sprite|Color\(")


FUNC_RE = re.compile(r"^(static )?func ")
BLOCK_END_RE = re.compile(r"^(static )?func |^const |^var ")


def function_span(ls, i, rel, found):
    """(start, end) of the function around line i, or None when it is not new for `found`."""
    start = i
    while start > 0 and not FUNC_RE.match(ls[start]):
        start -= 1
    if not FUNC_RE.match(ls[start]) or any(f["file"] == rel and f["line"] == start + 1 for f in found):
        return None
    end = start + 1
    while end < len(ls) and not BLOCK_END_RE.match(ls[end]):
        end += 1
    if end - start > 80:  # huge function (e.g. damage_enemy): show a window around the line instead
        start, end = max(start, i - 8), min(end, i + 14)
        if any(f["file"] == rel and abs(f["line"] - (start + 1)) < 22 for f in found):
            return None
    return start, end


def functions_using(pat, limit=3, max_lines=45):
    """Bodies of the gameplay functions that read the key (fx/sound lines dropped)."""
    found = []
    for rel, ls in lines.items():
        if rel.startswith("ui/") or rel == "autoload/game_data.gd":
            continue
        for i, ln in enumerate(ls):
            span = function_span(ls, i, rel, found) if pat.search(ln) else None
            if span is None:
                continue
            body = [x for x in ls[span[0]:span[1]] if x.strip() and not NOISE.search(x)]
            more = "\n\t# ..." if len(body) > max_lines else ""
            found.append({"file": rel, "line": span[0] + 1, "code": "\n".join(body[:max_lines]) + more})
            if len(found) >= limit:
                return found
    return found


out = {}
for key in sorted(sources):
    pat = re.compile(r'("%s"|\.%s\b)' % (re.escape(key), re.escape(key)))
    reads = []
    for rel, ls in lines.items():
        for i, ln in enumerate(ls, 1):
            s = ln.strip()
            # skip data-table rows (dict literals inside game_data) to keep only consumers
            if rel == "autoload/game_data.gd" and re.match(r'^[{"\[]|^"\w+":', s):
                continue
            if pat.search(ln) and "tr(" not in s[:4]:
                reads.append(f"{rel}:{i}: {s[:160]}")
    out[key] = {"sources": dict(sources[key]), "reads": reads[:40], "n_reads": len(reads)}
    if key.startswith(("u_", "lg_")):
        out[key]["code"] = functions_using(pat)
(ROOT / "data/stat_refs.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
unused = [k for k, v in out.items() if v["n_reads"] == 0]
print(len(out), "keys;", len(unused), "with no reader:", unused)
