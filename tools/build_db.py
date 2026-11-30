"""Build the English game database used by the builder and the docs.

Run from midgard-db/ after tools/extract.py:   python -I tools/build_db.py
Inputs : data/consts/*.json, data/en.json
Outputs: data/db.json (pretty) and builder/db.js (same data as `window.DB = ...`, so the page works from file://)
"""
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))

ROOT = pathlib.Path(__file__).resolve().parent.parent
VERSION = "0.2.15"
TEXT_KEYS = {"name", "desc", "text", "full_desc", "build", "full", "tab_name", "good", "bad", "foes", "portal", "god", "ranks", "say"}

consts = json.loads((ROOT / "data/consts/GameData.json").read_text(encoding="utf-8"))["consts"]
player = json.loads((ROOT / "data/consts/Player.json").read_text(encoding="utf-8"))["consts"]
EN = json.loads((ROOT / "data/en.json").read_text(encoding="utf-8"))
missing = set()


def tr(s):
    if s in EN:
        return EN[s]
    if re.search(r"[áéíóúñ¡¿]", s, re.I):
        missing.add(s)
    return s


def english(v, key=None):
    if isinstance(v, dict):
        return {k: english(x, k) for k, x in v.items()}
    if isinstance(v, list):
        return [english(x, key) for x in v]
    # any game string with an English entry (pet eggs, wing levels...), but never snake_case ids
    if isinstance(v, str) and (key in TEXT_KEYS or (v in EN and not re.fullmatch(r"[a-z0-9_]+", v))):
        return tr(v)
    return v


def const_value(name):
    return consts[name]["value"]


TABLES = ["CLASSES", "SKILLS", "EVOLUTIONS", "SKILL_SCALE", "ITEMS", "ITEM_TIERS", "WEAPON_GRADES", "GEAR_GRADES",
          "CARDS", "SETS", "PACTS", "PACT_TABS", "RECIPES", "PETS", "UPGRADES", "SAGE_UPGRADES", "POTENTIAL_TIERS",
          "POTENTIAL_LINES", "PURPLE_TRAITS", "ELEMENT_TABLE", "ELEMENT_ORDER", "STATS", "MONSTERS", "HOMUNCULI",
          "TOWER_REWARDS", "EARLY_DANGER_DMG", "EQUIP_SLOTS", "HARMONY_SLOTS", "HARMONY_SHARE", "OVERLEVEL_FIELDS",
          "OVERLEVEL_NEVER", "OVERLEVEL_SHRINK", "BUFF_POWER_DMG_KEYS", "MAGIC_TAGS", "HYBRID_TAGS",
          "HIGHER_STAT_SKILLS", "_SCALE_MAGIC", "_SCALE_PHYS", "UPGRADE_EFFECTS", "REFINE_SLOW_GROWTH", "REFINE_RATES",
          "LOADOUT_FREE_SLOTS", "FACE_SLOTS", "WING_LEVELS", "COMBO_ELEMENTS", "STATUS_COMBO", "WEB_ELEMENTS",
          "CHOICE_RARITY", "DEX_POWERS", "PLAGIARISM", "OATHS", "MONSTER_ELEMENTS",
          "WEAPON_KINDS", "TWO_HANDED_KINDS", "ROGUE_JOBS", "COMBO_JOBS", "JOB_WEAPON_KINDS", "WEAPON_KIND_NAMES",
          "WEAPON_KIND_ATTACK", "JOB_ASPD_BONUS", "SUPPORT_TYPES", "SOLITUDE_FREE_TYPES",
          "TITLES", "TOWER_BLESSINGS", "ALTARS", "SKILL_POWERS", "LEGEND_POWERS", "PET_POWERS", "HEXES", "MATERIALS",
          "SOCKET_CHANCE", "SOCKET_CHANCE_LEGENDARY", "SOCKET_COST", "SOCKET_COST_LEGENDARY", "SLOT_WEIGHTS", "POTENTIAL_UP",
          "STAGE_SETS", "REFINE_SAFE", "KARMA_ROUTES", "OATH_AFFIXES", "TRAIT_ROLL_COST", "TRAIT_ROLL_LATE", "FUSE_COST",
          "CHEF_LEVEL_COST", "PACT_TABS", "STAGES", "REGIONS", "CARD_SKILL_CAST", "PROC_SKILL_DMG", "LG_FURY_TAGS",
          "AUTOCAST_TAGS", "GUN_MARK_SKILLS", "COPY_JOBS", "PUNISH_SKILLS", "STATUS_ELEMENT", "HARMONY_SLOTS", "HELL_HP_SQUEEZE", "DUAL_JOBS", "OFFHAND_KINDS",
          "HEL_WINGS_KEEP", "UPGRADE_SECTIONS", "NO_TOGGLE", "TOWN_NPCS", "HEL_TOWER_REWARDS", "STATUS_COMBO", "SN_MULT_FIELDS",
          "AMMO", "AMMO_DOT", "POWER_DROPS", "DEX_POWERS", "CARD_SKILL_CAST", "ENDOW_ELEMENTS",
          "U_EX_MULT", "U_EX_STAGE_CASTS", "U_OV_MULT", "U_OV_STAGE_SWINGS", "U_BW_STAGE_STEPS",
          "SHIELD_CLASSES", "SHIELD_JOBS", "SHIELD_NO_JOBS", "U_CLONE_SKILLS", "U_BW_MULT", "SUMMON_TAGS",
          "BOW_JOBS", "BOW_ROGUE_BASIC", "MORROC_TOYS", "SOUL_COMBO_KIND", "KAFRA_WALK", "TAROT_CARDS", "PARTY_BUFFS"]


