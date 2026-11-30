# Midgard Survivors — Damage Formulas (v0.2.15)

Everything here is read from the game's own scripts: the 0.2.11 base `MidgardSurvivors.pck` plus the
0.2.15 auto-update patch (`%APPDATA%\Godot\app_userdata\Ragnarok Survivors\patches\patch_0.2.15.pck`),
decompiled into `midgard-db/src/0.2.15/`. References are `file:line` in that folder.
Constant values are in `data/db.json` (`K` = every numeric constant, `LINES` = where it is declared).

> **Native combat core.** Since 0.2.13 `World.damage_enemy()` first hands the hit to a C++ GDExtension
> (`CombatCore`, `midgard.dll`) and only runs the GDScript body when the native library is not loaded
> (`core/main.gd:6576`). The GDScript body is the reference implementation documented here; the DLL exposes the
> same names and reads every balance constant by name from GameData (Ghidra check, see docs/history.md §3.1);
> the developer tests native vs script damage. Ghidra comparison of constants, effect keys, literals and fields:
> all match (docs/history.md §4). A full semantic read of the 4182 decompiled lines was not done.

Notation: `mods.X` = summed stat modifiers, `fx.X` = summed effects (two separate buckets, see §4).
`K.X` = game constant. Percentages are fractions (`0.15` = +15 %).

---

## 1. One hit, end to end

```
skill hit  = SkillBase(level) × CastMods            (§3)   -> "base" passed to damage_enemy
           × TargetMods(base)                        (§6.1)
           × dmg_mult                                (§5.1)
           × kind_mult  (skill_mult_for(tag) | basic_mult | proc mult)   (§5.2)
           × el_mult                                 (§7)
           × spread  (uniform 0.9–1.1; fixed 1.1 with Weapon Perfection vs bosses)
           × crit    (crit_dmg if crit, ×1.25 more if ultra crit)        (§5.3)
           × HitMods                                  (§6.2)
```

`core/main.gd:6884`:
`amount = base * src.dmg_mult * kind_mult * el_mult * spread * (crit_dmg * crit_dmg_bonus if crit) * (ULTRA_CRIT_BONUS if ultra)`

Monsters have **no defence stat**: `Enemy.hurt()` subtracts the amount as is (`core/enemy.gd:928`).
The only damage-reducing things on the monster side are elements (§7), Kyrie shields (oath, absorbs the hit),
the `SHELL` trait and boss-specific `on_hit` hooks.

---

## 2. Stats

`Player.eff_stat(id)` (`core/player.gd:1512`):

```
eff_stat = (capped(base) + capped(run + aura_stats)) × (1 + stat_pct[id])
capped(v) = min(v, cap) + max(0, v − cap) × K.OVERSTAT_EFF        cap = K.MAX_STAT (10) + fx.wing_stat_cap
stat_pct[id] = mods["<id>_pct"] + mods.all_pct
```

- `base` = class start stats + rebirth stats + permanent class stats (`player.gd` `setup`).
- `run` = points picked while levelling (each level-up choice: +1..N depending on rarity, `CHOICE_RARITY`).
- Points above the cap count half (`OVERSTAT_EFF 0.5`). Wings refine raise the cap: +2 at +1, +2 more at +4,
  +5 more at +10 (`GameData.wing_fx`, `game_data.gd:8637`).
- `aura_stats` (buff) only adds to STR and INT.

What each stat feeds (all in `player.gd` `recompute`/`_counters`):

| Stat | Damage-relevant effect | Constant |
|---|---|---|
| STR | +15 % physical skill dmg; area; double cast pts; +7 % basic/proc dmg | `INT_SKILL_DMG 0.15`, `STR_DMG 0.07`, `INT_AREA 0.06`, `INT_DOUBLE 0.004` |
| INT | +15 % magic skill dmg; area; double cast pts | same as STR |
| DEX | cooldown haste +3.5 %/pt; buff/support power +5 %/pt; duration +4 %/pt | `DEX_HASTE`, `DEX_SUPPORT`, `DEX_DURATION` |
| AGI | physical skill haste +2 %/pt; aspd; move; flee | `AGI_SKILL_HASTE` |
| LUK | crit +3 %/pt, crit dmg +2.5 %/pt | `LUK_CRIT 0.03`, `LUK_CRIT_DMG 0.025` |
| VIT | HP; damage cut; HP-scaling skills via `hp_stat()` | `HP_STAT_POW 0.43`, `HP_STAT_DIV 2.6` |

