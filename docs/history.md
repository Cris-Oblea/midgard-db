# History: every audit pass (frozen log, not the current state — see STATUS.md and docs/coverage.md)

Scope: all 169 decompiled scripts (base 0.2.11 PCK + 0.2.13 patch). Every system that can change a character's
numbers was traced to the code that applies it. Status legend:

- **Builder** — modelled in the planner (sheet, per-hit damage, analysis table).
- **Library** — full data + text in the library, but its effect is situational/dynamic and not in the hit number.
- **N/A** — does not change character numbers (UI, network, cosmetics, towns, quests).

## 1. Character power systems

| System | Source | Status | Notes |
|---|---|---|---|
| Classes, 2nd jobs, transcendent jobs | `CLASSES.job2/job2_alt/trans`, `player.gd next_job` | Builder | Job `dmg_bonus` (additive), `dmg_more` (multiplier), `hp_bonus`, extra skill/passive slots, ASPD bonus. |
| Rebirth | `save.gd rebirth_stats`, `REBIRTH_STAT_BONUS` | Builder | +2 to every stat (base part), +1 legendary slot, soul slot, class level cap. |
| Class stat points | `save.gd stat_points` | Builder | (class level − 1) / 2 points, entered as "bought". |
| Run stats | level-up choices, `CHOICE_RARITY` | Builder | Entered as "run". Full value up to cap 10 (+ wings), ×0.5 above, per part (base / run separately). |
| Skills, over-level, evolution, slots | `skill_value`, `EVOLUTIONS`, `max_skills/max_passives` | Builder | Over-level growth, evolved level = 1 + (Lv − 5), slot limits shown as warnings. |
| Plagiarism / copied skills | `PLAGIARISM`, `is_plagiarized`, `rogue_copy` | Builder | Copies use the higher of STR/INT; Rogue/Stalker copies ×2 damage. |
| Equipment: 12 slots | `EQUIP_SLOTS` | Builder | Weapon, shield (or off-hand weapon at 50 %), armor, garment, shoes, head, mid/low face, 2 accessories, wings, soul. |
| Slot tier (0–3) | `ITEM_TIERS` ×1 / 1.3 / 1.6 / 2 | Builder | Multiplies base mods. Legendary/unique items have 0 slots (×1). |
| Refine | `_base_mods`, `REFINE_STAT_STEP`, `REFINE_OVER_DMG` | Builder + Library | +15 %/level on positive base mods (crit dmg 1/3), per-refine table, weapon over-refine +5 % dmg/level past safe. Growth tables per item. |
| Grade + Harmony | `WEAPON_GRADES`, `GEAR_GRADES`, `harmony_of` | Builder + Library | Weapon grade multiplies all damage; gear grades by slot; Harmony repeats grades ×share with ≥5 pieces. |
| Sockets + extra sockets | `sockets`, `SOCKET_MAX_*` | Builder | slots + extra (1 normal, 2 legendary). Mid face takes head cards, low face none, wings MVP cards only. |
| Cards (socket + album) | `CARDS`, `card_slots` | Builder | Mods, effects, procs; album 1 + Card Slot upgrade (max 4); wing cards × (1 + wing_card). |
| Card fusion / eternal cards | `card_fusion.gd`, `eternal` | N/A | Makes socketed cards permanent; values unchanged. |
| Star potential | `potential.gd`, `POTENTIAL_LINES` | Builder + Library | 3 lines, Rare/Epic/Legendary/Perfect values, ×1.5 fx on two-handed weapons. Souls can't have potential. |
| Purple traits | `PURPLE_TRAITS`, `trait_tier` | Builder + Library | Tier = item slot count; only non-legendary items with ≥1 slot. |
| Souls | `soul_of`, `soul_active` | Builder | Give the source item's effects/proc while the source is not worn; need rebirth. |
| Sets (2/4-piece, card sets) | `SETS`, `active_sets` | Builder | |
| Wings refine | `wing_fx` | Builder | Stat cap +2/+4/+9, wing card bonus, Ymir, stun, broken-boss damage. |
| Two-handed weapons | `TWO_HANDED_KINDS` | Builder | Positive mods ×1.5. |
| Weapon kind feel | `WEAPON_KIND_ATTACK` | Builder (ASPD) | ASPD/damage/reach delta vs the job's own weapon kind. Damage part affects basic attacks only. |
| Pacts (3) | `PACTS` | Builder | Mods + effects. Devotion/Obsession/Solitude per-free-slot parts: **not** modelled (depend on free slots). |
| Food (3 = cook level) | `RECIPES` | Builder | |
| Pet | `PETS` | Builder | Permanent mods/effects. Pet skill powers (`PET_POWERS`) are timed: Library. |
| Homunculus aura | `HOMUNCULI.aura`, `MUTATION_AURA` | Builder | Homunculus attacks themselves: Library. |
| NPC upgrades / Sage upgrades | `UPGRADES`, `SAGE_UPGRADES` | Builder | Sage: passive slot counted; rerolls/book are run utilities. |
| Tower account rewards | `TOWER_REWARDS`, `tower_dmg/tower_hp` | Builder | Power floors (+10 % dmg & HP each), legend slots, tower gear scaling up to floor 200. |
| Altars (repeatable) | `altars.gd:448`, `karma.gd` | Builder | Normal altars add listed keys; Karma altars (Baldur, Hel) put dmg into `risk_dmg` (multiplier). |
| Tower blessings | `TOWER_BLESSINGS`, `tower_run.gd:875` | Builder | dmg part goes to `risk_dmg`. Wheel buffs/curses: Library (not yet listed). |
| Titles | `TITLES.effects` | Builder | Only `drop_find` today. |
| Coins, Hel marks | `COIN_DMG`, `HEL_MARK_DMG` | Builder | |
| Target: element, boss, MVP, elite, status, Spider Web, danger | `damage_enemy` | Builder | |
| Cosmetics / gacha | `COSMETICS` | N/A | No stats (fields: name, slot, view, rarity). |

