# midgard-db — working rules

A faithful database and build planner for **Midgard Survivors** (Ragnarok-themed Godot survivor game),
generated from the game's own code. Nothing is rebuilt or patched in the game: the goal is that every
number the page shows is the number the game computes. This file holds only what is true in every session.

## Hard rules

1. **The game's code is the source of truth.** Every number in `builder/engine.js` names its source
   (`file.gd:line`) next to it. Never fill a gap from Ragnarok Online knowledge or memory: read `src/`.
2. **Except what the user confirmed in game** — those rules outrank the code (table below). If the code and
   what the user sees disagree, the user wins and the discrepancy is written in `docs/history.md`.
3. **No mechanic without a test.** A new or changed formula gets a case in `tools/test_engine.js` whose
   expected value is worked out by hand from the game code (not copied from the engine's own output).
4. **Never launch `MidgardSurvivors.exe`**, not even with `--script`: it starts the autoloads, logs into Epic
   and rewrites `profile.json`. Read the decompiled text instead. A hook blocks it.
5. **The real version is base + patch.** The PCK in the game folder is 0.2.11; the auto-update patch in
   `%APPDATA%\Godot\app_userdata\Ragnarok Survivors\patches\` (`state.json`) overrides most scripts. Since
   0.2.13 the damage runs in native `CombatCore` (`midgard.dll`); the GDScript body is the fallback and the
   reference (constants, keys and literals match: `docs/history.md` §4).
6. **Everything delivered is in English** (page, data, docs, code). The user writes in Spanish; answer in Spanish.
7. **The gate is green before every commit**: `node tools/gate.js`. One commit and push per finished task.
8. **Treat the user's data as private.** No personal paths, builds or accounts in the repo (it is public).
9. **A game update is done only when nothing stale is left.** After porting a patch, audit the whole database and page
   for every changed skill, item, constant and rule: tags, scaling, kinds, values tables, notes, tooltips, docs and engine
   comments must all say what the new code does (`node tools/patch_audit.js <old> <new>` lists each changed thing and
   every place that mentions it; review each hit; the gate runs it too). No contradicting text anywhere, and never the
   tooltip as a reference: show what the code computes, for every path (own cast, autocast on attack / when hit, soul).

## Rules the user confirmed in game (they outrank the code)

| Topic | Rule |
|---|---|
| Sockets | Legendary and unique: up to **2** (0 base + 2 extra). Normal: 0–3 slots + 1 extra. |
| Wings | **2 sockets** in game, although the code adds one at refine 5. MVP cards only. |
| Faces | `mid` takes headgear cards; `low` has no sockets. |
| Tower | Items scale up to floor **200** (`TOWER_GEAR_TOP`). |
| Souls | Legendary souls exist (shop, `LEGEND_SOUL_PRICE`). A soul gives its item's effects only while that item is not worn. |
| Starting gear | Only items flagged `legendary` count as legendary (faces and souls yes, wings no). `mid`, `low`, `wings`, `soul` are not pieces (`LOADOUT_FREE_SLOTS`). |
| Altars | **Repeatable by design.** Not a bug. |
| Start skill | There is none: each build sets its own priorities and bans. |

## How a task is done

1. Take the next task from `BACKLOG.md` (one per session unless the user says otherwise).
2. Read the game code that implements it, base + patch, and note `file:line`.
3. Port it into `builder/engine.js` with the citation; expose run state as an input only when the game keeps it per run.
4. Test it (rule 3), run the gate, and screenshot the page if the UI changed (`powershell -File tools/shot.ps1 -Out x.png`).
5. Update `STATUS.md`, tick the task in `BACKLOG.md`, regenerate `docs/coverage.md` (the gate does), commit.

## Where things live

| Path | What |
|---|---|
| `STATUS.md` | Where the project stands now (budget 6 KB). |
| `BACKLOG.md` | Every open task, in order. |
| `docs/coverage.md` | **Generated.** What the builder's numbers include, effect by effect. |
| `docs/formulas.md` | How damage is calculated, with `file:line` references. |
| `docs/history.md` | Every pass so far: findings, decisions, what was fixed (frozen log). |
| `docs/stats.md`, `docs/job_engines.md` | Stat dictionary (generated), per-job engines. |
| `builder/` | The page: `index.html`, `engine.js` (all math), `app.js` (builder UI), `library.js`, `db.js` and `relations.js` (generated; `node tools/relations.js` after an engine or data change, ~5 min). |
| `tools/` | Pipeline (`extract.py`, `stat_refs.py`, `build_db.py`), tests and sweeps, `gate.js`, `coverage.js`, Ghidra scripts. |
| `data/` | `db.json` (generated database); `consts/`, `stat_refs.json`, `en.json` are extracted from the game and stay local (not in git). |
| `src/` | Decompiled scripts per version and `native/` (DLL + Ghidra output). **Not in git** (game code). |

## Checking

```
node tools/gate.js                 # everything: lint (ratchet), tests, 3 sweeps, data/coverage current, English, budgets, game version
node tools/gate.js --prune-ratchet # after fixing old lint findings, lock the lower count in
node tools/test_engine.js          # engine tests only
```

Lint: eslint (sonarjs + unicorn, as champions-ledger) with a ratchet in `tools/lint_ratchet.json` — old findings
may only go down, new code gets every rule. Python: ruff + pyright on `tools/`. `sonarjs/no-inverted-boolean-check`
is off on purpose: `!(lv > 0)` and `lv <= 0` differ for `undefined`, and the engine relies on the first.

## Environment notes

- Bash heredocs with large JS break here: write patch scripts to the scratchpad and run them.
- `MSYS_NO_PATHCONV=1` when passing `/lib/...`-style arguments to PowerShell.
- Tools: GDRE Tools 2.7.4 (`--decompile --bytecode=4.5.0`), Ghidra 12.2 (local install, headless via PowerShell).