---

## 3. Skill base damage

### 3.1 `skill_value(id, field, level)` — `autoload/game_data.gd:14095`

```
top   = 1 if skill.evolved else K.MAX_SKILL_LEVEL (5)
value = skill[field] + per_level[field] × (min(level, top) − 1)

if level > top:
   field in skill.over_add      -> value + over_add[field] × (level − top)
   field in skill.over_never    -> value (frozen)
   field in OVERLEVEL_FIELDS or skill.bonus (and not OVERLEVEL_NEVER)
                                -> value × over_mult(field, level − top)
   field in OVERLEVEL_SHRINK    -> value / (1 + 0.1 × steps(over))
```

Over-level growth (`over_mult`, `game_data.gd:14147`), `over = level − top`:

```
steps(over) = over                                   over ≤ 5
            = 5 + (over − 5) × 0.5                    over ≤ 145
            = 5 + 70 + (over − 145) × 0.25            beyond
damage field : 1 + step × 2.0  × steps(over)    step = skill.over_dmg_step | skill.over_step | 0.1
other fields : 1 + step × 0.95 × steps(over)    step = skill.over_step | 0.1
```

Example: a level-5-cap skill at level 400 → over 395 → steps = 5 + 70 + 62.5 = 137.5 →
damage ×(1 + 0.1·2·137.5) = **×28.5** over its level-5 value.

### 3.2 Cast modifiers `v("damage")` — `core/skills.gd:120-160`

Applied in this order to the damage field only:

| Condition | Multiplier |
|---|---|
| song skill | × `song_power(id)` |
| magic skill and `fx.amp > 0` (Mystical Amplification) | × (1 + amp) |
| raid boost meta | × st_raid_boost |
| skill copied by Rogue (not a proc) | × (1 + `ROGUE_COPY_DMG` 1.0) |
| Ninja thrown skill with mirrors | × (1 + mirrors × mirror_image_x.mult) |
| Ninja fire ninjutsu | × (1 + fx.burn_power) |
| ninjutsu with charms | × (1 + (CHARM_DMG + fx.charm_dmg) × charms) |
| skill has `tank_hp` | **+** scaling_hp × tank_hp + armor × tank_def |
| cast by a card/gear proc (`proc:` tag) | × proc_bake (proc power, §8) |
| combo-only skill | × crush_mult |

Then the skill type adds its own factor before calling `damage_enemy` (examples):
archer arrows × `arrow_mult` (`skills.gd:81`), merchant × `_zeny_mult` (`:879`), `aoe_self` with `speed_dmg`
× (1 + speed_dmg × max(0, move_speed − 4)) (`:1110`), Asura X × (1 + scaling_hp^0.68 × hp_k) (`ASURA_X_HP_POW`, `:2265`),
kunai explosion × (1 + fx.kunai_dmg) (`:382`), plants/summons × (1 + fx.homun_power) (`:680`).
`count` gets `+ extra_count` (`mods.count`) for skills that have a count (`skills.gd:159`).

---

## 4. Where modifiers come from (`Player.recompute`, `core/player.gd:1576`)

Two buckets: **mods** (stat modifiers such as `dmg`, `skill_dmg`, `crit`, `haste`, `area`, `int_pct`…) and
**effects** (mechanics such as `amp`, `weak_bonus`, `double_cast`, `chain_cast`, `lg_*`, `u_*`). A skill
`bonus` key goes to effects if it is in `Player.EFFECT_BONUS`, otherwise to mods.

Summed in this order:

1. NPC upgrades (`UPGRADES[id].mods × level`, `GameData.meta_mods`).
2. Fists weapon: `dmg += fists × level`.
3. Active buffs/powers: `val × (boost_dmg or boost) × dex_k` — own buffs are scaled by buff power (§5.4).
4. Soul bonds, Heat Barrel, **pacts** (`PACTS[id].mods`), altars, Morroc toys, tower run mods, `tower_power`.
5. **Equipment** `Equipment.mods()` (§4.1) and harmony.
6. `stat_pct` built here (so only the sources above feed `*_pct`… cards/pets/food below also add to mods,
   but `stat_pct` was already computed — see note).
7. Tower gear: `dmg += mods.tower_dmg × tens`, `max_hp_pct += mods.tower_hp × tens`,
   `tens = floor(min(tower_top, 200) / 10)` (`player.gd:1660`).
8. Set bonuses (`mods` + `effects`), merchant bank, job (`job2.dmg_bonus`, `hp_bonus`).
9. Album cards (`CARDS[c].mods`), titles, pet (`PETS[id].mods` + `.effects`), homunculus aura,
   **food** (`RECIPES[id].mods` + `.effects`), card effects (album + sockets), wing MVP card effects
   × `fx.wing_card`, `UPGRADE_EFFECTS`, Morroc toys fx, altar proc chance.
10. Every owned skill's `bonus` keys at its level (`skill_value`), × `buff_mult_for` if the skill is a buff.
11. Forge (Whitesmith), pact effects, Devotion (`per_free × free slots`), Obsession.

> Note on step 6: `stat_pct` is filled before album cards, pets, food and skill bonuses are added, so a
> `*_pct`/`all_pct` modifier coming from those sources does **not** change stats in that recompute
> (`player.gd:1656-1658`). Potentials and gear are before it and do count.

### 4.1 One equipped item — `Equipment.item_mods` (`core/equipment.gd:583`)

```
tier      = ITEM_TIERS[slots].mult          slots 0..3 -> ×1.0 / ×1.3 / ×1.6 / ×2.0
grow      = 1 + 0.15 × refine               (only if the item has a "refine" table)
mod[k]    = def.mods[k] × tier × grow        (crit_dmg grows at 1/3 speed: REFINE_SLOW_GROWTH)
          + def.refine[k] × refine
weapon over-refine: dmg += 0.05 × (refine − safe_refine)          (REFINE_OVER_DMG)
+ potential lines (mods)                                            (§4.2)
two-handed weapon: every positive mod × 1.5                         (TWO_HANDED_BONUS)
grade: weapon -> grade_mult += WEAPON_GRADES[g].dmg (D .03 … S .20); other slots -> GEAR_GRADES keys
+ socketed card mods (× (1 + wing_card) on wings)
```

Negative mods are not multiplied by tier/refine. Effects (`def.effects`, souls → the source item's effects,
wings refine fx, purple trait fx, potential fx) are summed separately in `Equipment.effects()`
(`equipment.gd:1144`); `splash` takes the max instead of the sum.

Sockets (`equipment.gd:506`): `slots + extra_slots (+1 on wings at refine ≥ 5)`; low face and souls have 0.
Extra sockets cap: `SOCKET_MAX_LEGENDARY 2` / `SOCKET_MAX_EXTRA`.
*In-game the user sees wings capped at 2 sockets; the +1 at refine 5 in code was not observed.*

### 4.2 Potentials — `core/potential.gd`

3 lines per item, each `POTENTIAL_LINES[k].vals[tier−1]` (tiers Rare / Epic / Legendary, a "perfect"
Legendary line uses the 4th value). Line `mod` adds to mods, `fx` to effects. Two-handed weapons ×1.5 on fx.

### 4.3 Harmony (`equipment.gd:300-349`)

With ≥5 graded pieces among armor/shield/garment/shoes/head/acc1/acc2, level = lowest grade, and every graded
piece adds its `GEAR_GRADES` value × `HARMONY_SHARE[level]` again.