## 2. Damage mechanics outside the per-hit number (Library / docs)

| Mechanic | Code | Status |
|---|---|---|
| Basic attack (ATK, swing hits, power, cleave, double) | `player.gd:3102, 3301, 3449, 3465` | **Builder** (DPS + cleave). |
| Card/gear procs, proc power bank | `player.gd _proc_cast` (3975+), `PROC_HELD_POW` | **Builder** (casts/s, banked power, DPS). |
| Elemental reactions (Wizard / pact Elements) | `main.gd _wiz_combo` | **Builder** (6 reactions). `COMBO_MULT` 2.1 in 0.2.13. |
| DoTs (poison, burn, bleed) | `dots.gd`, `main.gd apply_poison` | **Builder** (per application / per second; heat & crowd noted). |
| Summons, plants, homunculus attacks | `summons.gd`, `homunculus.gd` | Not simulated. |
| Songs / dances, Encore | `encore.gd`, `song_power` | Not simulated. |
| Job engines | `job_engines.gd`, `paladin.gd`, `lord_knight.gd`, `soul_linker.gd`, `forge.gd`, `thief_arts.gd`, `sniper.gd`, `encore.gd` | **Builder** (Job engine panel: you set stacks/heat/resonance; `docs/job_engines.md`). Gunslinger marks, Doram pets, Ninja: docs only. |
| Uniques (29 `u_*` effects) | `uniques.gd` | Library: item text, linked constants (`U_*`), code reads. Coma is in the hit breakdown docs. |
| Legendary effects (31 `lg_*`) | `legends.gd`, `main.gd`, `skills.gd` | Library, same. |
| Lethal crit / Assassinate, sleep crits | `main.gd:6601+` | Docs. |
| Lex Aeterna, Coma, Thor stacks, Endurance break | `main.gd`, `stagger.gd` | Docs. |
| Oaths, Hell features, raids, Morroc | `oaths.gd`, `hell_late.gd`, `mvp_raid.gd`, `morroc_event.gd` | Monster side; Oaths give **no** player damage. Danger/Hell HP & damage scaling table in Library → Monsters. |

## 3. Findings

1. **Native combat core (new in 0.2.13).** `damage_enemy` runs `CombatCore.damage()` from `midgard.dll` when the
   library loads (`main.gd:6331`); the GDScript body is the fallback and the reference used here. Ghidra check
   (`tools/ghidra/DumpStringRefs.java`, output in `src/native/ghidra_out/`): the DLL hard-codes no balance numbers —
   it reads 109+ constants **by name** from GameData at setup (function `0x180002850`: `ASSASSINATE_BONUS`,
   `BLEED_*`, `ULTRA_CRIT_BONUS`, `weak_bonus`…), so every number matches the script. The developer also keeps a
   native-vs-script damage test (`debug_menu.gd:2735 _elemreal_test`, toggling `core_off`). A line-by-line
   comparison of the native formula order was **not** done (the function is large and optimised).
2. **`*_pct` stats from album cards, pets, food and skills do nothing.** `stat_pct` is computed
   (`player.gd:1633`) before those sources are added, so e.g. an album card with `+int_pct` does not raise INT.
   Gear, potentials, pacts and upgrades do count.
3. **Wings sockets.** Code gives a 3rd socket at refine ≥ 5 (`equipment.gd:506`, `WING_LEVELS` text too); in game
   the user sees 2. The planner uses 2.
