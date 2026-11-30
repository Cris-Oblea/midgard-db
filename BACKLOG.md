# Backlog

One task per session unless the user says otherwise; in this order. A task is done when its mechanic is in
`builder/engine.js` with `file:line`, has a hand-computed test, the gate is green, `docs/coverage.md` shows it,
and it is committed. Write the outcome under the task before ticking it.

## 7. UI/UX and going public (the user, 2026-11-30; now, in this order)

No function may break and no information may be lost: every fact a page shows stays on it or one click away
(`node tools/ux_facts.js snap` before, `diff` after each step; renamed text is reviewed by hand), gate green, desktop and
mobile (390 px) screenshots before and after. Duplicated information keeps one canonical place and links to it.

- [x] 7.0 Safety net: `tools/ux_facts.js` (every text chunk and link of 1882 pages: library lists and details, builder on
  three builds). Baseline in tools/out/ux_base.json.
- [x] 7.1 Bugs and internal names: Purple traits "%s", Titles tier "especial", Grade table clipped, `#b=` with an unknown job;
  one label function for stat / effect keys (`Lg masamune`, `Agi pct`, `dmg_mult`, `Basic|Basic attack`, class ids, weapon kinds,
  skill type ids in the skill picker, values-table field names).
  Done 2026-11-30: the 223 keys the game's UI never names get a name in stats_catalog.py (a legendary / unique key by its item,
  "Masamune effect"; the rest by its words, "AGI %"); title tiers in the game's English (menus.gd:7245, 7254); trait text X / Y;
  sheet and breakdown labels; skill pickers with "How it hits" labels; values-table fields in words (raw id on hover); an
  imported job id maps to its slot. ux_facts diff: only these renames (tools/out/ren71.json). Grade table: 7.2.
- [x] 7.2 Mobile: tables scroll in their own box (no page-wide overflow), compact build toolbar, library menu as a select on
  narrow screens, builder panels in one column, run buffs keep their inputs; check every library list and detail at 390 px.
  Done 2026-11-30: a wide table scrolls inside its panel (grid children min-width 0, panels overflow-x auto), headers wrap, the
  header is not sticky and the library menu is one scrolling row under 900 px, detail key / value columns 32 / 68 %, library
  tables keep 640 px and scroll. Checked at a real 390 px viewport (headless Edge never goes under 492 px, so the page runs in a
  390 px iframe served over http): builder with a build and all 18 library lists and 9 detail pages. The build toolbar: 7.5.
