# Status

Current state only; what happened before is in `docs/history.md`.

**Data:** v0.2.15 (base PCK 0.2.11 + auto-update patch 0.2.15), 133 tables, 1406 scalar constants, all English.

**Builder** (`builder/index.html`, opens from disk): every class/job/rebirth; class + run stats; skills with slot,
passive and copy limits; 12 gear slots through a searchable picker (items start at max refine/grade/sockets and
Perfect potential); sets with 2/4-piece state; album, pacts, food, pet, homunculus (only when callable); active
powers; run buffs; job engines and unique/legendary run state; global account (Kafra + Sage upgrades, tower floor);
target with kind, element, hard status, ailments and debuffs. Outputs: sheet, one damage table (every meter row:
skills, basic attack, summons, procs, DoTs, reactions, uniques) where a clicked row opens its breakdown, build analysis
with caps and marginal value.

**UI** (2026-11-30, BACKLOG 7): readable names for every key, one place per fact (Interactions holds what changes a row;
skill / item pages link to it), monster pages, "Open in Builder" links, mobile layout checked at 390 px.

**Library:** 18 sections, skills by class tree, monsters by map, sortable columns, filters; every unique/legendary
effect tagged "in builder" or "text only". Interactions (2026-11-29): every damage row with what changes it by pacts, food, cards,
equipment, sets, pets, skills and powers, who autocasts it and which item effects reach the autocast, including rows that only
exist in combination (a card Heal with Quadrille), grouped by the damage they come from, every path side by side with how
much each pact, dish, power and stat changes it (measured, `tools/relations.js`).

**Fidelity:** all 60 unique/legendary effect keys are in the numbers (`docs/coverage.md`). Damage table (rocalc-style, one
row per meter bar of the game: skills, item effects, Coma, Lex, status combo, DoTs with burn heat, procs, combos, summons,
unique attacks) with single hit + DPS on a picked monster. Audit of the initial code (BACKLOG 0): skill values, hit chain,
hits per cast on one target, basic attack, procs, equipment permissions, souls, items, sheet, DoTs, summons,
analysis, pipeline and library done (2026-11-29).

**Method** (2026-11-28): `CLAUDE.md` rules, `BACKLOG.md` tasks, `node tools/gate.js` (eslint ratchet, ruff, pyright,
engine tests, engine/library/builder sweeps, data and coverage current, English only, doc budgets, game version),
hooks in the game folder's `.claude/settings.json`, git repo `Cris-Oblea/midgard-db` (public, GitHub Pages: the page only; game code and extracted game files stay local).

**Damage meter:** every tag of the game's meter has its row (docs/coverage.md "Damage meter bars", 2026-11-29); autocasts use the
skill's own cast math; the Library shows which legendary / unique effects autocasts trigger.

**Horde mode** (2026-11-30): a manual crowd (monsters per group, group radius, inside / edge) turns every row into monster-hits per
cast from its targeting code (areas, arcs, lines, bounces, splash, cleave sweep, item radii); the damage table adds Crowd DPS.
**Defence:** damage taken per monster hit and hits to go down from `_take_damage`, measured in Interactions like damage rows.
**What changes it in this build:** each damage-table row measures every pact, dish, power and stat on the open build (E.whatIf).

**Next:** BACKLOG sections 0, 4, 5 and 6 are done. Technical debt at zero; no shortcuts left in the engine.