4. **Elemental reactions keep `weak_bonus`.** Since 0.2.13 the reaction divides out the `again` multipliers
   (vs boss, agony, acid…), fixing the old double application, but `weak_bonus` is not in `again`
   (`main.gd:6520, 6549`), so reactions still carry it.
5. **Healing → damage cap.** Bible of the Fallen Bishop converts at most 20 % max HP per heal
   (`uniques.gd:692`); heal power past that point adds nothing to its damage (the planner computes the threshold).
6. **Defence never caps but saturates:** Def/(Def+30). Flee caps at 65 %, Lucky at 25 %, block at 60 %,
   grade damage cuts at 50 %, VIT cut at 25 %.
7. **Overflow that is not lost:** crit above 100 % → crit damage; area above cap → skill damage;
   duration above cap → skill damage; attack delay below 0.08 s → extra hits per swing.
8. **Monsters have no defence**; only elements, Kyrie shields and boss hooks reduce damage.
9. **Burns double-count `weak_bonus`.** The base handed to `burn_on` keeps `weak_bonus` and every fire tick
   applies it again (`main.gd:6520, 6743`, `dots.gd:111`) — the same root as the combo finding in 0.2.11.
10. **Cards that cast a skill you own don't cast it**: they turn into +chance×6 skill damage (`player.gd:3781`).
11. **Starter weapon level** (`weapon_level` for rank-1 weapons) is approximated in the planner; it only shifts the
   over-refine threshold of those weapons.

## 4. Third pass (2026-11-28)

Now in the builder: summons (plants, Doram pets, homunculus; pace from attack speed, `summons.gd`, `doram.gd`,
`homunculus.gd`, `_core_summon`), song damage (`song_power`, Bis, chorus), Ninja mirrors / charms / fire ninjutsu,
Gunslinger Dragon Tail (`rebel.gd`), on-hit procs (`_autocast_when_hit`, hits-taken input), Devotion / Obsession /
Solitude (free attack slots), Vengeance and Agony (`main.gd:6418`), grace on own buffs (`grace_on`), Left Hand
Mastery and off-hand weapons for dual-wield jobs, Coma (expected) and Encyclopedia echo. Every `u_*`/`lg_*` effect
shows its implementing code in the library. Native core check (Ghidra, `tools/ghidra/DecompileAt.java`, output `src/native/damage/`): `CombatCore.damage` is
bound to `0x180004a40` (a timing wrapper) → implementation `0x18001a000` (4182 decompiled lines). Compared with
the GDScript `damage_enemy` body (`main.gd:6324-6830`):
- **Constants:** all 34 GameData constants the script uses are passed to the native core in `setup`
  (`main.gd:536-575`); the DLL hard-codes none.
- **Effect keys:** the 14 `effects` keys the script reads are all referenced by the DLL.
- **Numeric literals** in the native function match the formula literals of the script: 0.01 ×4 (the `again`
  floor), 0.9 / 1.1 (spread, Weapon Perfection), 1.01 ×2 (weak element threshold), 0.99, 0.08 (crit coins),
  1.0 ×56 vs ×58. The script-only literals (0.25, 0.45, 0.7…) are colour components of damage numbers.
- **Fields:** of 101 player/enemy fields the script touches, the 7 not named in the DLL are helper methods whose
  underlying fields the DLL reads directly (vengeance timers, kick streak, dishes, gallop, hp, knock); `own_element`
  only feeds the damage meter.
Conclusion: the native core is a port of the same formula with the same inputs. A full semantic read of the 4182
lines (operation order) was not done; numbers in the planner come from the script path.

## 5. Fourth pass (2026-11-28): slots, account, target states