### 4.4 Sets (`equipment.gd:1173`)

Two-part sets (`more`): ≥2 pieces → `SETS[id].mods/effects`; ≥4 → also `full_mods/full_effects` (`id@4`).
Other sets need all `items` worn and all `cards` socketed/in the album.

---

## 5. Character multipliers

### 5.1 `dmg_mult` — `player.gd:2005`

```
dmg_mult = (1 + mods.dmg + 0.02 × coins)
         × max(0.1, 1 + mods.risk_dmg)          (altars + tower floor mods)
         × (1 + mods.grade_mult)                (weapon grade)
         × job2.dmg_more                        (transcendent jobs, e.g. High Wizard 1.3)
         × (1 + fx.dragon)                      (Dragonology)
         × 1.08 ^ hel_marks
         × (1 + mpt_power)                      (Over Thrust X)
```

### 5.2 Skill multiplier `skill_mult_for(tag)` — `player.gd:2257`

```
skill_base = 1 + area_over × (1.0 if amp else 0.5) + duration_over × 0.5
skill_amp  = skill_dmg_amp(mods.skill_dmg) × (1 + 1.0 × dragon_haste_over if fx.dragon) × focus_amp
skill_dmg_amp(sd) = 1 + min(sd, 1) + max(0, sd − 1) × 0.5          (sd ≤ 0: max(0.1, 1 + sd))
kind_mult  = (skill_base + Σ weight[s] × 0.15 × eff_stat(s)) × skill_amp × (1 + card_skill_bonus)
```

- `weight` = `SKILL_SCALE[id]` (e.g. Grand Cross `{str .5, hp 1}`), else `{int: 1}` for magic skills and
  `{str: 1}` for physical ones. Plagiarised skills and `HIGHER_STAT_SKILLS` use whichever of STR/INT is higher.
  An `hp` weight adds `0.15 × hp_stat() × skill_amp`, `hp_stat = max(1, max_hp + shield)^0.43 / 2.6`.
- `area_over` = area above the cap (2.5, or 2.0 with amp); `duration_over` = duration above 1.5.
- `dragon_haste_over = haste − soft_haste(haste)` (haste lost to the soft cap becomes damage).
- `card_skill_bonus` = Σ proc chance of cards that auto-cast this same skill × `CARD_OWN_SKILL_DMG` (6).

Basic attack: `basic_mult = 1 + 0.07 × basic_stat + mods.basic_dmg + sphere_power × spheres (+ solitude)`.
Procs: `proc_mult = 1 + 0.07 × STR + mods.proc_dmg` (on-hit procs use max(STR, VIT)).

### 5.3 Critical — `player.gd:2020`

```
crit     = 0.03 + 0.03 × LUK + mods.crit (+ fury, coins, solitude)        capped at 1.0
crit_dmg = 1.5 + mods.crit_dmg + 0.025 × LUK (+ fury)  + (crit − 1 if crit > 1) × 1.0
ultra crit when crit_dmg ≥ 2.5 -> crits deal another ×1.25
```

Sleeping targets are always crit and take `(crit_dmg + SLEEP_CRIT_DMG) / crit_dmg` more.
Lethal crit / Assassinate (Assassin line) trigger above `hc_lethal_at` crit dmg.
Expected crit factor: `1 + crit × (crit_dmg × (1.25 if ultra) − 1)`.

### 5.4 Buff power — `player.gd:1607, 2765`

```
boost      = 1 + gear fx.buff_power + Σ card buff_power
boost_dmg  = 1 + (boost − 1) × 0.25                    (BUFF_POWER_DMG_SHARE, for keys in BUFF_POWER_DMG_KEYS)
buff_mult_for(key) = (1 + (fx.buff_power + grace) × share) × (1 + 0.05 × DEX × (0.5 if damage key else 1))
```

### 5.5 Cooldown, double cast, area

- `cd_for(id) = 1 / (1 + soft_haste(h) × (1 − spell_focus)) / (1 + grade_haste)`,
  `h = 0.035 × DEX + mods.haste + 0.02 × AGI × (1 − int weight)`, `soft_haste(h) = h / (1 + h/4)`.