def main():
    db: dict = {"version": VERSION, "source": "decompiled game scripts (base 0.2.11 PCK + 0.2.15 auto-update patch)"}
    for t in TABLES:
        if t in consts:
            db[t] = english(const_value(t), None)
    # MONSTERS: keep only what matters for damage (element, boss/mvp, card, radius for area hits); the rest is sprite/AI data.
    db["MONSTERS"] = english({k: {f: v[f] for f in ("name", "element", "mvp", "boss", "elite", "card", "hp", "damage", "speed", "xp", "ranged", "summon", "heal", "radius", "dummy") if f in v}
                              for k, v in const_value("MONSTERS").items()})
    db["WEAPON_KIND_NAMES"] = {k: tr(v) for k, v in const_value("WEAPON_KIND_NAMES").items()}
    db["EFFECT_BONUS"] = player["EFFECT_BONUS"]["value"]
    # every scalar GameData constant, so formulas in the builder read the same numbers as the game
    db["K"] = {k: v["value"] for k, v in consts.items() if isinstance(v["value"], (int, float, bool))}
    db["LINES"] = {k: v["line"] for k, v in consts.items()}
    import stats_catalog
    db["STAT_INFO"] = stats_catalog.build(db, EN)
    # job engine constants (core/*.gd without class tables) — used by the builder's "Job engine" panel
    eng = {}
    for mod in ["core.job_engines", "core.paladin", "core.lord_knight", "core.soul_linker", "core.thief_arts", "core.sniper", "core.encore", "core.stagger", "Skills", "Summons"]:
        c = json.loads((ROOT / "data/consts" / (mod + ".json")).read_text(encoding="utf-8"))["consts"]
        eng[mod.split(".")[-1]] = {k: v["value"] for k, v in c.items() if isinstance(v["value"], (int, float, list, dict)) and not isinstance(v["value"], bool)}
    eng["FORGE_JOBS"] = const_value("FORGE_JOBS")
    db["SN_CLASSES"] = const_value("SN_CLASSES")  # the Super Novice learns these classes' skills (game_data.gd sn_pool)
    db["ENGINES"] = eng
    db["KP"] = {k: v["value"] for k, v in player.items() if isinstance(v["value"], (int, float, bool))}  # Player.* constants
    (ROOT / "data/db.json").write_text(json.dumps(db, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    (ROOT / "builder").mkdir(exist_ok=True)
    (ROOT / "builder/db.js").write_text("window.DB = " + json.dumps(db, ensure_ascii=False, separators=(",", ":")) + ";\n",
                                        encoding="utf-8", newline="\n")
    write_stats_md(db)
    (ROOT / "data/untranslated.txt").write_text("\n".join(sorted(missing)), encoding="utf-8", newline="\n")
    print(f"db.json: {len(db)} tables, {len(db['K'])} scalar constants, {len(missing)} Spanish strings without English")


def write_stats_md(db):
    """docs/stats.md: the stat dictionary as a readable table."""
    def cell(t):
        return str(t).replace("|", "/").replace("\n", " ")
    md = ["# Stat dictionary (v" + VERSION + ")", "", "Generated by tools/build_db.py from the game code.", ""]
    for cat in sorted({v["category"] for v in db["STAT_INFO"].values()}):
        md += ["## " + cat, "", "| Key | Name | What it does | Cap / returns | Code |", "|---|---|---|---|---|"]
        for k, v in sorted(db["STAT_INFO"].items()):
            if v["category"] == cat:
                code = v["ref"] or (v["reads"][0].split(": ")[0] if v["reads"] else "")
                md.append(f"| `{k}` | {cell(v['name'])} | {cell(v['desc'])[:300]} | {cell(v['cap'])} | {cell(code)} |")
        md.append("")
    (ROOT / "docs/stats.md").write_text("\n".join(md), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