- **Starting gear limits** (`game_data.gd:13678` `loadout_legend_max`): legendary = 1 base + 1 after rebirth + 1 per Endless Tower "legend" floor (20/40/60/80/100) = 7; unique = 1; pieces = 2 + Pushcart (6) = 8. Wings count as legendary in the builder because the user confirmed it in game; the code only counts items with `legendary` (the Sword Wings have no such flag). Discrepancy noted.
- **Copies** (`player.gd:1180` `_copied_now`): every class has `PLAGIARISM_ANY` (1) global copy; Rogue/Stalker add `PLAGIARISM_ACTIVE` (3). Only skills in `PLAGIARISM` (learned from MVPs/bosses) can be copied; at most `PLAGIARISM_MULT_MAX` (2) damage-multiplier skills (`plag_mult_trim`, warning only in the builder).
- **Passive slots** (`player.gd:1222`): 2 base + 1 job + 1 rebirth + 2 Secret of the Runes (Sage Chingue) = 6.
- **Account**: Kafra (`UPGRADES`, grouped by `UPGRADE_SECTIONS`) and Sage Chingue (`SAGE_UPGRADES`) upgrades are global and can be switched off (`save.gd:778` `upgrade_active`, `NO_TOGGLE`). The builder keeps them in a separate browser store shared by every build; default = all bought, Challenge curses off. Death Sentence (`doom`) adds +30% vs bosses/elites (`DOOM_BOSS_DMG`).
- **Target states now in the hit chain** (`main.gd:6324-6520`): Frozen counts as water and Stone curse as earth for element and weak_bonus (`enemy.gd:501`, was missing); stunned boss = Broken ×(1 + `BROKEN_DMG` 0.3 + wing_broken) and `PUNISH_SKILLS` ×(1 + `PUNISH_DMG`); trapped (trap_vuln); Judgment stacks on holy hits (`JUDGMENT_PER`). Then (5b) every target debuff, valued from the build itself (`engine.js debuffValues`, — when the build has no source): Full Strip (`strip_taken`, bosses only with EX), falcon Prey (Sniper + Steel Crow, `PREY_DMG`/stack), Hunter's mark (arrow users, basic + `uses_arrows` skills), acid/melt (Acid Terror, Acid Demonstration, Quagmire, `melt`), Intimidate (skill hits), Signum Crucis (frail × buff_mult_for × grace, ×`SIGNUM_UNDEAD` on undead/shadow, `boss_frail`), Gloom night (`u_gloom`), Provoke EX / Eswoo mark (the higher, after the crit roll), Lex Aeterna (next skill hit). Bosses take no status (`main.gd:9320`): stun = Broken, freeze/stone = boss mark (only the combo element hits as vs water/earth, weak_bonus applies), drowsy (Poise ≥ 50%) = `dream_vuln`. Sleeping monsters take a sure crit (`main.gd:6563`, not DoTs). `combo_share` only feeds the damage meter. Copies: `sn_mult` copies are counted against `PLAGIARISM_MULT_MAX`.
- **Wings of Hel** (`equipment.gd:628`): awakened Sword Wings, positive base mods ×`HEL_WINGS_MULT` (1.5) except `HEL_WINGS_KEEP` (count).
- **Translations**: pet eggs ("Huevo de …") and wing level texts were not passed through en.po; `build_db.py` now translates every string that has an English entry.

## 6. Code audit vs game (2026-11-28, ponytail-audit)

Fixed (each has a test in tools/test_engine.js "audit"):
- Class points after rebirth use class Lv 50 (`save.gd:1012` points_level): 24 points, not (Lv-1)/2.
- Skill element (`skills.gd:14 element_of`, `:60 melee_element`): melee_arc/aoe_self/backstab/asura physical skills without an element take the weapon (or endow) element; `uses_arrows` and archer falcon skills take the ammo element; random-element skills average their elements.
- Ammo (`AMMO`, `player.gd:3230-3270`): element, `arrow_bonus` (×(1+arrow_dmg), ×(1+ENDOW_MATCH) when it matches the weapon) on the ranged basic attack and arrow skills, `arrow_mult` (archer_arrow → arrow_skill_dmg, thrown → throw_dmg), ammo DoTs (`AMMO_DOT`, `dots.gd:30`). Weapon endow is now selectable.
- Powers (`player.gd:1571`): temporary buffs from skills, legendaries, pets and map pickups; own powers × (1 + gear/card buff_power, dmg keys at BUFF_POWER_DMG_SHARE) + grace, × DEX for DEX_POWERS and Soul Linker spirits.
- Bard/Dancer `BARD_POWER` ×1.6 on every skill and basic hit; songs bonuses × `bis_mult` during Bis (`player.gd:1745`).
- Monk spirit spheres: +SPHERE_ASPD ASPD and +sphere_power basic damage per sphere (`player.gd:1976`).
- `needs_weapon` (Katar Mastery only with a katar); area + magnet × magnet_area (Treasures of the Gods 4 pieces).
- `card_merges` (`game_data.gd:6052`): heal/shield/buff/summon/no-damage and CARD_SKILL_CAST card procs still cast when you own the skill and add no damage bonus.
- Merchant bank damage (`merchant_bank_dmg`) and cart skill zeny multipliers (`skills.gd:878`: run zeny, bank_power, Golden Axe, Mammonite early levels).
- Stalker `lg_strip_arrow` (Double Strafe × loot) and Paladin `lg_cross_mark` (Grand Cross on a marked target).
- `weapon_level` of rank-1 weapons ported exactly (first weapon of the class = 1, else 2); the skill slot count now comes only from the engine.

Still not modelled: Encore note multiplier (`ENCORE.note_mult`), mild_wind kick element, the per-shot DoT weight of basic swings (`swing_dot_weight`), forge weapon base mods at refine + temp (`player.gd:1763`).

