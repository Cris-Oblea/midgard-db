"""Stat dictionary: every modifier/effect key -> English name, what it does, cap, where the game reads it.

Imported by build_db.py. Curated entries are verified against src/0.2.15 (file:line given);
everything else gets the official in-game name when one exists, the item/skill that grants it, and its code reads.
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent

# key: (category, description, cap / diminishing returns, reference)
CURATED = {
    "dmg": ("Offense", "Added to the global damage pool: dmg_mult = 1 + Σdmg (+ coins), then other multipliers.", "None. Additive with every other +dmg source, so each point is worth less the more you have.", "player.gd:2005"),
    "skill_dmg": ("Offense", "Skill damage amplifier: skill_amp = 1 + min(sd, 1) + max(0, sd − 1) × 0.5.", "Soft cap: full value up to +100%, half value above.", "game_data.gd:5602"),
    "basic_dmg": ("Offense", "Basic attack multiplier: basic_mult = 1 + 0.07 × STR + basic_dmg.", "None (additive).", "player.gd:2028"),
    "proc_dmg": ("Offense", "Card/gear proc multiplier: proc_mult = 1 + 0.07 × STR + proc_dmg.", "None (additive).", "player.gd:1964"),
    "proc_power": ("Procs", "Multiplies the damage multiplier of procs (own skills cast by cards/gear).", "None.", "player.gd:4178,4129"),
    "proc_chance": ("Procs", "Multiplies every proc chance: chance × (1 + proc_chance).", "A single proc can't exceed 100% per check.", "player.gd:3846"),
    "crit": ("Offense", "Crit chance = 3% + 3% × LUK + crit.", "Hard cap 100%; every 1% above becomes +1% crit damage (CRIT_OVERFLOW_DMG).", "player.gd:2020"),
    "crit_dmg": ("Offense", "Crit damage = ×1.5 + crit_dmg + 2.5% × LUK.", "No cap. At ×2.5 every crit is ULTRA (×1.25 more); lethal crits from ×5 (Assassin line).", "player.gd:2021"),
    "haste": ("Speed", "Cooldown haste. h = 3.5% × DEX + haste (+2% × AGI for physical skills); cd × 1/(1 + soft(h)).", "Soft cap: soft(h) = h / (1 + h/4). Dragonology turns the lost part into skill damage.", "player.gd:1819,2324"),
    "grade_haste": ("Speed", "Extra cooldown divisor from head grade: cd / (1 + grade_haste).", "None.", "player.gd:1827"),
    "aspd": ("Speed", "Basic attack speed bonus; reduces the attack delay through keep(cut).", "Diminishing above +80%; attack delay floor 0.08 s, beyond that extra speed becomes multiple hits per swing (soft above ×20).", "player.gd:3099-3141"),
    "area": ("Offense", "Skill area: area_mult = 1 + min(cap, 6% × max(STR, INT) + area).", "Cap +250% (+200% with Mystical Amplification). Overflow becomes skill base damage ×0.5 (×1.0 with amp).", "player.gd:1861-1864"),
    "duration": ("Utility", "Skill/zone duration: 1 + 4% × DEX + duration.", "Cap +150%; overflow ×0.5 becomes skill base damage.", "player.gd:1875-1876"),
    "count": ("Offense", "+N to the count of every skill that has a count (projectiles, hits…).", "None found.", "skills.gd:159"),
    "max_hp": ("Defense", "Flat HP added before % bonuses.", "None.", "player.gd:1838"),
    "max_hp_pct": ("Defense", "Max HP = (base + 50 × VIT + max_hp) × (1 + max_hp_pct + 3% × VIT).", "None. Also feeds HP-scaling skills via HP^0.43.", "player.gd:1838-1839"),
    "grade_hp": ("Defense", "Armor grade: max HP × (1 + grade_hp).", "None.", "player.gd:1841"),
    "armor": ("Defense", "Defense. Damage taken × (1 − Def / (Def + 30)).", "Diminishing returns (DEF_K 30). Also scales tank skills (tank_def).", "player.gd:2468"),
    "dodge": ("Defense", "Flee = class dodge + dodge + 1.5% × AGI.", "Hard cap 65%. Bosses ignore half, MVPs ignore part, mechanics can't be dodged.", "player.gd:1884"),
    "block": ("Defense", "Shield block chance = block + 1.5% × shield refine (needs a shield).", "Hard cap 60% (BLOCK_MAX).", "player.gd:2475"),
    "grade_mech": ("Defense", "Shield grade: less damage from boss mechanics.", "Capped at 50%.", "player.gd:1831"),
    "grade_hit": ("Defense", "Garment grade: less damage taken.", "Capped at 50%.", "player.gd:1832"),
    "regen": ("Sustain", "HP regen = 0.15 + 0.25 × VIT + class regen + regen × max(1, max HP × 0.03%).", "None.", "player.gd:1847"),
    "heal_power": ("Sustain", "Heal skills and pet heals × (1 + heal_power). Also scales Quadrille's holy smite and Bible of the Fallen Bishop.", "No cap on the heal; overheal above missing HP is lost. Bible converts at most 20% max HP per heal (U_BISHOP_HEAL_CAP).", "skills.gd:655,659; uniques.gd:692"),
    "lifesteal": ("Sustain", "Basic attack hits heal amount × lifesteal.", "Healing capped by max HP.", "main.gd:7168"),
    "kill_heal": ("Sustain", "Each kill heals max HP × kill_heal.", "Healing capped by max HP.", "main.gd:13786"),
    "move": ("Utility", "Move speed = class speed × (1 + 3% × AGI + move).", "Cap 12 (15 mounted).", "player.gd:1833"),
    "magnet": ("Utility", "Pickup radius × (1 + magnet).", "None.", "player.gd:1893"),
    "loot": ("Utility", "Zeny gain × (1 + loot).", "None.", "player.gd:1942"),
    "xp": ("Utility", "EXP × (1 + xp).", "None.", "player.gd:1889"),
    "card": ("Utility", "Card drop chance × (1 + card + 2% × LUK).", "None.", "player.gd:1943"),
    "drop_find": ("Utility", "Item drop chance bonus.", "None found.", ""),
    "double": ("Offense", "Basic attack extra hits: floor(double) + 1 more with the remainder.", "Max 9 extra hits (DOUBLE_MAX_HITS).", "player.gd:3520"),
    "double_cast": ("Offense", "Extra cast chance: min(25%, 0.4% × STR/INT) + double_cast (+ Sage/Professor).", "Extra casts max 3 (4 Professor); chance above that is wasted. The INT/STR part caps at 25% except Sage/Professor.", "player.gd:2232,2361"),
    "chain_cast": ("Speed", "Each skill cast cuts the other cooldowns by chain_cast seconds.", "Reduced by spell_focus.", "player.gd:2209,2408"),
    "spell_focus": ("Offense", "Converts cooldown haste into damage (focus_dmg × focus × soft haste).", "Clamped to 100%.", "player.gd:1825,1803"),
    "focus_dmg": ("Offense", "Damage per point of haste kept by Spell Focus.", "None.", "player.gd:1828"),
    "buff_power": ("Support", "Own buffs × (1 + buff_power) (× DEX support).", "Only 25% of it applies to damage keys (BUFF_POWER_DMG_SHARE).", "player.gd:1607,2765"),
    "amp": ("Offense", "Mystical Amplification: magic skill base damage × (1 + amp).", "Area cap drops to +200% while active, but area overflow converts at ×1.0.", "skills.gd:134"),
    "dragon": ("Offense", "Dragonology: dmg_mult × (1 + dragon) and haste lost to the soft cap becomes skill damage.", "None.", "player.gd:1958,1979"),
    "weak_bonus": ("Offense", "× (1 + weak_bonus) when your element is strong against the target (or a status combo).", "None. Not divided out of elemental reactions (carried into combos).", "main.gd:6775"),
    "vs_boss": ("Offense", "× (1 + vs_boss) against bosses, MVPs and elites.", "None.", "main.gd:6631"),
    "vs_mvp": ("Offense", "× (1 + vs_mvp) against MVPs.", "None.", "main.gd:6640"),
    "vs_undead": ("Offense", "× (1 + vs_undead) against undead/shadow monsters.", "None.", "main.gd:6627"),
    "status_vuln": ("Offense", "× (1 + status_vuln) against monsters with any status.", "None.", "main.gd:6757"),
    "status_chance": ("Status", "Added to every skill status chance.", "Total chance per hit can't exceed 100%.", "main.gd:9694"),
    "status_time": ("Status", "Status duration × (1 + status_time).", "None found.", "main.gd:9616"),
    "combo_dmg": ("Offense", "Elemental reactions × (1 + combo_dmg). Reaction = hit × COMBO_MULT 2.1 × (1 + combo_dmg).", "Max 10 reactions per 0.1 s (COMBO_CAP).", "main.gd _wiz_combo"),
    "splash": ("Offense", "Basic attack splash radius. Several sources: the biggest one counts (not summed).", "Max of sources.", "equipment.gd:1156"),
    "all_pct": ("Stats", "+% to all six stats (multiplies effective stats).", "Only counts from gear, potentials, pacts, upgrades (added before stat_pct is computed).", "player.gd:1658"),
    "tower_dmg": ("Offense", "dmg += tower_dmg × floor(min(best tower floor, 200) / 10).", "Floor 200 max (20 steps).", "player.gd:1660-1661"),
    "tower_hp": ("Defense", "max_hp_pct += tower_hp × floor(min(best tower floor, 200) / 10).", "Floor 200 max.", "player.gd:1662"),
    "grade_mult": ("Offense", "Weapon grade: dmg_mult × (1 + grade_mult) (D .03 … S .20).", "None.", "player.gd:2008"),
    "risk_dmg": ("Offense", "Altar/tower risk damage: dmg_mult × max(0.1, 1 + risk_dmg).", "Floored at ×0.1.", "player.gd:2007"),
    "wing_stat_cap": ("Stats", "Raises the full-value stat cap (10) for every stat.", "+2 (refine 1), +2 (4), +5 (10).", "player.gd:1590"),
    "wing_card": ("Offense", "MVP cards on the wings: positive mods × (1 + wing_card) and effects + wing_card more.", "15% at refine 3, 30% at 8.", "equipment.gd:609; player.gd:1722"),
    "wing_broken": ("Offense", "Damage to stunned (Endurance broken) bosses + wing_broken.", "None.", "main.gd:6663"),
}
CURATED.update({  # altar keys (the monster side of a run buff)
    "enemy_hp": ("Run", "Monster max HP × (1 + enemy_hp) for monsters spawned after the altar.", "None.", "main.gd:6425"),
    "enemy_dmg": ("Run", "Monster damage × (1 + enemy_dmg).", "None.", "main.gd:6427"),
    "enemy_speed": ("Run", "Monster speed × (1 + enemy_speed).", "None.", "main.gd:6428"),
    "spawn": ("Run", "Spawn rate × (1 + spawn).", "None.", "main.gd:5832"),
    "elite": ("Run", "Special (ferocious, swift, cursed, giant) monsters come (1 + elite) times as often.", "None.", "main.gd:5901"),
    "mvp_hp": ("Run", "MVP raid HP × (1 + mvp_hp).", "At most 1 + ALTAR_MVP_HP_MAX.", "mvp_raid.gd:503"),
    "mvp_early": ("Run", "The next MVP comes mvp_early seconds earlier.", "Once per altar.", "altars.gd:443, main.gd:5963"),
    "guardians": ("Run", "Calls guardian monsters around the altar.", "On take.", "altars.gd:421"),
    "legend": ("Loot", "Adds to the legendary drop chance of gear rolls (equipment.legend_bonus).", "None.", "altars.gd:451"),
    "heal": ("Sustain", "Taking the altar heals you to full HP.", "On take.", "altars.gd:463"),
})
for s, full in [("str", "STR"), ("agi", "AGI"), ("vit", "VIT"), ("int", "INT"), ("dex", "DEX"), ("luk", "LUK")]:
    CURATED[s + "_pct"] = ("Stats", f"+% to {full} (multiplies effective {full}).", "Only counts from gear, potentials, pacts, upgrades (see all_pct).", "player.gd:1658")


UPPER: dict[str, str] = {"aspd": "ASPD", "hp": "HP", "mvp": "MVP", "def": "DEF", "exp": "EXP", "cd": "cooldown", "dmg": "damage",
         "str": "STR", "agi": "AGI", "vit": "VIT", "int": "INT", "dex": "DEX", "luk": "LUK", "pct": "%", "proj": "projectile",
         "th": "two-hand", "conc": "concentration", "plag": "Plagiarism", "atk": "attack"}


GRANTED = {}


def plain_name(key: str, db, granted) -> str:
    """A readable name for a key the game's UI never names: a legendary / unique key by the item that grants it,
    any other by its words (agi_pct -> AGI %, berserk_aspd -> Berserk ASPD)."""
    if key.startswith(("lg_", "u_")) and granted:
        names = sorted({db[t][i]["name"] for t, i in granted if t == "ITEMS" and "soul_of" not in db[t][i]})
        if names:  # an item with two keys names the part too: Hurricane Fury effect (echo)
            twins = [k for k, g in GRANTED.items() if k != key and k.startswith(("lg_", "u_")) and g == granted]
            tail = " (" + key.split("_", 1)[1].split("_", 1)[-1].replace("_", " ") + ")" if twins else ""
            return " / ".join(names) + " effect" + tail
    words = [UPPER.get(w, w) for w in key.split("_")]
    return " ".join(words)[:1].upper() + " ".join(words)[1:]


def build(db, en):
    tr = lambda s: en.get(s, s)  # noqa: E731
    refs = json.loads((ROOT / "data/stat_refs.json").read_text(encoding="utf-8"))
    summary = (ROOT / "src/0.2.15/scripts/ui/bonus_summary.gd").read_text(encoding="utf-8")
    official = {k: tr(n) for k, n in re.findall(r'\["(\w+)", "([^"]+)", (?:true|false)\]', summary)}
    granted = {}
    for t in ("ITEMS", "CARDS", "SETS", "PACTS", "RECIPES", "PETS", "SKILLS", "ALTARS", "TOWER_BLESSINGS", "TITLES", "MORROC_TOYS", "HOMUNCULI"):
        for rid, row in db.get(t, {}).items():
            keys = set()
            for f in ("mods", "effects", "refine", "full_mods", "full_effects", "fx", "aura"):
                v = row.get(f)
                keys |= set(v.keys()) if isinstance(v, dict) else set()
            keys |= set(row.get("bonus") or [])
            for k in keys:
                granted.setdefault(k, []).append([t, rid])
    GRANTED.clear()
    GRANTED.update(granted)
    out = {}
    for key, r in refs.items():
        cat, desc, cap, ref = CURATED.get(key, (None, None, None, None))
        if not cat:
            cat = "Unique" if key.startswith("u_") else "Legendary" if key.startswith("lg_") else "Other"
            g = [x for x in granted.get(key, []) if db[x[0]][x[1]].get("desc")]
            if g:  # describe it by what grants it (item/card/pact/... text in English)
                desc = "From " + db[g[0][0]][g[0][1]]["name"] + ": " + db[g[0][0]][g[0][1]]["desc"]
            # automatic check: does any line that reads the key clamp it?
            code_reads = [x for x in r["reads"] if not x.startswith(("ui/", "autoload/game_data.gd"))]
            clamps = [x.split(": ", 1)[0] for x in code_reads if re.search(r"(?<![A-Za-z_])(minf|mini|clampf|clampi|min)\(", x) and key in x]
            cap = ("Possible cap — a min/clamp is on the line that reads it (check): " + ", ".join(clamps[:4])) if clamps else (
                "No clamp found where the game reads it (scales linearly)." if code_reads else "Only shown in UI / data.")
        prefix = key.upper() + "_" if key.startswith(("u_", "lg_")) else None
        constants = {k: v for k, v in db["K"].items() if prefix and (k.startswith(prefix) or k == key.upper())} if prefix else {}
        out[key] = {"constants": constants, "name": official.get(key) or plain_name(key, db, granted.get(key, [])), "category": cat, "desc": desc or "",
                    "cap": cap, "ref": ref or "", "sources": r["sources"], "granted_by": granted.get(key, [])[:60],
                    "reads": [x.split(": ", 1)[0] for x in r["reads"][:25]], "n_reads": r["n_reads"]}  # file:line only: no game code
    return out
