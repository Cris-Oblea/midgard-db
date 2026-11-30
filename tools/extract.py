"""Midgard Survivors data extractor.

Pipeline (run from midgard-db/):  python -I tools/extract.py
  1. src/<version>/scripts/**.gd  (base PCK + auto-update patch, decompiled with GDRE; see README)
  2. every top-level const -> data/consts/<module>.json   (value + source line, nothing executed)
  3. Spanish source strings -> English via locale/en.po  -> data/en.json (msgid -> msgstr)
"""
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from gdconst import evaluate_files

ROOT = pathlib.Path(__file__).resolve().parent.parent
VERSION = "0.2.15"
SRC = ROOT / "src" / VERSION
OUT = ROOT / "data"
AUTOLOADS = {"autoload/game_data.gd": "GameData", "autoload/save.gd": "Save", "autoload/ro_assets.gd": "RoAssets"}


def module_names():
    files = {}
    for p in sorted((SRC / "scripts").rglob("*.gd")):
        rel = p.relative_to(SRC / "scripts").as_posix()
        text = p.read_text(encoding="utf-8")
        m = re.search(r"^class_name\s+(\w+)", text, re.M)
        name = AUTOLOADS.get(rel) or (m.group(1) if m else rel[:-3].replace("/", "."))
        files[name] = (rel, text)
    return files


def parse_po(path):
    """Minimal .po reader: returns {msgid: msgstr} (msgctxt ignored, plural forms take [0])."""
    out, cur, field = {}, {}, None
    for raw in path.read_text(encoding="utf-8").splitlines() + [""]:
        line = raw.strip()
        if not line or line.startswith("#"):
            if cur.get("msgid") and cur.get("msgstr"):
                out[cur["msgid"]] = cur["msgstr"]
            if not line:
                cur, field = {}, None
            continue
        m = re.match(r'(msgid|msgstr(?:\[0\])?|msgctxt|msgid_plural|msgstr\[\d+\])\s+"(.*)"$', line)
        if m:
            field = m.group(1).replace("[0]", "")
            cur[field] = cur.get(field, "") + json.loads('"' + m.group(2) + '"')
        elif line.startswith('"') and field:
            cur[field] += json.loads(line)
    return out


METER_PATTERNS = [
    re.compile(r'damage_tag\s*=\s*"([a-z_][a-z0-9_]*)"'),                                 # damage_tag = "x" (then damage_enemy)
    re.compile(r'"(?:skill|basic|proc|poison)",\s*[^,()]+,\s*"([a-z_][a-z0-9_]*)"\)'),    # damage_enemy(..., source, element, "x")
    re.compile(r'(?:meter_extra\([^,]+,|_meter_add\()\s*"([a-z_][a-z0-9_]*)"'),           # meter_extra(src, "x", ...) / _meter_add("x")
]


def meter_tags(files):
    """Every literal damage-meter tag in the scripts -> ["file:line", ...] (main.gd _meter_add rows)."""
    out: dict = {}
    for rel, text in sorted(files.values()):
        if rel.startswith("ui/debug"):
            continue
        for i, line in enumerate(text.splitlines(), 1):
            for pat in METER_PATTERNS:
                for tag in pat.findall(line):
                    if tag != "test":
                        out.setdefault(tag, []).append(f"{rel}:{i}")
    return dict(sorted(out.items()))


def main():
    files = module_names()
    (OUT / "meter_tags.json").write_text(json.dumps(meter_tags(files), indent=1), encoding="utf-8", newline="\n")
    result = evaluate_files({k: t for k, (_, t) in files.items()})
    (OUT / "consts").mkdir(parents=True, exist_ok=True)
    unresolved = 0
    for mod, consts in result.items():
        if not consts:
            continue
        rel = files[mod][0]
        for c in consts.values():
            unresolved += isinstance(c["value"], str) and c["value"].startswith("<expr: ")
        (OUT / "consts" / f"{mod}.json").write_text(
            json.dumps({"file": rel, "consts": consts}, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    en = parse_po(SRC / "locale" / "en.po")
    (OUT / "en.json").write_text(json.dumps(en, ensure_ascii=False, indent=0), encoding="utf-8", newline="\n")
    total = sum(len(c) for c in result.values())
    print(f"{VERSION}: {total} consts in {sum(1 for c in result.values() if c)} modules, "
          f"{unresolved} left as expressions, {len(en)} English strings")


if __name__ == "__main__":
    main()