## 7. UI pass + last modelling gaps (2026-11-28)

- Equipment counters: pieces exclude `LOADOUT_FREE_SLOTS` (mid, low, wings, soul; `save.gd:2476`); legendary counts only items flagged `legendary` (wings are not; the user confirmed 7/7). AGENTS.md updated.
- Empty sockets ("" after removing a card) crashed `sheet`, so the page kept the old numbers until the next change; `cardsOf()` now skips them (test "sockets").
- Homunculus only with Call Homunculus or a Merchant/Alchemist/Creator wearing the Embryo (`player.gd:2991`, `embryo_baby` = Lv1).
- Smith forge (`player.gd:1762`, 2826-2886): extra temp refine → weapon base mods at refine + forge, skill_dmg +FORGE_SKILL per total refine (always, also at forge 0), forge_basic, cart heat from forge_temp_levels.
- Encore (`encore.gd:65`): Musical Strike +SONG_STRIKE per song; Dissonance/Scream/Arrow Vulcan +NOTE_DMG per note (user sets notes).
- Mild Wind (`skills.gd:2502`): basic attack and weapon-element melee skills take the best of MILD_ELEMENTS vs the target.
- swing_dot_weight is described (n hits per swing roll as n^0.75); the builder shows DoT per application, not per second.
- Builder UI: item/card picker with search by name, stat or effect; new items start at max refine, max grade, all extra sockets and Perfect potential tiers; active sets with 2/4-piece state; actives and passives apart; pacts and dishes cannot repeat; class level only shown before rebirth.

## 8. Second audit (2026-11-28): sweeps + remaining gaps

Tools: `tools/sweep.js` (engine: every class/job/skill/item/card/pact/dish/pet/power × 4 targets, 3510 checks), `tools/sweep_library.js` (every section and detail page, 1228), `tools/sweep_builder.js` (drives app.js with a stub DOM: every class/job, every item through the picker, every album card and pact, 7877 actions). All pass.

Fixed in this pass:
- Rogue/Stalker with Intimidate: ROGUE_OWN skills × proc_level_mult (`thief_arts.gd:656 own_growth`, via `skill_mult_for`). Large at high levels (×4.2 at Lv200).
- Gunslinger mark skills and Taekwon kicks (not Soul Linker): max(skill mult, proc_kind_mult) (`player.gd:2267 own_as_proc`).
- Proc INT part uses basic_stat (Mace Mastery) like `proc_int_basic`.
- MVP pet skills deal damage: dmg × MVP_PET_DMG × (1 + MVP_PET_LEVEL_DMG × (Lv − 1)), skill_mult, shown under Summons (`main.gd:16125`).
- Per-hit unique/legendary multipliers with run state: Orc Hero Helm (nearby monsters), Book of the Dead souls, Tiger Footskin fury, Crimson Bolt mark, Mysteltainn Bash kills, Berserk Knuckle fury (`uniques.gd damage_mult/tiger_mult`, `legends.gd damage_mult`).
- Titles: one per group (`title_effect_ids`).
- Library: every u_/lg_ effect is tagged "in builder" or "text only".

Still text only (46 of 60 unique/legendary effect keys): each changes one skill or adds its own attack inside skills.gd/uniques.gd (e.g. lg_masamune, lg_gungnir, u_flies, u_owl, u_volcano, u_kraken). The library shows their text, constants and game code; the builder numbers leave them out.

## 9. Game update 0.2.14 (2026-11-29)

Patch `patch_0.2.14.pck` (base still 0.2.11) decompiled into `src/0.2.14/` with the README steps; 30 scripts differ from 0.2.13.
- **Changes the planner models:** skill / legend powers now take food `buff_power` too (`player.gd:1589-1594 power_boost`
  = gear + cards + dishes, `:5538 power_mod_mult`; the formula is otherwise the same: `(1 + (boost + grace) × share) × dex`).
  Mastela Fruit Wine now boosts powers; engine `powerValue` and the Library "(gear, cards and food only)" note follow.
- **Changes with no effect on the numbers:** legendary drop redirect (`LEGENDARY_REDIRECT` 0.3, `equipment.gd:786`),
  wings left out of the random gear pool (`equipment.gd:805`), Endless Tower resume / encrypted run save, MVP raid
  Ymir gift now adds to the Ymir stacks (`mvp_raid.gd:1039-1049`, raids are not in the planner), host max HP in co-op,
  quick job change, per-path pick orders, web/native loading guard.