- Double cast chance (`player.gd:2232`): `min(0.25, 0.004 × pts) + fx.double_cast + sage`,
  Sage/Professor `sage = fx.sage_double × (2 Professor)` and no 0.25 cap; Plagiarised Double Casting ×0.5.
  Extra casts = floor(chance) + 1 more with the fractional part, max 3 (4 Professor), each 0.2 s apart.
- Area: `area_mult = 1 + min(cap, 0.06 × max(STR, INT) + mods.area)`.

---

## 6. Hit resolution — `World.damage_enemy` (`core/main.gd:6569`)

### 6.1 Multipliers on `base` (in order)

| Line | Condition | Factor |
|---|---|---|
| 6355 | boss and skill | × skill.boss_dmg |
| | undead/shadow target | × (1 + fx.vs_undead) |
| | boss or elite | × (1 + fx.vs_boss) (Doom curse: × (1 + DOOM_BOSS_DMG)) |
| | MVP | × (1 + mods.vs_mvp) |
| | Martyr, Throw Shuriken X hunt, kick streak | job specific |
| | boss stunned (Endurance broken) | × (1 + BROKEN_DMG 0.3 + fx.wing_broken); punish skills × (1 + PUNISH_DMG 1.5) |
| | uniques | × Uniques.damage_mult × tiger_mult |
| | pacts | × vengeance_mult; Agony × (1 + per_ill × ailments) |
| | poisoned target | × poison_corrode(stacks) |
| | | × Legends.damage_mult × JobEngines.mult |
| | trapped / stripped / prey / hunter mark | × (1 + vuln) |
| | Acid (Meltdown), Fear, Signum Crucis, Night | × (1 + frail) |
| | target has a status and fx.status_vuln | × (1 + status_vuln) (else dream_vuln on drowsy) |
| 6520 | **weak_bonus**: attack element strong vs target (×>1.01) or boss combo | × (1 + fx.weak_bonus) |
| | holy vs Judgment stacks | × (1 + JUDGMENT_PER × stacks) |

### 6.2 After the main product (`main.gd:6884-6955`)

