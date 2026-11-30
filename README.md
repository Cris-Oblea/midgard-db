# midgard-db

Game database, damage formulas and build planner for Midgard Survivors, generated from the game's own code.
Current data: **v0.2.15** (base PCK 0.2.11 + auto-update patch 0.2.15). Everything is in English.

Online: **https://cris-oblea.github.io/midgard-db/** — or open **`builder/index.html`** locally (double-click, no server). Two tabs:

- **Builder** — class / job / rebirth, class points + run stats, skills (any level, over-level, evolutions,
  copies, slot counters), 12 equipment slots with slot tier, extra sockets, refine, grade, cards, 3 star-potential
  lines and purple trait, album cards, 3 pacts, 3 dishes, pet, homunculus, repeatable altars and tower blessings,
  NPC/Sage upgrades, titles, tower floor, target. Outputs: character sheet, the **damage table** (one row per bar of the
  game's damage meter, single hit and DPS; click a row for its step-by-step breakdown), and the **build analysis**: every stat with total, effective value, cap status
  (OK / diminishing / converted / wasted), the next +10 % worth in damage, and where each point comes from.
  Save / load (this browser), copy link, export / import JSON. "No limits" lets you equip any class's items.
- **Library** — classes, skills (values by level up to 500), equipment (growth by refine and tier, grades,
  sockets), cards (droppers), monsters, sets, pacts, food, pets, upgrades, star potential, purple traits,
  refine/grade/socket rules, elements, altars & tower, titles, and the stat dictionary (every stat key, what it
  does, its cap, what grants it, where the game reads it as `file:line`), monster pages and Interactions (what changes
  every damage row).

| Path | What |
|---|---|
| `docs/formulas.md` | How damage is calculated, with `file:line` references into `src/`. |
| `docs/coverage.md` | **Generated:** what the builder's numbers include, effect by effect. |
| `docs/history.md` | Every pass so far: systems, findings, fixes (frozen log). |
| `docs/stats.md` | Stat dictionary as a table. |
| `docs/job_engines.md` | Per-job engines (stacks, heat, resonance…). |
| `data/db.json` | The English database (also embedded in `builder/db.js`). |
| `data/consts/*.json`, `data/stat_refs.json`, `data/en.json` | Extracted from the game files (constants, code reads, the game's own English text): **local only, not in git**, rebuilt by the pipeline below. |
| `src/0.2.15/` | Decompiled scripts (base + patch merged) and locales. `src/native/` = `midgard.dll` + Ghidra output. |
| `tools/` | Pipeline (`extract.py`, `stat_refs.py`, `build_db.py`), `test_engine.js`, sweeps, `gate.js`, `coverage.js`, `shot.ps1`, `ghidra/`. |
| `CLAUDE.md`, `STATUS.md`, `BACKLOG.md` | How work is done here, where it stands, what is next. |

## Updating to a new game version

The game patches itself on launch: the patch lands in
`%APPDATA%\Godot\app_userdata\Ragnarok Survivors\patches\patch_<ver>.pck` (`state.json` says the version).
The `.pck` in the game folder stays at the base version — always merge base + patch.

```sh
G=<path to>/gdre_tools.exe            # GDRE Tools 2.7.4
P="$APPDATA/Godot/app_userdata/Ragnarok Survivors/patches/patch_<ver>.pck"
cd midgard-db/src
"$G" --headless --extract=../../MidgardSurvivors.pck --output=base --include='res://scripts/**' --include='res://locale/**' --include='res://project.binary'
"$G" --headless --extract="$P" --output=patch --include='res://scripts/**' --include='res://locale/**' --include='res://native/**'
rm -rf merged && mkdir merged && cp -r base/scripts base/locale merged/ && cp -r patch/* merged/
cd merged && "$G" --headless --decompile="scripts/**/*.gdc" --bytecode=4.5.0 --output=../gd_tmp
# put each gd_tmp/<name>.gd back at scripts/<dir>/<name>.gd under src/<ver>/ (see how src/0.2.15 is laid out)
cd ../..
# set VERSION in tools/extract.py, tools/build_db.py, tools/stat_refs.py, tools/stats_catalog.py
python -I tools/extract.py && python -I tools/stat_refs.py && python -I tools/build_db.py
python -I tools/stat_refs.py && python -I tools/build_db.py   # again: stat_refs reads db.json, so new effect keys need a 2nd pass
python -I tools/remap_lines.py <old> <new> --write             # move every file.gd:N citation; check the ones it lists by hand
node tools/relations.js && node tools/gate.js
```

Do **not** run `MidgardSurvivors.exe --script ...` to dump data: it starts the game's autoloads (Epic login, save
writes). The extractor only reads the decompiled text.

## Checking

`npm install` once (lint tools only), then `node tools/gate.js` before every commit: lint (eslint ratchet, ruff,
pyright), engine tests, engine/library/builder sweeps, data and coverage current, English only, doc budgets and
the installed game version. What the numbers include and what is still text only: `docs/coverage.md`.