- **Native core:** `midgard.dll` changed. Ghidra (same scripts as §4): the string references are the same set;
  `CombatCore.damage` moved `0x18001a000` → `0x180019ff0` with the same size (28921 bytes) and the same 4182
  decompiled lines (2 differences are argument-register artefacts). The bleed / burn / meter / setup functions changed
  size only through string temporaries and call order; their arithmetic is identical. No formula change.
- Every `file.gd:N` citation in the engine, page, tests, tools and live docs was remapped to 0.2.14 lines (difflib
  match of 0.2.13 → 0.2.14); this log keeps the line numbers of the version it was written against.

## 10. Audits, the damage meter and autocasts (2026-11-29)

- **Items audit** (BACKLOG 0) vs equipment.gd / potential.gd: matches; trait tier is clamp(slots, 1, 3).
- **Sheet audit** vs player.gd recompute / _counters: job_only bonuses need a job (job_line_id is "-"), Rogue / Stalker bow style,
  coins capped by the coins effect, Berserk ASPD, mutation = Call Homunculus EX, extra homunculi; added Heat Barrel, Critical
  Explosion, Maximum Power-Thrust, soul bonds, Morroc toys, Karma boons, feathers, regen, move cap, Sleipnir gallop.
- **Damage meter parity** (the user): extract.py lists every meter tag (data/meter_tags.json); coverage.md checks each has a row.
  New rows: Elemental Combo (seeded mark machine), Auto Counter, the defence cascade (Grasshopper, Aegis, Riposte, Reflect Shield,
  Paladin Judgment, Nine Tail reflect), toys, Kafra Star, Yggdrasil, Kaizel, Ka-Kaite, Kaite wave, soul chain, Impulse slashes,
  Aspersio, Dragon Tail, Forge Blast and molten metal (forge breaks over fight_time), Mirror Image shadows, sea wave, Martyr's
  Reckoning, cart ram, Gospel smites, Tarot of Fate, Wrath of Thor (Poise model). n/a: prop, u_rail, homun_combo (no source).