Lethal/Assassinate bonus, `× (1 + THOR_STACK × thor_stacks)`, Hell fog `× (1 − HELL_FOG_WEAKEN)`,
Kafra Emperium, gallop, **early danger bonus** `× (1 + EARLY_DANGER_DMG[danger])` outside the tower
(danger 1: +40 %, 2: +30 %, 3: +20 %), tower `hero_mult`, Ymir/raid/Morroc multipliers, MVP pride,
taunt/mark vulnerability, Encore, **Lex Aeterna** (× lex_mult, consumed), **Coma** (`u_coma`: non-boss magic
skill hit with chance fx.u_coma → × U_COMA_HIT_MULT; coma'd boss × U_COMA_BOSS_MULT), and `× layers`
(stacked identical hits).

### 6.3 Secondary hits

- **Elemental combo** (Wizard line or pact `elements`, `main.gd:6804`, `_wiz_combo`): a magic skill hit of
  fire/water/wind/earth marks the target; a different element detonates it for
  `react × COMBO_MULT (2.1) × (1 + fx.combo_dmg) × possess_mult`, where
  `react = base / again` (since 0.2.13 the multipliers collected in `again` — vs_boss, agony, corrode, traps,
  acid, signum… — are divided out so they are not applied twice; **weak_bonus is not in `again`**, so it is
  still carried into the reaction). The reaction then runs through `damage_enemy` again with tag `wiz_combo`
  (uses INT skill mult). Max `COMBO_CAP` reactions per 0.1 s.
- **Soul detonate** (ghost + combo): `base × SOUL_COMBO_MULT (0.93) × (1 + combo_dmg)` (`skills.gd:2133`).
- **lg_quake** (Encyclopedia / its soul): Earth Spike and Heaven's Drive echo (`_encyclo_echo`).
- **skill_burst**, DoTs (`dots.on_hit` with `base / again`), mirror images, Ki chain.

---

## 7. Elements — `GameData.element_mult` (`game_data.gd:13753`)

`ELEMENT_TABLE[attack][defence]`, floored at 0.1. Frozen/petrified targets take at least `STATUS_SHATTER`.
Spider Web: fire-like elements in `WEB_ELEMENTS` × `WEB_FIRE` (2.0). An element multiplier of 0 is a Miss.

| atk \ def | neu | wat | ear | fir | win | poi | hol | sha | gho | und |
|---|---|---|---|---|---|---|---|---|---|---|
| neutral | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | .25 | 1 |
| water | 1 | .25 | 1 | 1.5 | .5 | 1 | .75 | 1 | 1 | 1 |
| earth | 1 | 1 | .25 | .5 | 1.5 | 1 | .75 | 1 | 1 | 1 |
| fire | 1 | .5 | 1.5 | .25 | 1 | 1 | .75 | 1 | 1 | 1.25 |
| wind | 1 | 1.75 | .5 | 1 | .25 | 1 | .75 | 1 | 1 | 1 |

(full table incl. poison/holy/shadow/ghost/undead in `db.json → ELEMENT_TABLE`.)

---

## 8. Basic attack — `Player._basic_attack` (`core/player.gd:3369`)

```
basic_atk  = (class.basic.atk + (1 + 6 × STAT) × 0.72) × (1 + fx.aura_blade) × steamed_tongue × weapon_feel.dmg
             STAT = STR (max(STR, INT) with Mace Mastery)                                   player.gd:3163
swing_hits = max(1, 0.08 / raw_delay) (soft above 20)          attack_delay = max(0.08, raw_delay)
hits/swing = min(swing_hits, MAX_SWING_HITS 2); power = swing_hits / 2 when above 2 (rest becomes power)
per swing  = basic_atk × (hits × power + extra_count × 0.5 × power + double_hits)
```

Each hit is a `damage_enemy(source "basic")`: `kind_mult = basic_mult` (§5.2), element = weapon element
(or endow / Holy Weapon). Ranged classes shoot projectiles (`× arrow_bonus`: +arrow_dmg, +25 % when the arrow
matches the weapon element). Melee **cleave** (`_cleave`, `:3465`): one extra target per point of AGI brought
(AGI base above class start + run AGI, `AGI_CLEAVE_EVERY 1`) + `cleave_extra`, each at
`basic_atk × (0.6 + cleave_dmg) × power`. Off-hand weapon swings at `offhand_mult`.
`double` (`:3449`): floor(double) extra hits + 1 more with the remainder, max 9, at basic_atk without power.

## 9. Procs — `on_basic_hit` (`:3775`) → `_proc_cast` (`:3975`)

1. Every basic hit rolls each proc: `odds = chance × (1 + fx.proc_chance) × hit_power` (×2 with Lyre during Bis);
   `n = floor(odds) (+1 with the remainder)`, max 12.
2. **A card whose skill you own does not fire** (`if card and owns_skill: continue`). Instead it adds
   `chance × CARD_OWN_SKILL_DMG (6)` to that skill's damage multiplier (`card_skill_bonus`, §5.2).
   Gear and soul procs always fire.
3. A skill can be proc-cast once per `PROC_GAP_MS` 100 ms (600 ms for ground zones). Triggers inside the gap are
   banked; the next cast is multiplied by `held = (1 + banked)^0.75` (`proc_bake`, or `proc_stack` for melee arcs).
   So above 10 triggers/s per skill the extra triggers become power, not casts.
4. The cast uses `max(proc level 1, your level of the skill)` and its damage goes through `damage_enemy` with
   ```
   proc_kind_mult = (basic_mult + proc_dmg + [0.07 × max(0, INT − basic STR) if the skill scales with INT])
                    × proc_level_mult(player level) × PROC_DMG 1.25 × PROC_SKILL_DMG[skill] × (1 + proc_power)
   proc_level_mult(L) = 1 + 0.025 × (min(L, 100) − 1) + 0.0075 × max(0, L − 100)
   ```
   If you own the skill, the better of that and `skill_mult × (1 + proc_power)` is used (`own_proc_mult`).
   On-hit procs (`proc_hit`, when you are hit) use `max(STR, VIT)` and `× (1 + √HP × PROC_HIT_HP_ROOT)`.

## 10. Damage over time — `core/dots.gd`, `main.gd apply_poison`

The value handed to a DoT is the hit base after the target multipliers, divided by the "again" ones
(`base / again`, `main.gd:7002`). DoT ticks then go through `damage_enemy` again (source `poison`, so they do not
roll crits except bleed bursts) with the tag of the skill that applied them.

- **Burn** (`burn_on`, `dots.gd:111`): chance = max(skill `burn_chance`, fx.skill_burn) for skills,
  fx.burn_hit for basics. Adds `base × 1.0 × (1 + 0.6 × INT weight) × (1 + burn_power) × t/4` to a pool,
  `t = 4 s × (1 + burn_time) × burn_long`. The pool drains every 0.5 s; each tick ×(1 + 0.03 × heat)
  (heat grows with re-ignitions) × crowd (1 + 0.04 × burning foes, max +200 %) × burn_crit on non-bosses
  (1 + (crit_dmg − 1) × crit). Fire element. **Finding:** `weak_bonus` is in the base (not in `again`) and is
  applied again on every fire tick, so burns count it twice against fire-weak targets.
- **Bleed** (`bleed_on`, `:193`): stores `base × 0.45 × stacks × (1 + bleed_power)`; bursts at 5 stacks
  (− bleed_at) or after 4 s for `stored × 2 × (1 + bleed_dmg)`, neutral, **can crit**, splashes 50 % within 2.4.
- **Poison** (`apply_poison`, `_poison_hit`): dose dps = `basic_atk × poison_hit × swing_hits^0.35` (EDP etc.);
  stacks up to `40 × (1 + poison_cap)` (+poison_stack per dose); every 0.5 s:
  `dps × 4 × 0.5 × min(12 × (1 + 0.5 × poison_cap), (1.066 + poison_growth)^(stacks − 1)) × (1 + poison_dmg)`,
  poison element, basic multiplier. Poisoned targets take `× (1 + 0.01 × stacks × (1 + poison_amp))` from every
  hit (corrosion, §6.1).

## 11. Elemental reactions — `_wiz_combo` / `_wiz_react` (`main.gd`)

Active for Wizard/High Wizard or with pact Elements, on magic skill hits of fire/water/wind/earth. The first hit
marks the target for 4 s; a hit of another element detonates: `dmg = base / again × COMBO_MULT 2.1 ×
(1 + combo_dmg)`, then per reaction:

| Pair | Reaction | Factor | Shape |
|---|---|---|---|
| fire + water | Vapor | ×1.0 | area 2.4 × √area |
| water + wind | Conduct | ×0.8 | chains to 4 targets, 0.5 s stun |
| fire + wind | Blaze | ×0.6 | spread 2.6, re-marks fire |
| earth + fire | Lava | ×1.1 | area |
| earth + water | Mud | ×0.8 | area, slow |
| earth + wind | Sand | ×0.8 | area, blind |

Each reaction hit runs `damage_enemy` again as **neutral** with tag `wiz_combo` → INT skill multiplier, dmg_mult,
crits, vs-boss etc. Max `COMBO_CAP` 10 reactions per 0.1 s. Ghost skills with combo: Soul detonate
`base × 0.93 × (1 + combo_dmg)`.

---

## 12. Not modelled yet / pending verification

- Summons, homunculus attacks, songs, per-job engines (see `docs/job_engines.md`), unique (`u_*`) and
  legendary (`lg_*`) conditional effects (library: stat dictionary, item texts and code reads).
- Native `CombatCore`: inputs, constants and literals verified against the script (docs/history.md §4).