- [x] 7.3 One place per fact: "what changes it" full view only in Interactions (skill / item pages keep a short summary + link;
  the builder keeps its own-build panel); Damage Table and Skill Damage merged (columns into each row's breakdown, Basic
  Attack panel as its row's breakdown); effective stats shown once (Build Analysis keeps caps and marginal value); bonus chip +
  text only when the text adds a condition; jobs show what they add; Champion titles grouped; element tag not repeated.
  Done 2026-11-30: builder: one damage table, a clicked row opens its breakdown under it (skill steps + cooldown and multi-cast,
  basic attack, proc chance / casts / held power, summon pace); the Skill damage, Basic attack, Summons, Procs and Unique panels
  are gone (their rows were the table's), procs that never fire are listed under it; effective stats only in Build analysis.
  Library: skill and item pages list their damage rows (link + changed-by count), the path matrix and who-changes-it live on
  the Interactions page; that page drops its per-modifier table when the matrix shows it and the autocast block (the skill
  page has it); pacts / dishes that change no path fold into one line; pacts and food show the game text only when it says
  more than the chips (full text on each page); the 18 champion titles in one row; rebirth jobs list what they add; the
  element only once on skill pages. ux_facts: only headings and the merged titles; 3 matrix cells (Angel's Kiss, Bunny Charm)
  are two clicks away on their family's Interactions pages. The builder sweep clicks every damage row.
- [x] 7.4 Links: monster pages (maps, card, copyable skill, interactions); "Dropped by", taming items, pet skills linked;
  "Open in Builder" from class / skill / item; each damage-table row to its Interactions page.
  Done 2026-11-30: monster pages (kind, element, HP / damage / speed, maps with role, card, Plagiarism copies, pet), monster
  names linked in Monsters, Cards ("Dropped by"), skill pages ("Plagiarism from") and pet pages; "Open in Builder →" on class,
  skill (its first class / job, reborn when only the rebirth job learns it) and item pages, in a new tab so the open build
  stays; a #b= link now also loads on hash change and fills an item's sockets / refine like the picker; each damage-table
  row links "what changes it in any build" to its Interactions page (E.stripNumbers, the relations' row key). Taming items
  have no page in the game data: plain text.
- [x] 7.5 Clarity: guided empty builder, target debuffs with their meaning, long intros folded into "How this is measured",
  build toolbar only on the builder.
  Done 2026-11-30: a "Start here" guide while the build has no skills or gear; target debuffs show their value only when the
  build has a source (no "—"); the Interactions and Altars intros keep one line, the rest folds under "How this is measured" /
  "Tower first-clear rewards"; the build toolbar is hidden in the Library.
- [x] 7.6 Ready to publish: no verbatim game code (stat_refs `code` → db.json / db.js, the Stat dictionary "game code" block),
  data/en.json untracked like src/ (the game's own en.po; db.js keeps the strings the page uses), no personal paths;
  root index.html → builder/, .nojekyll; page checked over http, not only file://.
  Done 2026-11-30: STAT_INFO keeps file:line only (no code bodies or code lines: 0 left in db.json / db.js, the Stat
  dictionary lists where the game reads a key); data/consts, data/stat_refs.json and data/en.json untracked (extracted from
  the game, rebuilt by the pipeline); no personal paths or names; root index.html forwards to builder/ with the hash, .nojekyll;
  checked over http from the repo root (Pages layout), desktop and 390 px.
- [x] 7.7 Public: history squashed into one commit (full history kept in a local bundle), repo public, GitHub Pages on main,
  the public link checked on desktop and mobile.
  Done 2026-11-30: full history in a local bundle (outside the repo); the repo was deleted and created again public with one
  commit (no old objects left on GitHub); Pages on main, https://cris-oblea.github.io/midgard-db/ checked: root, builder,
  relations.js, a library hash link, desktop and narrow.

## 6. Complete and code-true (the user, 2026-11-30; now, in this order)

Order by dependency: engine first (everything else is measured with it), then what reads the engine's code knowledge, then
new engine features, then the measurement tools, then the page. Each step: read src/0.2.15, port, hand-computed test, gate,
commit (relations rebuilt only when engine / data / generator changed).

- [x] 6.1 Every game function changed in 0.2.15 (175, `tools/patch_audit.js`): read each diff, port what changes a number or
  a rule the planner shows, record the rest as no-effect with the reason. Engine first: everything below depends on it.
  Done 2026-11-30: 175 read (tools/out fndiff). Missed before and fixed: vs_undead joined `again` (main.gd:6628: DoTs and
  reactions on undead no longer count it twice); Excalibur's burn (uniques.gd:2875, scaled by bare_k) was text only and is in the
  Excaliblast row now. Other-target rules kept for 6.4: projectile splash merge (main.gd:15147-15200), Spear Quicken EX line
  (paladin.gd:166). No effect on the numbers: UI / save / net / raids / Naght / training lab / perf / render / map layouts.
- [x] 6.2 PROC_FX (which item effect reaches an autocast): re-read each u_ / lg_ effect in src/0.2.15 and check the yes / no /
  n/a and its citation; at the same time record which skill (or event) each effect changes, from the code.
  Done 2026-11-30: 26 of the 61 effects had no entry (shown "not listed"); all 61 now, each from its reads in data/stat_refs.json
  (after_damage filters, hurt / on_kill / tick / on_basic_hit triggers); two citations fixed; EFFECT_SOURCE records the skill
  or event; a test fails when an item effect lacks either.
- [x] 6.3 Families from the code: group rows by what the code ties them to (6.2's record), not by lg_skill only (Bible of the
  Fallen Bishop's heal burst is damage from Heal).
  Done 2026-11-30: lg_skill, else EFFECT_SOURCE (skill, or an event family: basic attacks, hits taken, kills, timer, cannon,
  own casts, crits…); every DoT row joins the skill it comes from (bleeds and poisons too, not only burns).
- [x] 6.4 Horde mode, manual: N monsters in N groups (input like the run state); every area / bounce / pierce / cleave / splash
  rule of the code spreads damage over them; the damage table gets a crowd total next to the single target.
  Done 2026-11-30: engine crowd_n / crowd_r / crowd_at; every damage skill type has a rule from its targeting code (areas with
  area_mult or √area_mult, arcs, lines, bounces = projectile pierce, splash 60%, distinct targets), the basic attack's cleave
  sweep (player.gd:3536), 40 item / unique / counter / job rows by their radius constants; Crowd DPS column and total.
- [x] 6.4b Crowd rules for the rows still at ×1 (rule null, shown as "no crowd rule"): Chain Crush, Hunter Fly stings, Bone Helm
  skeletons / Generals, Soul chain, Clone Blade, Maya ants, Excaliblast wave, Two-Hand Mastery swing, Picky / Tarou pets, Bio
  Cannibalize, Elemental Combo, Cart ram, Moonlight moonbeam, Mirror Image shadows, Kaizel / Yggdrasil / Kafra bursts,
  Ka-Kaite, Wrath of Thor, Martyr's Reckoning wave; plus other-target notes (Sky Leap rebounds, Falken sides, Spear Quicken EX
  line, splash merge main.gd:15147).
  Done 2026-11-30: every row has its rule (radii and centres read per row: cart, Ka-Kaite, Kaizel 5 m, Yggdrasil 6 m, combo
  COMBO_AREA, Excaliblast wave, moonbeam 5 bounces, Soul chain, Thor storm, plants' PLANT_CHAIN jumps, Maya / Clone Blade
  weighted by their parts, pets, Sky Leap rebounds, Falken sides, Spear Quicken EX line); Martyr's wave has its rule but no
  single-target DPS to scale (it hits the others only).
- [x] 6.5 Interactions measure defence too (damage taken, block, parry, heal per second) and search deeper combinations
  (more builds per row, more steps) where the cost allows.
  Done 2026-11-30: engine defence() ports _take_damage for a plain hit (cap, undead_guard, grade cut, spear concentration,
  avoidance, Tiger / Turtle, Steel Body, Edge, Adjust, Def and VIT cut); three Defence rows (damage taken per hit, hits to go
  down, regen) are measured like damage rows; the sheet shows taken per hit / hits to go down; combinations: 14 builds per row.
  Not in the number (rate- or state-limited): Aegis' one hit per cooldown, barriers / Kaite absorbs, ninja shadows.
- [x] 6.6 "What changes this row in MY build": the builder measures each pact, dish, power and stat on the open build live,
  so the ×N is the user's, not the probe builds'.
  Done 2026-11-30: E.whatIf (the relations' modifier set, now in the engine and shared with tools/relations.js, plus every
  dish) on the open build and target; each damage-table row has "what changes it in this build" (≈0.15 s).
- [x] 6.7 Cache the per-job probe sheets of the Library (one set per page load).
  Done: probesForWeights builds them once per page load and reuses them.

## 5. Fidelity pass after 0.2.15 (the user, 2026-11-29; now, in this order)

Order by dependency: everything that changes engine / data / tools/relations.js first (each one makes relations stale, so
relations are rebuilt once, at step 5.4); page / builder text after; docs; the gate safeguards last, so they check the fixed
state. Every fix is checked against src/0.2.15 and gets a hand-computed test when it is a mechanic.

- [x] 5.1 Engine: Muramasa Edge cap 15 for any job that parries (Knight too); builder Edge input for parry users, max from the
  cap (lord_knight.gd:401-405, 413). Stat input as a plain number = bought (a mistyped stat must not read 0). Drop the
  `|| {}` / `|| []` fallbacks on game constants (they hid V2_SCALE).
- [x] 5.2 Relations measure how much, not only whether: each code keeps the hit / DPS ratio per target (median over builds),
  so the page can say "×1.9" (Overload on a card smite) next to "raises the hit".
- [x] 5.2b Every way to own a skill (the user): the Super Novice picks from the first-class pool (game_data.gd:1126 SN_CLASSES,
  1161 sn_pool, 1234 sn_trim / SN_MULT_MAX) in the builder, the Library and the probes; an item that changes a skill is also
  probed with that skill copied by Plagiarism when the class lacks it (Merchant + Quadrille + Heal from Angeling). Combination
  paths count a skill effect as reachable when owned or copyable.
- [x] 5.3 Interactions UI, every path: a damage row's page shows every other path of the same damage (own cast, each card /
  item autocast on attack or when hit, combination-only rows) side by side with what each pact, dish, power and stat does
  and by how much; the Interactions list groups rows by that damage.
- [x] 5.4 Rebuild builder/relations.js once (after 5.1-5.2).
- [x] 5.5 Builder / Library text from the code: Provoke target hint (Provoke and EX), every number in builder hints read from
  K / ENGINES, unknown skill types fail the Library sweep.
- [x] 5.6 Docs: docs/job_engines.md generated from DB.ENGINES (not by hand); docs/formulas.md on 0.2.15.
- [x] 5.7 Safeguards: patch_audit flags live docs on another version and finds the old commit by version; the gate runs it
  when src/<previous> exists, checks doc versions, and the stat-input / engine-constant checks stay in the tests.
- [x] 5.8 Gate, screenshots of Quadrille / Interactions pages, history + STATUS, one commit.

## 2e. Every bar of the game's damage meter (the user, 2026-11-29; first, before section 0)

The in-run meter (main.gd meter / meter_label) has one bar per damage tag. Every tag the game can produce must have its
row in the damage table, with DPS, from the code that deals it. Tags found in damage_enemy calls and damage_tag (base + patch):

- [x] `wiz_combo` Elemental Combo (Wizard / High Wizard or Pact of the Elements): Done 2026-11-29. One bar from a seeded run of
  the mark machine (main.gd:11163-11332, skills.gd:2117): owned magic skills and every proc of fire / water / wind / earth mark
  and react, ghost Soul Strike detonates, Blaze re-marks fire, Possession, COMBO_CAP; reaction base fixed (chain up to main.gd:6805).
- [x] Autocasts (the user, 2026-11-29): Done 2026-11-29. Card / gear procs now run the skill's own cast math (skillHit with
  tag "proc:<skill>", its proc kind and bank): cast-path legends (Ballista folded with no growth, Gungnir, Rudra, Mirror, Back
  Stab, …), one-target hit rules (Jupitel hits, Meteor / Storm count = targets) and the job engine (Smith / Bard power) apply;
  rogue copy and the ninja part do not (skills.gd:145, 151). Library "With autocasts" per effect (engine PROC_FX).
- [x] `auto_counter` Pact of the Counter: Done 2026-11-29 (main.gd:8051, player.gd:4629): chance × hits taken with the HIT_ICD dead time, sure crit.
- [x] `grasshopper`, `nine_tail` (foxfire), `aegis` (burst + wave), `parrying` (Riposte): Done 2026-11-29 from one defence cascade per hit taken
  (player.gd:4538-4601: parry, lucky, flee, block, Aegis). Not in DPS: Nine Tail's 30% reflect (no damage-taken input).
- [x] `yggdrasil`, `kaizel` (per event), `kafra_star` (Power of Level 99; also its move cap), `toy_abyss_rain`, `toy_rift`: Done 2026-11-29.
  n/a: `prop` (map props), `u_rail` (no item in 0.2.14).
- [x] `pushcart` (cart ram while moving), `mirror_image_x` (shadows), `spirit_of_sea` (sea wave), `martyrs_reckoning` (other targets): Done
  2026-11-29. n/a: `homun_combo` (no item has lg_homun_combo). Also: a mutated homunculus gains MUTATION_PACK per extra (homunculus.gd:77).
- [x] `forge_blast`, `molten_metal`: Done 2026-11-29. Forge breaks over fight_time (seeded runs of forge_heat / forge_up, main.gd:11598-11697),
  blast at the break level, molten pool = 10 burn ignitions (forge.gd:286).
- [x] `thor_bolt`: Done 2026-11-29. Poise model (stagger.gd:85-377: status fill and stagger_hit per tag every SKILL_GAP, break, stun,
  LOCK, growth) over fight_time; Wrath of Thor = your DPS × thor_bolt × storm step, source poison, × dmg_mult and skill_mult again as in
  the code (the native core ports the same formula). The chain and the storm hit other monsters.
- [x] `dragon_tail` (Rebel, rebel.gd:38-106): Done 2026-11-29. Also fixed: a tag that is no skill takes skill_mult (higher of STR / INT,
  INT for MAGIC_TAGS, player.gd:2264), the engine used STR.
- [x] `ka_kaite` (talisman run), `kaite_wave`, `soul_chain`, `aura_blade` (Impulse slashes), `aspersio`: Done 2026-11-29 (kill-paced or
  absorb-paced ones show the hit only).
- [x] `reflect_shield`: Done 2026-11-29 from the hit cap (mob_hit_cap by danger, hit_resist, max HP; inputs danger_level, hit_over).
- [x] Nine Tail's reflect: Done 2026-11-29 (damage really taken after Def / VIT). Golden Thief Bug reflects only mechanics / projectiles
  (uniques.gd:565 from == null or pierce): no input for those, stays a note.
- [x] Skill-id bars with a code path of their own: Done 2026-11-29. Gospel smites 2 of 8 verses per tick (was 1 hit per cast);
  Tarot of Fate on every Bis (dissonance_x bar); Paladin Judgment every 5 charges (grand_cross bar); esma / back_stab_x tags are
  game test code (soul_linker.gd:654, main.gd:21219), their casts are the skill rows.
- [x] Generated list: docs/coverage.md "Damage meter bars" (extract.py meter_tags.json vs engine METER_ROWS). Skill-id bars with a code path of their own (gospel, esma, grand_cross, dissonance_x) still need a check.

## 0. Audit of the initial code (opencode-era) (first, before building on it)

The initial commit (e818cd5, an earlier Claude session) mixes opencode work (a free model) with later passes and git
cannot tell them apart, so all of it is unverified: its citations and tests are not proof. Each item: reopen base + patch code, compare every formula, constant and condition line by line, fix,
replace self-copied test expectations with hand-computed ones, write findings under the item.

- [x] Equipment permissions: picker used class only. Done 2026-11-28: `canWear` / `weaponAllowed` port can_wear
  (equipment.gd:919) and weapon_allowed (game_data.gd:7564) for every slot; shields by usable_shield.
- [x] Effects the earlier pass marked "in builder": Done 2026-11-28. `u_bishop` had only its heal-cap analysis (now its
  burst), `u_tiger` lacked its roar, `u_reaper` its Thanatos burst, `u_coma` the boss Coma (×2 uptime), `lg_whip` its dance
  steps; souls ignored no_rebirth classes and the source's class/job (soul_active). lg_bash, lg_strip_arrow, lg_mammon,
  lg_track, lg_quake, lg_berserk (fury), lg_cross_mark, u_orc, u_gloom match the code.
- [x] Monk Triple Attack / combos: Done 2026-11-28 (Combo rows in the damage table: Trifecta, Quadruple, Thrust, Chain Crush
  cycle by charges; combo_only skills leave the skill rows). Was: (player.gd:3798 `triple`, main.gd:8297) not modelled (Berserk
  Knuckle multiplies its chance ×LG_FURY_START).
- [x] Skill values: Done 2026-11-28. skillValue, overlevel, skillCap, skillDmgAmp, softHaste, cdFor, doubleCast match
  game_data.gd:14095-14172, 5538, 5585 and player.gd:2232/2341; fixed: skill_weights lacked Reflect Shield = STR + HP for a
  Paladin (player.gd:2390).
- [x] Items: Done 2026-11-29 vs equipment.gd:300-349, 506, 583-688, 861-871, 1144-1196, potential.gd:23-97,
  game_data.gd:8637. baseMods, itemMods (pot → two hands ×1.5 → grade → cards × wing_card), refineSafe / weaponLevel (ITEMS
  order: Bow is weapon level 2 because Mandolin is the archer's first weapon), potValue, wingFx, harmony, activeSets and
  itemEffects match; fixed: trait tier is clamp(slots, 1, 3) (was skipped at 0 slots). Wing sockets stay 2 (user rule).
  Was: `baseMods`, `itemMods`, refine (`refineSafe`, `weaponLevel`), `sockets`, `potValue`, `wingFx`, `traitFx`, `harmony`, `activeSets`, `itemEffects`.
  Already done: souls (`soulActive`, equipment.gd:466) and the shield rank / refine multiplier (`shield_mult`, player.gd:2484).
  0.2.14 changed equipment.gd only in drops (legend redirect, wings out of the random pool): nothing to port.
- [x] Sheet: Done 2026-11-29 vs player.gd:1512-1560, 1562-2017 (recompute + _counters), :3099 aspd, :3192 bow style.
  Fixed: job_only skill bonuses (Peco Riding aspd/armor) went to a base class (job_line_id is "-"); Rogue / Stalker / pre-job
  Thief with a bow use BOW_ROGUE_BASIC and arrows; coins capped by the coins effect; Berserk ASPD; homunculus mutation is
  Call Homunculus EX (was a checkbox) and extra homunculi add auras up to homun_cap. Added: Heat Barrel, Critical
  Explosion and Maximum Power-Thrust powers, soul bonds, Morroc toys, Valhalla / Hel pact boons, Valkyrie feathers,
  regen, move cap, Sleipnir gallop (Moving input). Stats, HP, area, duration, crit, dmg_mult, skill / basic / proc mults,
  altars, tower, pacts, food, pet, album, titles, upgrades match. Left in section 4.
  Was: stats (bought/run/overstat/rebirth), HP, armor, dodge, block, move, attack delay/ASPD/swing, crit, `dmgMult` (every source), skill/basic/proc mults, area, duration, Kafra/Sage upgrades, altars, pacts, food, pet, homunculus, album, tower, run buffs, powers.
  Already done: skill / legend powers take gear + card + food buff_power (0.2.14, player.gd:1603-1608, :5612, tested).
- [x] Hit chain: Done 2026-11-28 vs main.gd:6576-6815. Fixed: vs_undead skipped DoT ticks, Kick fury (taekwon) and Enchant
  Poison / EDP element switch were missing, status combo share now its own row (status_combo). Not modelled: Smith temper
  element (run state), encore chaos (party). Was: `targetMults` (every target debuff/status/element/boss rule), `jobMult` per job engine, `elementMult`, crits (`critAvg`, ultra, lethal), early danger.
- [x] Skill hit, hits per cast on one target: Done 2026-11-28. `count` meant targets for radial / aoe_target / ground /
  cart_cannon / ice_trail / falcon (now 1), `hits` were ignored for jupitel / acid_terror / drill / axe_tornado, Spear
  Boomerang hits out and back, Spiral Pierce boss_mult was missing. Still to check: songs, ninja, charms, rogue copy,
  arrows, zeny steps. Random drops: Arrow Shower (sunflower spots, max_hits 2 per rain), Huuma Storm, Petal Rain and
  Lunatic Carrot Beat (square share with the monster radius, now kept in db) done 2026-11-28; carrots also take
  summon_power and _core_summon (summon tags).
- [x] Skill hit, the part left open above: Done 2026-11-29 vs skills.gd:125-170, :81 arrow_mult, :879 _zeny_mult, player.gd:5761
  song_power, :1218 rogue_copy: songs, ninja (mirrors / fire ninjutsu skip autocasts), charms, rogue copy, arrows, zeny all match;
  hand tests added. Not modelled: running out of run zeny for zeny_cost skills (×MAMMONITE_BROKE, skills.gd:888).
- [x] Basic attack: Done 2026-11-28 vs player.gd:3362-3512. Fixed: extra_count is int(mods.count); melee extra blows =
  meta melee_hits + max(0, extra_count − meta count) (Blue / Red Gemstone); Two-Hand Mastery swing (lord_knight.gd:547) as its own row.
- [x] Procs: Done 2026-11-28 vs player.gd:3846-4252. Chance × proc_more × hit power, banking (1 + saved)^0.75, when-hit gap and
  kinds match; fixed: an owned skill compares with skill_mult_plain (player.gd:4178). Not modelled: Steel Body proc bonus (power).
- [x] DoTs and reactions: Done 2026-11-29 vs dots.gd:27-310, main.gd:9827 / 7427, player.gd:3836 / 3817. Bleed store, burst and
  splash match; basic DoTs now roll on the pooled swing (hit_weight n: burn n × base/n, bleed × n^0.75 / n, ammo × n^0.75);
  poison_hit stacks build one dose per swing over fight_time (was at the cap). Reactions = the Elemental Combo bar; Dragon Tail its row.
  Was: bleed and poison in `dots`, `reactions` (elemental combo), `dragonTail`.
  Already done: burn (dots.gd:111-150 pool paid in full, heat steps simulated over the fight, crowd ×1.04).
- [x] Summons: Done 2026-11-29 vs summons.gd:27-200, doram.gd:40-330, homunculus.gd:69-233, main.gd:7132 / 16209-16320.
  summonPace / summonCore match. Fixed: plants and Doram pets alive = count × duration / cooldown (were all alive always), Picky
  burst and Tarou scar in DPS, homunculus `hits` (Filir 3), Vanilmirth puddle and random element, the mutated special, one row per
  homunculus (extras up to homun_cap); pet strikes hit different monsters (one on a lone target), pet DoTs in DPS.
  Was: plants, Doram pets, homunculus, MVP pet skills in `summons`, `summonPace`, `summonCore`.
  Already done: Crown of Maya ants and Bone Helm Skeleton Generals (uniques.gd:760-800), summon tags cast as skills take
  summon_power and _core_summon (Lunatic Carrot Beat).
- [x] Analysis: Done 2026-11-29. Caps match the code (FLEE_CAP, PERFECT_DODGE_CAP, BLOCK_MAX, AREA / DURATION overflow, crit overflow,
  grade cuts 50%, VIT_DMG_CUT_MAX, DOUBLE_MAX_HITS, soft haste); fixed: the move row now uses max_move_speed (mounted, Kafra Star) and
  the texts read their constants. marginal and debuffValues as audited with the hit chain.
  Was: `analyse` caps and notes, `marginal`, `debuffValues`.
  Already done: Lex Aeterna × Pact of Grace (skills.gd:441 `1 + (mult − 1) × debuff_mult`, tested).
- [x] Pipeline: Done 2026-11-29. Every table keeps all its rows (ITEMS, SKILLS, CARDS, SETS, PACTS, … counts match data/consts); the 6
  constants left as expressions are colours / camera / network; no Spanish string left. Fixed: the stat dictionary now scans altars,
  tower blessings, titles, Sage upgrades, toys and powers too (10 altar keys had no entry; curated with their lines).
  Was: `tools/extract.py`, `stat_refs.py`, `build_db.py` (tables complete, translations correct, nothing dropped).
- [x] Library pages: Done 2026-11-29. Cards, monsters, sets, pacts, food, pets, upgrades, potentials, traits, refine, elements, altars,
  titles and stats read fields that exist in the data (checked per table); fixed: pact fields that are no stat key (per_free, per_ill,
  double_cast, retaliate, vengeance) now show their values. Poise model: Pact of the Yoke's stagger_debuff fill added (stagger.gd:424).
  Was: Library pages (`library.js`): cards, monsters, sets, pacts, food, pets, upgrades, potentials, traits, refine, elements, altars, titles, stats read the right fields. Already done (2d): classes (job variants and job bonuses), skills, equipment.

## 2. Unique and legendary effects (all 60 in the numbers since 2026-11-28; see `docs/coverage.md`)

Each is one task: read its code path, decide what is per-hit (in the number) and what is a separate attack
(its own row, like pet skills), port, test. Grouped by class; legendary weapons that boost a skill first.

- [x] Swordsman: `lg_gungnir` Gungnir (Spear Boomerang). Done 2026-11-28: Judgement of Odin strike (skill damage ×1.5,
  plain skill_mult, lance) per spear and per Spiral Pierce cast, in the DPS and the breakdown; the seek-the-strongest
  aim is targeting only.
- [x] Swordsman: `lg_chain` Royal Guard Shield (Shield Chain). Done 2026-11-28: hops = max(1, int(count)) + lg_chain
  (+ EX stored hops, run input); also ported shield_mult (shield refine/rank) and the EX tank_hp/tank_def damage.
- [x] Swordsman: `lg_masamune` Masamune, `u_excalibur` Excalibur, `u_scythe` Crescent Scythe. Done 2026-11-28: new
  "Unique and legendary attacks" table (engine `uniqueAttacks`): iai on dodge with expected calm, Excaliblast at stage 8
  from banked skill peaks, scythe burst / Blood Moon soul cycle.
- [x] Archer: `lg_rudra`, `lg_falken`, `lg_ds`, `lg_lyre`, `u_owl`. Done 2026-11-28: Rudra 3 rains + holy, Ballista self
  bounces ×1.18, Lyre Bis cooldown cut + proc chance, Owl Jupitel on crits (unique attacks); Falken side shots are a
  breakdown note (they mostly hit other targets).
- [x] Gunslinger: `lg_grenades` Destroyer, `u_overload` Juperos Railgun. Done 2026-11-28: grenade hit in Desperado's DPS,
  Apocalypse Cannon at stage 8 from banked basic damage (unique attacks).
- [x] Mage: `lg_firewall` Mighty Staff. Done 2026-11-28: fire ring, one wall ×1.5 on a lone target.
- [x] Acolyte: `lg_heal`, `lg_asura_echo` / `lg_asura_haste`, `lg_kaiser`. Done 2026-11-28: Heal smite (own casts in
  unique attacks, card Heals in procs), Asura full-haste cooldown + ghost echo in DPS, Kaiser area blast noted on its proc.
- [x] Merchant: `lg_molten`, `u_quake`. Done 2026-11-28: quake cycle in unique attacks; molten metal shown per forge
  break (the builder has no forge-break rate).
- [x] Thief: `lg_backstab`, `lg_chain_double`, `u_moon`, `u_sonic`. Done 2026-11-28: Back Stab lone-target stabs for every
  build (growth, repeats, EX escalation and LUK jumps), Sucsamad double chain, moonbeam and seal burst attacks.
- [x] Ninja: `lg_mirror`, `u_kraken`. Done 2026-11-28: shadow throws ×(1 + 0.6 × mirrors), water Huuma every 1.8 s.
- [x] Taekwon: `lg_soul_chain`, `lg_fkick`, `u_cosmos`. Done 2026-11-28: spirits ×1.3 on Eswoo-bound targets, Sky Leap
  rebounds noted (other targets only), Union uptime with Star of Blessing.
- [x] Doram: `lg_picky_chain`, `lg_spear_meteor`, `lg_carrot_stun`, `lg_catnip_powder`. Done 2026-11-28: Picky hatchlings,
  spear meteors (max 1 per 0.9 s), carrot rains (never on bosses), catnip powder; Picky fire bursts noted (not in DPS).
- [x] Super Novice: `u_clones` Clone Blade. Done 2026-11-28: clone cycle + Final Experiment in unique attacks.
- [x] Any class (MVP uniques): all 13. Done 2026-11-28: flies, eruption + lava + fury cooldowns, shatter, spear + blood
  pool, Skeleton Generals on bosses, golden wave, Queen's Storm, ants, holy columns, gifts, Bulwark release, Ankh per
  revive; Turtle's Magnum Break is its when-hit proc. Reflect damage and kill-paced parts are notes (no rate).

## 2b. Damage table (the user's priority 2026-11-28)

- [x] Done 2026-11-28: `damageTable` + Damage table section (sortable; Share and total DPS) and a Monster picker on the
  Target (element and kind from the game's monster data). One table, rocalc-style, against the chosen monster as a meter: every damage source of the build in its own row
  (active skills, procs on hit and when hit, elemental reactions, status combos, burn / bleed / poison, unique and
  legendary attacks, summons, pet), each with its single hit and its theoretical DPS (cooldowns, casts, uptime), sortable,
  so the user can compare what is worth more in each situation.

## 3. Technical debt (now, before any new mechanic: the user, 2026-11-28)

- [x] Lint ratchet to zero (178 findings in app.js, engine.js, library.js), guarded by a before/after snapshot of every
  rendered page, library page and damage table.
- [x] Python C901 in `tools/gdconst.py` and `tools/stat_refs.py`: split, byte-for-byte check of `data/db.json`.

## 4. Not calculated yet (after the debt)

Refactor guard used for section 3 (snapshot of every builder action, Library page and damage table) lived in the
session scratch folder, not in the repo: rebuild it before any large refactor.

- [x] Smith temper element: Done 2026-11-29. temper_* powers (Active powers) turn a Blacksmith's neutral basic / skill hits, not
  autocasts, into that element (main.gd:6603, forge.gd:48).
- [x] Steel Body's proc bonus: Done 2026-11-29 (proc kinds × (1 + proc_power × buff_boost), +STEEL_HIT_PROC when-hit chance;
  Gospel's +GOSPEL_HIT_PROC too, player.gd:4241 / 4300).
- [x] Kill-paced effects: Done 2026-11-29 with a Kills per second input: Megingjard Thor stacks (average over the fight), Bone Helm
  skeletons, Beelzebub brood flies; Book of the Dead souls already an input. Golden Thief Bug's reflect (mechanics / projectiles only)
  stays a note; kill-paced hits on other monsters (rift, aspersio, soul chain, plague) belong to horde mode.
- [x] Horde mode: every row is one target; damage on other monsters (Falken side shots, Sky Leap rebounds, cleave,
  AoE spread) is a note. A crowd-size input would need every area / bounce rule. Done 2026-11-30 as 6.4 / 6.4b (manual crowd).
- [x] Shortcuts: Done 2026-11-29, none left in the engine. Exact circle-in-square share; Bunny Charm E[min(cap, Bin)] per cast;
  Clone Blade casts with tag u_clones; Dancer's Whip steps per hit call (a pooled swing is one) with each hit's raw base; Monk
  combos as a seeded run (random gaps lose charges, Chain Crush at ≥ 12).
- [x] Sheet run state: Done 2026-11-29. Immortal Stew / Root of Life HP from Kills per second (kills at half the fight), Kafra
  Emperium (×emp_mult power), Out of Luck oath input (Flee / Perfect Dodge). Checked, no change: songs.has(id) holds every owned song
  while in combat (player.gd:5771 _tick_songs), so the one "Songs playing" box is exact; power_dex is the DEX at pick time, equal to the
  sheet's DEX unless it changed after. Bone Helm bone_hp: max HP × (1 + 0.15 ln(1 + bites / 50)), bites of the skeletons alive over half the fight (2026-11-29).
- [x] Party buffs: Done 2026-11-29. Party buffs (co-op) section: an ally's buff skill at its level × its power (default
  PARTY_BUFFS, no buff power), skipped when yours is at that level or higher (player.gd:1772); ensembles: Drum's stats, Eternal Chaos
  +40% and element ≥ ×1, Ring of Nibelungen ×1.5 on skills (encore.gd:572, main.gd:6753); The Sun tarot card.

## 2c. Damage meter rows like the game's (the user, 2026-11-28)

- [x] Done 2026-11-28: skillHit `parts` (skill, Coma, Encyclopedia echo, Odin, grenades, catnip powder, spear meteors,
  ghost Asura) become their own rows; one Coma row for every source on a boss (u_coma); Lex Aeterna row from its cast
  rate (lex_aeterna), the target checkbox no longer multiplies every hit in the table. Read how the in-run damage meter splits damage (`main.gd` `_meter_add`, `meter_extra`, `meter_name`, tags) and give
  the damage table the same rows: each item/card effect in its own row next to the skill that triggers it (Encyclopedia
  echo, Coma extra, Lex Aeterna extra, Gungnir strike, Destroyer grenades, burns from skills, …).

## 2d. Library (the user, 2026-11-28)

- [x] Equipment "Can equip" filter by class line (base + jobs, can_wear / weapon_allowed / usable_shield; souls by their
  source), rarity by Rank 1..n / Legendary / Unique / Soul. Done 2026-11-28.
- [x] Skills: Kind (Damage / Buff / Debuff / Heal / Barrier / Passive / Summon / Utility), the game's own chips
  (hover_card.gd:247-295, menus.gd:9041) with one DEX tag from the code replacing the generic one, a note where the
  tooltip disagrees (Ninja Aura shows DEX, code none: player.gd:2817), "Grows with" = the formula's variables, one line each
  for the Pacts / Cards / Food / Pets / Gear / Account that feed them, "How it hits" in words, weapons per part of Right /
  Left Hand Mastery, EX skills' owners. Done 2026-11-28.
- [x] Classes: Dancer / Gypsy (dance book) and Oboro (female) skill lists and names in the list, skill tree and "Used by";
  what each job adds (HP %, damage, damage ×, job weapon). Done 2026-11-28. Builder: Female and Book inputs (player.gd:943-949,
  5551), song / dance weapons by book (equipment.gd:898).
- [x] Ninja Aura and DEX: settled 2026-11-28, the code wins (player.gd:2817, skills.gd:1678: no DEX); the user agrees.
- [x] Interactions (the user, 2026-11-29): every damage row answers beforehand what changes it, by pacts, food, cards, equipment
  (and souls), sets, pets, skills, powers and account, with the pacts and dishes that do nothing, who autocasts it (on attack /
  when hit) and which item effects reach an autocast. Measured by `tools/relations.js` (every class / job, evolved skills, each
  item and proc card on every class / job that can use it; every stat / effect key, pact and power; normal, MVP, undead with
  ailments; the hit itself vs the same hit more often) into `builder/relations.js`; Library "Interactions" section, and a
  "Damage it changes" part list on item, card, pact, food, pet, skill and stat pages. Done 2026-11-29.
- [x] Interactions, every path (the user, 2026-11-29): rows that only exist in combination (a card Heal smites only with
  Quadrille) are measured on build + the thing that makes them (up to 3 steps), soul probes added, and each item / card / skill
  page shows its rows inline with what changes them. Done 2026-11-29.
- [x] Game update 0.2.15 (2026-11-29): Paladin v2, Provoke, Lord Knight (Berserk frenzy, spear concentration, Aura Blade on
  skills, Spiral refine, Muramasa), Kihop past 100%, tempered elemental weapons; stance kicks rolled per basic hit and
  Martyr's Reckoning's basic (both missing before). `docs/history.md` §12.