- **Autocasts** (the user's Roguemaster question): a proc runs Skills.cast with tag "proc:<skill>"; the engine now runs the same cast
  math for procs (legend cast effects, lone-target hit rules, job engine power), and the Library shows per effect whether autocasts
  trigger it (engine PROC_FX). Fixed: Roguemaster's Double Strafe strips like Full Strip even without the skill.
- **Non-skill tags** take skill_mult (higher of STR / INT; INT for MAGIC_TAGS, player.gd:2239); the engine used STR.
- **Rest of the audit (BACKLOG 0):** skill value steps, DoTs (basic DoTs on the pooled swing, poison stacks building up), summons
  (alive from duration / cooldown, homunculus hits / puddle / special / extras, pet strikes on different monsters, pet DoTs), analysis
  (move cap), pipeline (stat dictionary over every table), library (pact fields). All match the code or were fixed with a hand test.
- **Section 4:** temper element, Steel Body / Gospel proc bonuses, kills per second (Thor stacks, skeletons, brood flies, Stew / Root
  HP), Kafra Emperium, Out of Luck oath, party buffs and ensembles; every `shortcut:` replaced (exact square share, binomial stuns,
  Clone Blade tag, Dancer's Whip calls, Monk combo run). Open: horde mode (needs a crowd model). Later: Bone Helm bone_hp from the skeleton bites (uniques.gd:538) in max HP.

## 11. Interactions in the Library (2026-11-29)

The user wanted every relation answered beforehand ("does this item's skill get Pact X, food Y, card Z; can it be autocast"),
not only browsable. `tools/relations.js` measures it with the engine instead of hand-written lists: for each probe build and
each modifier it compares every damage-meter row (hit and DPS apart) on three targets, and `builder/relations.js` keeps the
codes. Findings while checking: the Quadrille smite takes Pact of Solitude only through its crit per free slot (the basic
damage part is basic attack only); Murasame's shadows throw a Huuma autocast too (same hit, more often); cooldown raises a
skill's hit itself only where Dragonology turns haste overflow into damage. Skills no class lists in 0.2.14 (Frost Diver,
Brandish Spear, Throw Kunai and 15 more) only hit as card / item autocasts. The gate checks the file was built from the
current db / engine (`relations are current`); regenerating takes about 5 minutes.

Second pass on the same day (the user: "you followed one path only"): a card Heal smites only with Quadrille, so the card's
Heal row is 0 in every single probe and was never measured; with Mastering / Vitata Card it is a proc hit, so Pact of Overload
(×1.9), Pact of Might and Solitude's basic-damage part (through basic_mult in proc_kind_mult, main.gd:6833) all raise it. The
generator now keeps every row that only appears when a modifier is added and measures that build + modifier again against
everything (up to 3 steps; the builds a player could make first: pacts / powers, then keys an item the class can wear gives),
adds soul probes, and the Library shows each item / card / skill's rows inline with what changes them ("Only appears together
with" for combination rows). 547 rows, 202 of them combination-only.

## 12. Game update 0.2.15 (2026-11-29)

Patch `patch_0.2.15.pck` (base still 0.2.11) decompiled into `src/0.2.15/`; 39 scripts differ, 3 are new (build manager,
training lab, memory test: UI / tooling). `buff_v2()` (game_data.gd:5803, `buff_lv` meta) is set only by the debug menu
(`--buffv2`, debug_menu.gd:78 and its benchmark), which exists only in the editor or with `--test-menu` (main.gd:892): off in
play, not ported. `paladin_v2()` is "not paladin_v1", also debug-only: **on** in play.
- **Paladin v2:** Crusader / Paladin learn Shield Boomerang and Spear Quicken (+EX: basic hits pierce a line, other targets);
  Grand / Holy Cross weigh the higher of INT / STR at 0.5 + HP, Shield Boomerang STR + HP (paladin.gd:89); shield skills +0.15 per
  shield grade (player.gd:2489); Holy Cross EX leaves the Holy Cross (×1.5 on Grand Cross and shield skills); Shield Chain hop k on
  the same target ×(1 + 0.15 k) (paladin.gd:375); Martyr's Reckoning ×2 and the wave ×3 every 0.2 s; a blocked hit reflects half.
- **Provoke** deals no damage; vuln 0.06 + 0.01 / level (EX 0.2), armor 6 / 14; a taunt counts as a free slot for Solitude.
- **Lord Knight:** Berserk is a frenzy while a monster is within 8 m (full ASPD / damage, max HP × 0.5, player.gd:1857) instead
  of scaling with missing HP; Spear Mastery adds concentration (+spear_conc per stack on every own skill, +3% damage taken per
  stack); Aura Blade gives half of itself to own non-lance attack skills; Spiral Pierce × (1 + 0.06 × weapon refine) ×
  (1 + spiral_dmg). New items Katzbalger, Gigantic Lance (two-handed, spiral_dmg 0.5) and the legendary Muramasa (parry +10%,
  Edge cap 15, a riposte every 2 parries and a crimson cut ×2 toward the attacker).
- **Taekwon:** a stance kick past 100% stance chance hits × (1 + the excess) and may double cast. Found while porting (also
  true before): the engine paced stance kicks by their 1 s cooldown, but the game rolls them on each basic hit (on-hit kicks on
  each hit taken, HIT_ICD apart), the owned kicks in a random order, first success fires (Union: always), one per beat + rest;
  now modelled so (player.gd:3805, :4966). Martyr's Reckoning's own basic (max HP %, main.gd:6644) was not modelled either; now is.
- A tempered non-neutral weapon hits in the tempered element (player.gd:3356). The Excalibur burn scales with the share of
  banked energy from bare hits (text only, not in DPS). Splash merging, raids, Hypnotist, saves: no effect on the planner.
- **Native core:** new strings are `aura_blade`, `buff_lv` (debug), `hit_again` (meter), `mark_off` / process memory (grid, crash
  watch). Ghidra (DumpStringRefs, markers aura_blade / berserk_dmg / buff_lv): `0x18000a030` calls the GDScript `JobEngines.mult`
  when effects berserk_dmg, spear_stack or (new) aura_blade is > 0 or the job needs it, so the new multipliers run in the script
  ported here; `buff_lv` is read in the run-flags function `0x180008e60` with the other GameData metas. Same formula path.
- Citations moved with `tools/remap_lines.py 0.2.14 0.2.15` (difflib); one engine citation (vs_undead) was already off and fixed.
  The pipeline needs stat_refs → build_db twice for new effect keys (stat_refs reads the previous db.json).

## 13. Fidelity pass after 0.2.15 (2026-11-29)

The user found Provoke still tagged with STR and asked for a rule: after every patch nothing stale may remain, everything checked
against the code, and examples generalised. Found and fixed (each against src/0.2.15):
- `build_db.py` dropped dict constants of the job engines, so Paladin v2 weights (`V2_SCALE`) never applied; the test meant to
  catch it passed by accident (stats given as plain numbers were read as 0). Now dicts are kept, a plain stat number counts as
  bought, and a test fails when the engine reads an `EN.<file>.<NAME>` the data lacks.
- Skill scaling and tags came from the tooltip weights; the tooltip can be wrong (Ninja Aura). Both now come from the engine's
  own skill_weights per class / job (a probe sheet per job), and the "the game's tooltip shows…" notes are gone.
- "An autocast gets the same stats, pacts, food and cards as your cast" was false: a proc tag hits with own_proc_mult
  (main.gd:6836). Vitata Card's when-hit Heal did not smite with Quadrille in the engine; now each caster is its own row.
- Gigantic Lance's `two_hand` flag (no shield, ×1.5 positive mods, parry); Muramasa's Edge cap 15 and the Edge input for any
  job that parries; Holy Cross evolves with Demon Bane too; Provoke EX's vuln in the values table; Spiral / shield / stance parts
  in "Damage grows with"; every skill type labelled (the sweep fails on a new one); builder hints read their numbers from data.
- Relations now keep how much (the ratio per target over the builds): Overload ×1.9 on both card smites, Might ×1.89 on
  attack but ×1.59 when hit (when-hit procs take proc_dmg, not basic_dmg), Retaliation only on the when-hit one.
- Interactions groups rows by the damage they come from ("Damage from Heal": own smite, Mastering Card, Vitata Card) and every
  row, item, card and skill page shows all paths side by side with what each pact, dish, power and stat does, and by how much.
- `docs/job_engines.md` was hand-written and still described 0.2.14; it is generated now (tools/coverage.js). The gate checks
  doc versions and runs `tools/patch_audit.js` against the previous decompiled version.
- Combination paths must be possible in a run: a stat key from an item counts only if the class can wear that item in a slot the
  probed item does not use, or its soul is active (equipment.gd:466). Rudra Bow + Quadrille's smite (both weapons; an archer's
  Quadrille soul is off, an acolyte's Rudra soul too) is no longer shown.
- Every way to own a skill (the user): the Super Novice's class has no skill list in the data, it picks from the first-class
  pool (game_data.gd:1161 sn_pool over SN_CLASSES); the builder, the Library ("Used by") and the probes used none of it, so no
  Super Novice skill was ever measured. Now all three use sn_pool and the builder shows the SN_MULT_MAX rule (sn_trim). An item
  that changes a skill is also probed with that skill copied by Plagiarism when the class lacks it (Merchant + Quadrille or its
  soul + Heal from Angeling), and a combination through a skill's effect counts when the skill is owned or copyable
  (Endow Blaze from Lava Golem: its burns are reachable by any class).

## 14. Complete and code-true (2026-11-30)

- 6.1 Every function the 0.2.15 patch changed was read (175). Two number changes had been missed: `vs_undead` is now one of the
  target multipliers divided out of DoT and reaction bases (main.gd:6628), and Excalibur's burn (uniques.gd:2875, × bare_k, the
  share of banked energy without target multipliers) was text only although it burns the target too; it is in the row now.
- 6.2 26 of the 61 unique / legendary effects had no autocast entry and showed "not listed"; each was read through its reads in
  data/stat_refs.json (what triggers it: after_damage filters, hits taken, kills, timers, basic hits, the cannon). Excalibur's
  "no" was right for another reason than cited (the energy bank rejects "proc:" tags, uniques.gd:3787). A test now fails when an
  item effect has no entry or no source.
- 6.3 Interactions families come from the code: an item's lg_skill, else the skill or event its effect is read in (Bible of the
  Fallen Bishop → Heal; Orcish Axe, Moonlight Dagger, Crescent Scythe → basic attacks; Bone Helm, Book of the Dead → kills…).
- 6.4 Horde mode (manual crowd: monsters per group, group radius, inside / edge): each damage skill type's targeting was read
  (skills.gd branches and the main.gd helpers: delayed_aoe, line_shot, pierce_shot, hitscan bounces, spear_boomerang…) and turned
  into monster-hits per cast; the factor is hits with the crowd ÷ hits alone, so it multiplies the single-target DPS whatever a
  type counts on one target. Found on the way: a projectile's "pierce" is bounces to other monsters except for boomerang shots
  (skills.gd _shot), the cleave has a sweep radius (player.gd:3540), the weapon kind changes the basic reach (player.gd:3245, the
  engine lacked it), and basic-attack DoTs land on the target only (cleave hits are pool_basic).
- 6.4b Every remaining row got its crowd rule from the code that deals it, including the effects that were notes "other targets,
  not in DPS" (Sky Leap rebounds, Falken side lines, Spear Quicken EX's line) and the summons whose shots chain (PLANT_CHAIN).
- 6.5 Defence is measured: `defence()` ports the plain-hit path of `_take_damage` (player.gd:4518-4660) and the relations treat
  damage taken per hit, hits to go down and regen as rows, so a page now also says which pacts, food and gear lower the damage
  you take (and that Spear Mastery's concentration raises it, +3% per stack).
- 6.6 "What changes it in this build": the modifier set the relations use moved into the engine (one source), and the builder
  measures it on the open build and target for any damage-table row (hit and DPS ratios, pacts / food / powers / stats).
