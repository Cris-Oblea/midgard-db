// Library: browse every game table (ratemyserver-style). Route: #/lib/<section>/<id>
(function () {
  "use strict";
  const DB = window.DB, E = window.Engine, K = DB.K;
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const FLAT = new Set(["armor", "max_hp", "regen", "count", "spheres", "lives", "coins", "revive", "summon_count", "poison_cap", "poison_stack", "homun_extra", "wing_stat_cap", "kaizel", "mirror_extra", "burn_jumps", "poison_jumps", "targets", "elite", "spawn", "guardians", "mvp_early", "choices", "rerolls", "heal", "melee_hits"]);
  const statName = (k) => (DB.STAT_INFO[k] || {}).name || k;
  function val(k, v) {
    if (typeof v !== "number") return esc(JSON.stringify(v));
    const sign = v > 0 ? "+" : "";
    if (FLAT.has(k) || Math.abs(v) >= 5) return sign + +v.toFixed(3);
    return sign + +(v * 100).toFixed(2) + "%";
  }
  const kv = (k, v) => "<span>" + k + "</span><span>" + v + "</span>"; // one row of a .kv grid
  const pushTo = (o, k, v) => { if (!o[k]) o[k] = []; o[k].push(v); };
  const rarityTag = (d, other) => { if (d.unique) return '<span class="uq">Unique</span>'; return d.legendary ? '<span class="lg">Legendary</span>' : other; };
  const buildLink = (b) => '<a class="open" target="_blank" rel="noopener" title="Opens in a new tab, so the build you have open stays as it is" href="#b=' + btoa(unescape(encodeURIComponent(JSON.stringify(b)))) + '">Open in Builder →</a>';
  const learns = (o, sk) => o && [...(o.skills || []), ...(o.passives || [])].includes(sk);
  function skillBuild(id) { // the first class / job that learns the skill (a rebirth-only skill opens reborn)
    const base = id.replace(/_x$/, "");
    for (const [cid, c] of Object.entries(DB.CLASSES)) {
      for (const [job, j] of [["", c], ["main", c.job2], ["alt", c.job2_alt]]) {
        if (!j) continue;
        if (learns(j, base)) return { class: cid, job, skills: { [id]: 1 } };
        if (j.trans && learns(j.trans, base)) return { class: cid, job, reborn: true, skills: { [id]: 1 } };
      }
    }
    return null;
  }
  const link = (sec, id, label) => `<a href="#/lib/${sec}/${encodeURIComponent(id)}">${esc(label ?? id)}</a>`;
  const statLink = (k) => link("stats", k, statName(k));
  // u_/lg_ effects: say whether the builder's numbers include them
  function fxTag(k) {
    if (!/^(u|lg)_/.test(k)) return "";
    if (E.MODELLED_FX[k]) return ' <span class="tag good" title="in the builder\'s numbers: ' + esc(E.MODELLED_FX[k]) + '">in builder</span>';
    return ' <span class="tag" title="described here with its game code; not in the builder\'s damage numbers">text only</span>';
  }
  const modList = (o) => Object.entries(o || {}).map(([k, v]) => `<span class="pill">${statLink(k)} <b>${val(k, v)}</b>${fxTag(k)}</span>`).join(" ") || '<span class="desc">—</span>';
  const skillLink = (id) => (DB.SKILLS[id] ? link("skills", id, DB.SKILLS[id].name) : esc(id));
  function procText(p) {
    if (!p) return "";
    const lv = p.level ? " Lv" + p.level : "";
    return (p.chance * 100).toFixed(1) + "% → " + skillLink(p.skill) + lv;
  }
  const name = (t, id) => (DB[t][id] || {}).name || id;
  const stageName = (s) => (DB.STAGES[s] ? DB.STAGES[s].name : s);
  const npc = (id) => (DB.TOWN_NPCS || []).find((n) => n.id === id) || { name: id, title: "" };

  const LEVELS = [1, 2, 3, 4, 5, 10, 25, 50, 100, 150, 200, 300, 400, 500];
  const owners = {}; // skill -> [class/job names]
  const reg = (ids, who) => (ids || []).forEach((sk) => pushTo(owners, sk, who));
  for (const p of [false, true]) reg(E.snPool(p), "Super Novice"); // game_data.gd:1161 sn_pool
  function regJob(j) {
    reg(j.skills, j.name); reg(j.passives, j.name);
    const alt = j.skills_dance || j.skills_f;
    if (!alt || !j.name_f) return;
    reg(alt.filter((x) => !(j.skills || []).includes(x)), j.name_f); reg(j.passives, j.name_f);
  }
  function regClass(c) {
    reg(c.skills, c.name); reg(c.passives, c.name);
    for (const j of [c.job2, c.job2_alt].filter(Boolean)) { regJob(j); if (j.trans) regJob(j.trans); }
  }
  for (const [, c] of Object.entries(DB.CLASSES)) regClass(c);
  const evoFrom = {}; for (const [id, e] of Object.entries(DB.EVOLUTIONS)) evoFrom[e.to] = { from: id, passive: e.passive, alt: e.alt };
  const passiveOr = (e) => skillLink(e.passive) + (e.alt ? " or " + skillLink(e.alt) : ""); // game_data.gd:5814 evo_passives: alt as well (Paladin v2)
  function indexRows(table, keysOf) { // {key: [ids of the rows that list it]}
    const out = {};
    for (const [rid, row] of Object.entries(table)) for (const k of keysOf(row)) pushTo(out, k, rid);
    return out;
  }
  const plagFrom = indexRows(DB.PLAGIARISM, (sk) => [].concat(sk));
  const droppedBy = indexRows(DB.MONSTERS, (m) => (m.card ? [m.card] : []));
  const setOf = indexRows(DB.SETS, (st) => [...(st.items || []), ...(st.more || []), ...(st.cards || [])]);
  const setMaps = indexRows(DB.STAGE_SETS, (sets) => sets);
  // where each monster shows up: STAGES[*].spawns / events / mvp
  const stageOrder = Object.values(DB.REGIONS).flatMap((r) => r.stages).filter((s) => DB.STAGES[s]);
  stageOrder.push(...Object.keys(DB.STAGES).filter((s) => !stageOrder.includes(s)));
  const regionOf = Object.fromEntries(Object.values(DB.REGIONS).flatMap((r) => r.stages.map((s) => [s, r.name])));
  const mobStages = {}; // mob -> {stage: role}
  function putMob(s, m, role) {
    if (!m) return;
    if (!mobStages[m]) mobStages[m] = {};
    const o = mobStages[m];
    o[s] = o[s] && o[s] !== role ? o[s] + ", " + role : role;
  }
  function stageMobs(s) {
    const st = DB.STAGES[s];
    for (const sp of st.spawns || []) putMob(s, sp.mob, "horde");
    for (const ev of st.events || []) putMob(s, ev.mob, ev.type === "ring" ? "horde" : ev.type);
    putMob(s, st.mvp, "MVP");
  }
  for (const s of stageOrder) stageMobs(s);
  function mobKind(m) { if (m.mvp) return "MVP"; if (m.boss) return "Boss"; return m.elite ? "Elite" : "Normal"; }
  const altOf = (x) => x.skills_dance || x.skills_f; // player.gd:943-949: dance book (Dancer / Gypsy), female hero (Oboro)
  const pairOf = (x) => { if (x.skills_dance) return " — the song book"; return x.skills_f ? " — male hero" : ""; };
  const tree = []; // skill groups by class family (ratemyserver-style)
  function jobGroups(c, cid, j) {
    const own = [...(j.skills || []), ...(j.passives || [])];
    tree.push({ family: c.name, title: j.name + pairOf(j), ids: own, cid });
    const altOwn = altOf(j) ? [...altOf(j), ...(j.passives || [])] : null;
    if (altOwn) tree.push({ family: c.name, title: j.name_f + (j.skills_dance ? " — the dance book" : " — female hero"), ids: altOwn, cid });
    if (j.trans) tree.push({ family: c.name, title: j.trans.name + " — added on rebirth", ids: [...(j.trans.skills || []), ...(j.trans.passives || [])].filter((id) => !own.includes(id)), cid });
    if (j.trans && altOf(j.trans)) tree.push({ family: c.name, title: j.trans.name_f + " — added on rebirth", ids: [...altOf(j.trans), ...(j.trans.passives || [])].filter((id) => !(altOwn || own).includes(id)), cid });
  }
  function classGroups(cid, c) {
    tree.push({ family: c.name, title: c.name + " — base class", ids: [...(c.skills || []), ...(c.passives || [])], cid });
    for (const j of [c.job2, c.job2_alt].filter(Boolean)) jobGroups(c, cid, j);
  }
  for (const [cid, c] of Object.entries(DB.CLASSES)) classGroups(cid, c);
  function addEvolutions(g) { // an evolved skill sits next to its base skill
    g.ids = [...new Set(g.ids)];
    for (const id of [...g.ids]) { const ev = DB.EVOLUTIONS[id]; if (ev && ev.to && !g.ids.includes(ev.to)) g.ids.push(ev.to); }
  }
  for (const g of tree) addEvolutions(g);
  const placed = new Set(tree.flatMap((g) => g.ids));
  const itemFx = (d) => [...Object.keys(d.effects || (d.soul_of && (DB.ITEMS[d.soul_of] || {}).effects) || {}), ...(d.proc ? ["proc"] : []), ...(d.proc_hit ? ["proc_hit"] : []), ...(d.lg_skill ? ["lg_skill"] : [])];

  // ---------- sections: list columns + detail ----------
  // who can equip an item (equipment.gd:919 can_wear): weapons by weapon_allowed for the class or any job of its line,
  // shields by usable_shield (SHIELD_CLASSES / SHIELD_JOBS, not SHIELD_NO_JOBS), every other slot by anyone; a soul follows its source
  const lineJobs = (c) => ["", ...["job2", "job2_alt"].flatMap((k) => { const j = DB.CLASSES[c][k]; return j ? [j.id, (j.trans || {}).id].filter(Boolean) : []; })];
  function equipClasses(id) {
    let d = DB.ITEMS[id] || {};
    if (d.soul_of) d = DB.ITEMS[d.soul_of] || {};
    const all = Object.keys(DB.CLASSES);
    const ok = (c) => {
      if (d.slot === "weapon") return lineJobs(c).some((j) => E.weaponAllowed(c, j, d === DB.ITEMS[id] ? id : DB.ITEMS[id].soul_of));
      if (d.slot === "shield") return lineJobs(c).some((j) => (DB.SHIELD_CLASSES.includes(c) || DB.SHIELD_JOBS.includes(j)) && !DB.SHIELD_NO_JOBS.includes(j));
      return true;
    };
    return all.filter(ok).map((c) => DB.CLASSES[c].name);
  }
  const rarityOf = (d) => { if (d.slot === "soul" || d.soul_of) return "Soul"; if (d.unique) return "Unique"; return d.legendary ? "Legendary" : "Rank " + (d.rank || 1); };
  // skills as the code computes them (never the tooltip, which can be wrong): damage by skill_weights, support values by their own rule
  const SCALE_NAMES = { str: "STR", int: "INT", agi: "AGI", dex: "DEX", vit: "VIT", luk: "LUK", hp: "max HP" };
  // the weights the engine really uses, job by job (skill_weights, player.gd:2384): a probe sheet per class / job with INT or STR
  // higher; a job whose weights differ from the default skill_stats is named, so a patch that changes a job's scaling shows up by itself
  let weightProbes = null;
  const jobProbes = (cid, c, job) => (job ? [false, true] : [false]).flatMap((reborn) => ["int", "str"].map((st) => {
    const sh = E.sheet({ class: cid, job, reborn, level: 100, stats: { [st]: { bought: 99 } }, skills: {}, gear: {} });
    return { name: sh.job.name || c.name, st, sh };
  }));
  function probesForWeights() {
    if (weightProbes) return weightProbes;
    weightProbes = [];
    for (const [cid, c] of Object.entries(DB.CLASSES)) for (const [job, j] of [["", null], ["main", c.job2], ["alt", c.job2_alt]]) if (!job || j) weightProbes.push(...jobProbes(cid, c, job));
    return weightProbes;
  }
  const weightText = (w) => Object.entries(w).map(([k, v]) => (SCALE_NAMES[k] || k.toUpperCase()) + (v === 1 ? "" : " ×" + v)).join(" + ");
  function weightsByJob(id) { // {job: {int: text, str: text}} from the probe sheets
    const by = {};
    for (const p of probesForWeights()) {
      if (!by[p.name]) by[p.name] = {};
      by[p.name][p.st] = weightText(p.sh.weightsOf(id));
    }
    return by;
  }
  function jobWeightNotes(id) {
    if (DB.HIGHER_STAT_SKILLS.includes(id.replace(/_x$/, ""))) return [];
    const def = weightText(E.skillStats(id)), out = [];
    for (const [job, w] of Object.entries(weightsByJob(id))) {
      if (w.int === def && w.str === def) continue;
      out.push("as a " + job + ": " + (w.int === w.str ? w.int : w.int + " when INT is higher, " + w.str + " when STR is") + " (skill_weights)");
    }
    return out;
  }
  function scaleExtras(s, base) { // per job and per skill rules on top of skill_stats
    const out = jobWeightNotes(base);
    if (s.type === "drill") out.push("× (1 + " + K.SPIRAL_REFINE + " × weapon refine) × (1 + spiral_dmg) (player.gd:2877)");
    if (s.shield_scale) out.push("× (1 + " + s.shield_scale + " × shield refine + " + K.SHIELD_RANK_DMG + " × (rank − 1) + " + DB.ENGINES.paladin.V2_SHIELD_GRADE + " × shield grade) (player.gd:2489)");
    if (s.stance) out.push("× (1 + stance chance past 100%) (skills.gd:2314)");
    return out.length ? "; " + out.join("; ") : "";
  }
  function damageScaling(id, s, base) { // player.gd:2384 skill_weights → game_data.gd skill_stats, + the code's per-skill parts
    if (DB.HIGHER_STAT_SKILLS.includes(base)) return "the higher of STR and INT (×" + K.INT_SKILL_DMG + " per point)";
    const st = DB.SKILL_SCALE[base] || (s.magic ? DB._SCALE_MAGIC : DB._SCALE_PHYS);
    const parts = Object.entries(st).map(([k, w]) => (SCALE_NAMES[k] || k.toUpperCase()) + (w === 1 ? "" : " ×" + w));
    if ((s.tank_hp || s.hp_power) && !parts.includes("max HP")) parts.push("max HP");
    if (s.tank_def) parts.push("Def");
    if (s.zeny_cost) parts.push("Zeny");
    return parts.join(" + ") + " (×" + K.INT_SKILL_DMG + " per point)" + scaleExtras(s, base);
  }
  function growsWith(id) {
    const s = DB.SKILLS[id], base = id.replace(/_x$/, "");
    if (s.damage != null) return damageScaling(id, s, base); // a non-damage skill in SKILL_SCALE (Heal) only scales the damage made from it
    const r = dexRule(id), vars = supportKeys(id).map(([k, only]) => VAR_NAME[k] + (only ? " (gear, cards and food only)" : "")); // the same rule as the DEX tag
    if (r && r[1] != null && vars.length) return vars.join(" + ") + (s.amount_hp ? " + max HP" : "");
    return "";
  }
  // skill chips from the code's own fields (kind, nature, element, punish…), in English
  const CHIP_KIND = { buff: "Support", heal: "Heal", shield: "Barrier", projectile: "Projectile", summon: "Summon", melee_arc: "Melee", aoe_target: "Area", aoe_self: "Area", ground: "Area" };
  function elementChip(s) {
    if (s.damage == null && !s.element && !s.uses_arrows) return "";
    const el = s.element || (s.elements || ["neutral"]).join("/");
    return s.uses_arrows ? el + " · arrow" : el;
  }
  const CHIP_RULES = [ // [chip, test] in the game's order
    [(s) => CHIP_KIND[s.type]], [(s) => (s.ninjutsu ? "Ninjutsu" : "")], [(s) => (s.thrown ? "Throwable" : "")],
    [(s) => (s.falcon_passive || s.type === "falcon_assault" ? "Skill damage" : "")],
    [(s, id) => scaleChips(s, id)],
    [(s) => (s.damage != null ? (s.magic && "Magic") || "Physical" : "")], // skill_nature (game_data.gd:13985)
    [(s) => elementChip(s)], // skill_has_element (game_data.gd:13745)
    [(s, id) => (DB.PUNISH_SKILLS[id] ? "Punish" : "")], [(s, id) => ((DB.GUN_MARK_SKILLS || []).includes(id.replace(/_x$/, "")) ? "Dragon Tail" : "")],
    [(s) => (s.bleed_chance == null ? "" : "Bleed")], [(s) => (s.burn_chance == null ? "" : "Burn")],
  ];
  function scaleChips(s, id) { // menus.gd:9027: damage skills by skill_scaling, buffs with bonus by support_scaling
    const base = id.replace(/_x$/, "");
    if (s.damage != null) return [...damageScaling(id, s, base).split(" (×")[0].split(" + "), ...jobWeightNotes(base).map((n) => n.split(" (")[0].replace(/^as a /, ""))];
    return ""; // support skills get one tag from dexTruth (what the code applies)
  }
  const gameChips = (id) => CHIP_RULES.flatMap(([fn]) => [].concat(fn(DB.SKILLS[id], id))).filter(Boolean);
  // what DEX does to a support skill, from the code, type by type:
  //  buff bonuses × buff_mult_for = (1 + buff_power) × (1 + DEX_SUPPORT × DEX) (player.gd:1769, 2765) except aura_stats (:2800; party copy skills.gd:1678);
  //  heals / barriers / relief × support_mult = 1 + DEX_SUPPORT × DEX (:1839, skills.gd:577, encore.gd:123); Signum frail × buff_mult_for (skills.gd:1888);
  //  Steel Body guard × buff_mult_for, its proc part × buff_boost (skills.gd:463-464); Critical Explosion, Martyr's Reckoning, Heat Barrel × buff_boost_dmg only
  //  (skills.gd:448, 508, player.gd:6100); powers union / provoke / gospel_* / spirit_* × power_dex_mult (player.gd:5589-5602), other skill powers × buff_power
  //  only (:1587); Lex Aeterna and Provoke vulnerability × debuff_mult = Grace only (:2800); Full Strip raw (thief_arts.gd:530)
  const DEX_RULES = {
    buff: (s) => { if (s.relief != null) return ["Buff", true, "relief × support_mult"]; if (!s.bonus || !s.bonus.length) return ["Buff", null, "no scaled values"];
      return s.bonus.every((k) => k === "aura_stats") ? ["Buff", false, "aura_stats skips DEX (player.gd:2817, skills.gd:1678)"] : ["Buff", true, "bonus × buff_mult_for"]; },
    heal: () => ["Heal", true, "amount × support_mult"], shield: () => ["Barrier", true, "amount × support_mult"],
    steel_body: () => ["Buff", true, "guard × buff_mult_for; proc power × buff_power only"], fury: () => ["Buff", false, "× buff_boost_dmg only"],
    sacrifice: () => ["Buff", false, "× buff_boost_dmg only"], heat: () => ["Buff", false, "× buff_boost_dmg only"],
    union: () => ["Buff", true, "power × power_dex_mult"], gospel: () => ["Buff", true, "gospel powers × power_dex_mult"], soul_link: () => ["Buff", true, "spirit powers × power_dex_mult"],
    taunt: () => ["Debuff", true, "Provoke power × power_dex_mult; the vulnerability × Grace only"], lex: () => ["Debuff", false, "mult × debuff_mult (Grace only)"],
    signum: () => ["Debuff", true, "frail × buff_mult_for"], full_strip: () => ["Debuff", false, "strip_taken raw"],
    mild_wind: () => ["Buff", false, "power × buff_power only"], mirror: () => ["Utility", null, "no scaled values"],
  };
  function dexRule(id) {
    const s = DB.SKILLS[id], rule = DEX_RULES[s.type];
    return rule && s.type !== "passive" ? rule(s) : null;
  }
  function dexTruth(id) {
    const r = dexRule(id);
    if (!r || r[1] == null) return "";
    return r[0] + (r[1] ? " (DEX)" : " (no DEX)");
  }
  const MADE_FROM = { reflect_shield: "its reflected hits (player.gd:4610, paladin.gd:145)", heal: "Quadrille's smite on your own Heal (a card's Heal smites with the autocast multiplier instead, skills.gd:637)", martyrs_reckoning: "its holy wave (paladin.gd:263)" }; // the damage a non-damage skill makes
  function madeFrom(id) { // a skill that deals no damage itself but makes damage tagged with it: what that damage grows with
    const s = DB.SKILLS[id], base = id.replace(/_x$/, "");
    if (s.damage != null || !(DB.SKILL_SCALE[base] || jobWeightNotes(base).length)) return "";
    return kv("Damage it makes", esc((MADE_FROM[base] || "damage tagged with this skill") + " grows with " + damageScaling(id, s, base)));
  }
  // the specific DEX tag replaces the generic chip it refines: Heal (DEX) for Heal, Barrier (DEX) for Barrier, Buff (…) for Support
  const REFINES = { Heal: ["Heal"], Barrier: ["Barrier"], Buff: ["Support"], Debuff: ["Support"], Utility: ["Support"] };
  function skillTags(id) {
    const truth = dexTruth(id);
    if (!truth) return gameChips(id);
    const drop = REFINES[truth.split(" (")[0]] || [];
    return [...gameChips(id).filter((c) => !drop.includes(c)), truth];
  }
  const KIND_OF = (s) => {
    const sup = DEX_RULES[s.type] && s.damage == null ? DEX_RULES[s.type](s)[0] : "";
    if (sup) return sup;
    if (s.type === "passive") return "Passive";
    if (s.type === "summon" || (s.type === "doram" && ["picky", "tarou"].includes(s.doram))) return "Summon";
    if (s.damage != null) return "Damage";
    if (s.type === "heal") return "Heal";
    if (s.type === "shield") return "Barrier";
    if (s.type === "buff" || s.type === "warmth" || s.type === "union" || s.type === "steel_body" || s.type === "fury") return "Buff";
    return "Utility / debuff";
  };
  // how a skill reaches its targets, by type (skills.gd cast match); "count" on a lone monster as in the damage table
  const TYPE_LABEL = { steal: "Steal", lex: "Mark the next hit (Lex Aeterna)", signum: "Weaken (frail)", heat: "Heat stages", mirror: "Mirror images", mild_wind: "Weapon element", leap: "Leap away", warmth: "Warmth aura", union: "Union power", soul_link: "Soul link", kaihou: "Charm release", soul_breaker: "Soul Breaker", full_strip: "Strip", fury: "Fury (crit power)", finger: "Finger strike", steel_body: "Steel Body", gospel: "Gospel aura", sacrifice: "HP for power", taunt: "Taunt", aoe_target: "Area on monsters", projectile: "Projectile", melee_arc: "Melee arc", aoe_self: "Area around you", ground: "Ground zone",
    bolt: "Falling bolts", line: "Piercing line", orbit: "Orbiting blades", backstab: "Blink chain", jupitel: "Lightning ball", petal_rain: "Random drops (petals)",
    huuma_storm: "Random drops (huuma)", radial: "Ring of shots", doram: "Doram summon", kick: "Kick (stance)", flying_kick: "Dash kick", drill: "Drill",
    boomerang: "Boomerang", shield_chain: "Bouncing chain", cart_cannon: "Cannon shells", soul_strike: "Homing missiles", ice_trail: "Ice trail", falcon: "Falcon",
    falcon_assault: "Falcon dives", charge: "Charge", meteor: "Meteor dash", asura: "Leap + blast", axe_tornado: "Whirlwind", acid_terror: "Thrown flask", gravity: "Pull field",
    kunai_boom: "Detonation", issen: "Sacrifice strike", sightrasher: "Fire waves", summon: "Plants", buff: "Buff", heal: "Heal", shield: "Barrier", passive: "Passive" };
  function howItHits(id) {
    const s = DB.SKILLS[id], v = (k) => +E.skillValue(id, k, 1).toFixed(2);
    const n = s.count != null ? v("count") : 1, hits = s.hits != null ? v("hits") : 1;
    const T = {
      aoe_target: () => "Drops on up to " + n + " different monsters (one each), each hit is an area of " + v("area") + " m. A lone monster takes 1.",
      projectile: () => n + " projectile(s) at the nearest monster(s); on a lone monster all " + n + " hit it" + (s.pierce ? ", each pierces " + s.pierce : "") + ".",
      melee_arc: () => "A sweep in front of you" + (s.range ? " (" + v("range") + " m)" : "") + " that hits every monster in it" + (n > 1 ? ", " + n + " times" : "") + ".",
      aoe_self: () => "Hits every monster within " + v("range") + " m of you.",
      ground: () => "Leaves " + (n > 1 ? n + " zones" : "a zone") + " of " + v("area") + " m for " + v("duration") + " s that hits every " + (s.tick ?? 0.5) + " s (one zone per monster).",
      bolt: () => ("rain" in s ? n + " arrows rain on a " + v("area") + " m circle: one aims at each monster inside, the rest on a fixed pattern; at most " + (s.max_hits || "∞") + " hits per monster per rain." : n + " bolts fall on the target (all on it)."),
      line: () => n + " line(s) that pierce everything along " + (s.length != null ? v("length") : v("range")) + " m.",
      orbit: () => n + " blades circle you at " + v("range") + " m and hit what they pass.",
      jupitel: () => "A ball for each of up to " + n + " monsters, each hits its target " + hits + " times.",
      petal_rain: () => n + " petals fall at random in a square around the thickest group, each hits " + s.hit_area + " m; then a burning zone at 50%. On one monster only the drops near it land.",
      huuma_storm: () => n + " huuma fall at random in a square around the thickest group, each hits " + s.hit_area + " m. On one monster only the drops near it land.",
      radial: () => n + " shots in a full ring around you: one flies at a lone monster.",
      drill: () => "Drills the strongest monster " + hits + " times" + (s.boss_mult ? ", ×" + s.boss_mult + " on bosses" : "") + ".",
      boomerang: () => n + " spear(s) that hit on the way out and again on the way back.",
      shield_chain: () => "The shield bounces " + n + " times, strongest first; alone, it keeps bouncing on the same monster, each hop on a monster it already hit ×(1 + " + DB.ENGINES.paladin.V2_CHAIN_RAMP + " × times) (paladin.gd:375).",
      cart_cannon: () => "A shell for each of up to " + n + " monsters (strongest first).",
      soul_strike: () => n + " missiles home on the strongest monster.",
      acid_terror: () => "A flask for each of up to " + n + " monsters, " + hits + " hits each.",
      axe_tornado: () => hits + " rounds around you (more with forge heat).",
      backstab: () => "Blinks from back to back: " + n + " stabs, each stronger; alone it stabs the same monster (repeats ×" + K.BS_REPEAT + ").",
      doram: () => (s.doram === "lunatic" ? n + " carrots at random in a square around the thickest group, each " + (s.hit_area || 1.4) + " m." : "Calls " + n + " " + s.doram + " that fight for you."),
    };
    return (T[s.type] || (() => ""))();
  }
  // filters: {key: [label, fn(row, id) -> value or array of values]}; groups(rows) -> [{title, family?, rows}]
  function dmgRange(id, s) {
    if (s.damage == null) return "";
    const top = Math.min(5, s.evolved ? 1 : 5);
    return +E.skillValue(id, "damage", 1).toFixed(1) + " → " + +E.skillValue(id, "damage", top).toFixed(1);
  }
  function dropsIn(d) { if (d.stage) return esc(stageName(d.stage)); return d.mvp ? "MVP " + esc(name("MONSTERS", d.mvp)) : ""; }
  function petSkill(p) {
    if (!p.skill) return "";
    return esc(p.skill.name || p.skill.kind) + (p.skill.every ? " every " + p.skill.every + "s" : "");
  }
  // weapon_kind (game_data.gd:7551) names every weapon's type; a few class weapons (Doram tails, Taekwon fists, Clone Blade) have none
  const weaponKindName = (id) => DB.WEAPON_KIND_NAMES[E.weaponKind(id)] || "no kind";
  // pact fields that are not stat keys (player.gd:1812-1816, 3602-3654, main.gd:6679)
  function pactExtra(p) {
    const bits = [];
    if (p.per_free) bits.push("per free attack slot: " + Object.entries(p.per_free).map(([k, v]) => statName(k) + " " + val(k, v)).join(", "));
    if (p.per_ill) bits.push("+" + p.per_ill * 100 + "% damage per affliction on the monster (poison, burn, bleed)");
    if (p.double_cast) bits.push("+" + p.double_cast * 100 + "% double cast with a single attack skill");
    if (p.retaliate) bits.push("when-hit autocasts +" + p.retaliate.chance * 100 + "%, HP root " + p.retaliate.hp_root);
    if (p.vengeance) bits.push("+" + p.vengeance.per * 100 + "% damage per hit taken for " + p.vengeance.time + " s, max " + p.vengeance.max);
    return bits.length ? '<br><span class="desc">' + esc(bits.join("; ")) + "</span>" : "";
  }
  // ---------- measured interactions (builder/relations.js, generated by tools/relations.js from the engine) ----------
  // a source = one damage-meter row; a modifier = a stat / effect key, a pact or a power; the code is the change on each probe target
  const REL = window.RELATIONS || { sources: {}, targets: [] };
  const RSRC = REL.sources;
  const RTOTAL = Object.keys(RSRC).length;
  const GRANT_SEC = { ITEMS: "items", CARDS: "cards", SKILLS: "skills", SETS: "sets", PACTS: "pacts", RECIPES: "food", PETS: "pets" };
  const relTargets = (code, ch) => REL.targets.filter((_, i) => code[i] === ch);
  function relPart(list, verb) {
    if (!list.length) return "";
    return verb + (list.length === REL.targets.length ? " always" : " only vs " + list.join(" / "));
  }
  const CODE_VERBS = [["+", "raises the hit"], ["r", "same hit, more often"], ["n", "makes it hit"], ["-", "lowers the hit"], ["s", "same hit, less often"]];
  const fmtRatio = (x) => "×" + +x.toFixed(2);
  function magFor(mag, code, ch) { // the measured ratio on the targets this verb covers: ×1.9, or ×1.12–1.49 over builds / targets
    const xs = (mag || []).filter((r, i) => r && code[i] === ch);
    if (!xs.length) return "";
    const lo = Math.min(...xs.map((r) => r[0])), hi = Math.max(...xs.map((r) => r[1]));
    return " " + fmtRatio(lo) + (hi - lo > 0.005 ? "–" + fmtRatio(hi).slice(1) : "");
  }
  const DEF_VERBS = [["+", "raises it"], ["n", "gives it"], ["-", "lowers it"]]; // defence rows: damage taken, hits to go down, regen
  const codeWords = (code, mag, group) => (group === "Defence" ? DEF_VERBS : CODE_VERBS).map(([ch, verb]) => { const p = relPart(relTargets(code, ch), verb); return p && p + magFor(mag, code, ch); }).filter(Boolean).join("; ");
  function codeText(code, s, m) { // a code, or {code: [builds]} when it depends on the build; m = the modifier, for how much
    const mag = m && s.mag ? s.mag[m] : null;
    if (typeof code === "string") return codeWords(code, mag, s.group);
    const none = code["000"] || [], tail = none.length && none.length <= 6 ? "; nothing in " + none.map(buildName).join(", ") : "";
    return Object.entries(code).filter(([c]) => c !== "000").map(([c, l]) => codeWords(c, mag, s.group) + ` in ${l.length} of ${s.builds} builds` + (l.length <= 4 ? " (" + l.map(buildName).join(", ") + ")" : "")).join("; ") + tail;
  }
  const buildName = (l) => l.split(" + key:")[0].split(" + pact:")[0].split(" + power:")[0]; // a probe label without the measured modifier
  const changes = (code) => typeof code === "string" || Object.keys(code).some((c) => c !== "000");
  const LOWER = /[-s]/;
  const lowers = (code) => (typeof code === "string" ? LOWER.test(code) : Object.keys(code).some((c) => LOWER.test(c)));
  const POWER_TABLES = ["SKILL_POWERS", "LEGEND_POWERS", "PET_POWERS", "POWER_DROPS"];
  const powerName = (id) => { const t = POWER_TABLES.find((x) => (DB[x] || {})[id]); return t ? DB[t][id].name || id : id; };
  function modLabel(m) {
    const [kind, id] = m.split(":");
    if (kind === "key") return statLink(id);
    return kind === "pact" ? link("pacts", id, name("PACTS", id)) : "Power: " + esc(powerName(id));
  }
  const entLink = (t, r) => (GRANT_SEC[t] && DB[t] && DB[t][r] ? link(GRANT_SEC[t], r, DB[t][r].name) : esc(((DB[t] || {})[r] || {}).name || r));
  // the entity types a damage row page answers for, in this order; ACCOUNT = altars, titles, tower blessings, Morroc toys
  const ENT_TYPES = [["PACTS", "Pacts"], ["RECIPES", "Food"], ["CARDS", "Cards"], ["ITEMS", "Equipment (also as a soul)"], ["SETS", "Sets"], ["PETS", "Pets"], ["HOMUNCULI", "Homunculi"], ["SKILLS", "Skills (passives, buffs)"], ["POWERS", "Powers"], ["ACCOUNT", "Account and run (altars, titles, tower, toys)"], ["NONE", "Stats no item gives directly"]];
  const ACCOUNT = new Set(["ALTARS", "TITLES", "TOWER_BLESSINGS", "MORROC_TOYS"]);
  const pactParts = (k) => Object.keys(DB.PACTS).filter((p) => (DB.PACTS[p].per_free || {})[k] != null); // per free slot parts (Solitude)
  // {type: {line: [entity links]}} where line = "part — how"
  function whoChanges(s) {
    const out = {}, add = (type, line, ent) => { if (!out[type]) out[type] = {}; pushTo(out[type], line, ent); };
    for (const [m, code] of Object.entries(s.fx)) {
      if (!changes(code)) continue;
      const how = codeText(code, s, m), [kind, k] = m.split(":");
      if (kind === "pact") { add("PACTS", "as a whole — " + how, link("pacts", k, name("PACTS", k))); continue; }
      if (kind === "power") { add("POWERS", how, esc(powerName(k))); continue; }
      keyGivers(k, how, add);
    }
    return out;
  }
  function keyGivers(k, how, add) { // every entity that gives key k, under its type
    const line = statName(k) + " — " + how, grants = (DB.STAT_INFO[k] || {}).granted_by || [];
    for (const [t, r] of grants) add(ACCOUNT.has(t) ? "ACCOUNT" : t, line, entLink(t, r));
    for (const p of pactParts(k)) add("PACTS", line + " (per free slot)", link("pacts", p, name("PACTS", p)));
    if (!grants.length && !pactParts(k).length) add("NONE", how, statLink(k));
  }
  function noEffect(type, by) { // the pacts / dishes that change nothing on this row
    const table = type === "PACTS" ? DB.PACTS : DB.RECIPES, sec = type === "PACTS" ? "pacts" : "food";
    const on = new Set(Object.values(by || {}).flat());
    const off = Object.keys(table).map((id) => link(sec, id, table[id].name)).filter((l) => !on.has(l));
    return off.length ? `<br><span class="desc">No effect: ${off.join(", ")}</span>` : "";
  }
  function whoChangesHtml(s) {
    const by = whoChanges(s);
    return ENT_TYPES.map(([type, title]) => {
      const lines = Object.entries(by[type] || {}).map(([line, ents]) => `<b>${esc(line)}</b>: ${[...new Set(ents)].join(", ")}`);
      const tail = ["PACTS", "RECIPES"].includes(type) ? noEffect(type, by[type]) : "";
      if (!lines.length && !tail) return "";
      return kv(title, (lines.join("<br>") || '<span class="desc">none</span>') + tail);
    }).join("");
  }
  // autocasts: who casts this skill by proc (cards, items, souls), and which legendary / unique effects reach an autocast (engine PROC_FX)
  const baseId = (id) => String(id || "").replace(/_x$/, "");
  function procOwners(skill) {
    const out = { on: [], hit: [] };
    for (const [t, sec] of [["CARDS", "cards"], ["ITEMS", "items"]]) for (const [id, d] of Object.entries(DB[t])) {
      if (d.proc && baseId(d.proc.skill) === baseId(skill)) out.on.push(link(sec, id, d.name) + " " + pctTxt(d.proc.chance));
      if (d.proc_hit && baseId(d.proc_hit.skill) === baseId(skill)) out.hit.push(link(sec, id, d.name) + " " + pctTxt(d.proc_hit.chance));
    }
    return out;
  }
  function skillFx(skill) { // items whose effect is tied to this skill, and whether it works on an autocast
    return Object.entries(DB.ITEMS).filter(([, d]) => !d.soul_of && baseId(d.lg_skill) === baseId(skill)).map(([id, d]) => {
      const keys = Object.keys(d.effects || {}).filter((k) => E.PROC_FX[k]);
      const word = keys.map((k) => { const on = E.PROC_FX[k][0]; if (on === true) return "yes"; return on === false ? "no" : "n/a"; }).join(", ") || "not listed";
      return link("items", id, d.name) + ` <span class="desc">on autocasts: ${word}${keys.length ? " — " + esc(keys.map((k) => E.PROC_FX[k][1]).join("; ")) : ""}</span>`;
    });
  }
  // main.gd:6836: a proc tag takes kind_mult = own_proc_mult, not your skill multiplier (player.gd:4178, 4237)
  const AUTOCAST_MULT = "the proc multiplier, not your skill multiplier: on your attacks (basic_mult + proc_dmg [+ INT − basic stat for magic skills]) × level × PROC_DMG × (1 + proc_power) × banked attempts; when you are hit (1 + STR or VIT + proc_dmg [+ INT part]) × level × PROC_DMG × (1 + proc_power) × (1 + √max HP × HP root). If you have the skill yourself and your own multiplier × (1 + proc_power) is higher, that one (player.gd:4178, 4237; main.gd:6836). So basic damage, proc damage and Overload raise autocasts; skill damage only through your own multiplier when that one wins; the same item effects and target multipliers apply as on your cast (see each effect's autocast tag).";
  function autocastHtml(skill) {
    if (!DB.SKILLS[skill]) return "";
    const o = procOwners(skill), fx = skillFx(skill);
    return kv("Autocast on attack by", o.on.join(", ") || '<span class="desc">nothing</span>') + kv("Autocast when hit by", o.hit.join(", ") || '<span class="desc">nothing</span>') +
      (fx.length ? kv("Item effects on this skill", fx.join("<br>")) : "") +
      kv("An autocast hits with", '<span class="desc">' + AUTOCAST_MULT + "</span>");
  }
  const skillOfSource = (key, s) => { if (key.startsWith("Skill|")) return key.slice(6); const m = /→ (.+)$/.exec(s.name); const nm = m ? m[1].split(" on ").pop().trim() : ""; return nm ? Object.keys(DB.SKILLS).find((id) => DB.SKILLS[id].name === nm) : ""; };
  function sourceDetail(key) {
    const s = RSRC[key];
    if (!s) return "<p>Unknown damage source.</p>";
    const skill = skillOfSource(key, s), from = s.from ? kv("Comes from", entLink(s.from[0], s.from[1])) : "";
    const rows = Object.entries(s.fx).filter(([, c]) => changes(c)).sort(([a, ca], [b, cb]) => +lowers(ca) - +lowers(cb) || a.localeCompare(b));
    const body = rows.map(([m, c]) => `<tr><td>${modLabel(m)}</td><td>${codeText(c, s, m)}</td></tr>`).join("");
    const table = familyRows([key]).length > 1 ? "" // the path matrix above already shows this row's column
      : '<h3>Every stat, pact and power that moves it</h3><table class="lib"><tr><th>Changed by</th><th>How</th></tr>' + (body || '<tr><td colspan="2">nothing measured changes it</td></tr>') + "</table>";
    return `<h2>${esc(s.name)}</h2><p class="desc">${esc(s.group)} row of the damage meter, measured in ${s.builds} probe build${s.builds > 1 ? "s" : ""}${s.seen ? " (" + s.seen.map(esc).join(", ") + ")" : ""} on a ${REL.targets.map(esc).join(", ")}. "Raises the hit" = the damage of each hit grows; "more often" = the same hit comes more often (cooldown, cast count); anything not listed leaves this row unchanged.</p>
      ${familyHtml([key])}<h3>This row</h3><div class="kv">${from}${viaHtml(s)}${skill ? kv("Skill", skillLink(skill)) : ""}${whoChangesHtml(s)}</div>
      ${table}`;
  }
  const sourceLink = (key) => link("sources", key, RSRC[key].name);
  function viaLabel(m) { // what a combination row needs: a pact, a power, or a stat key with the things that give it
    const [kind, k] = m.split(":");
    if (kind !== "key") return modLabel(m);
    const g = ((DB.STAT_INFO[k] || {}).granted_by || []).map(([t, r]) => entLink(t, r));
    if (!g.length) return statLink(k);
    return statLink(k) + " (" + g.slice(0, 6).join(", ") + (g.length > 6 ? ", …" : "") + ")";
  }
  const viaHtml = (s) => (s.via ? kv("Only appears together with", s.via.map(viaLabel).join(" or ") + '<br><span class="desc">This row deals no damage without it (one path among the combinations measured): with it, everything below applies.</span>') : "");
  const changers = (key) => Object.values(RSRC[key].fx).filter(changes).length;
  const rowList = (keys) => '<table class="lib"><tr><th>Damage row</th><th>Row</th><th>Changed by</th></tr>' + keys.map((k) => "<tr><td>" + sourceLink(k) + "</td><td>" + esc(RSRC[k].group) + "</td><td>" + changers(k) + "</td></tr>").join("") + "</table>";
  // the reach of one modifier: the sources it changes, grouped by how, or "every source except" when it changes most of them
  function reachOf(m) {
    const hit = Object.keys(RSRC).filter((k) => RSRC[k].fx[m] && changes(RSRC[k].fx[m]));
    if (!hit.length) return '<span class="desc">no damage row</span>';
    const by = {};
    for (const k of hit) pushTo(by, typeof RSRC[k].fx[m] === "string" ? codeWords(RSRC[k].fx[m]) : "depends on the build", k);
    const big = hit.length > RTOTAL / 2, miss = big ? Object.keys(RSRC).filter((k) => !hit.includes(k)) : [];
    const lines = Object.entries(by).map(([how, ks]) => `<b>${esc(how)}</b> (${ks.length})` + (big && ks.length > 30 ? "" : ": " + ks.map(sourceLink).join(", ")));
    return lines.join("<br>") + (big ? `<br><b>Not changed</b> (${miss.length}): ` + miss.map(sourceLink).join(", ") : "");
  }
  // what an entity changes: each stat / effect key it gives (the stat dictionary's granted_by, a pact's per-slot parts), and the pact as a whole
  function keysOf(table, id) {
    const keys = Object.keys(DB.STAT_INFO).filter((k) => (DB.STAT_INFO[k].granted_by || []).some(([t, r]) => t === table && r === id));
    if (table === "PACTS") for (const k of Object.keys(DB.PACTS[id].per_free || {})) if (DB.STAT_INFO[k] && !keys.includes(k)) keys.push(k);
    return keys;
  }
  function damageItChanges(table, id, whole) {
    const parts = keysOf(table, id).map((k) => kv(statLink(k), reachOf("key:" + k)));
    if (whole) parts.unshift(kv("As a whole", reachOf(whole)));
    return parts.length ? `<h3>Damage it changes (measured)</h3><p class="desc">Per part, the damage-meter rows it moves (open a row in Interactions for everything that changes it); a part with "no damage row" is defence, utility or run economy.</p><div class="kv">${parts.join("")}</div>` : "";
  }
  // the rows an item or card adds by itself (its own attacks, its autocasts), and the rows that only exist with one of its parts
  // (a card Heal smites only with Quadrille's effect: the row is the card's, and Quadrille's too)
  // the same effect on every path side by side (own cast, card / item autocast, only together with something): per pact, dish, power
  // and stat, what it does on each path ("—" = nothing); stats list how many cards, items… give them (the stat page names them)
  const NOTHING = '<span class="desc">—</span>';
  const cell = (s, m) => (s.fx[m] && changes(s.fx[m]) ? codeText(s.fx[m], s, m) : NOTHING);
  function pathHead(key) {
    const s = RSRC[key], by = s.from ? entLink(s.from[0], s.from[1]) : "a card or item";
    let how = "your own cast or effect";
    if (s.group === "Proc (on hit)") how = "autocast on your attacks by " + by;
    if (s.group === "Proc (when hit)") how = "autocast when you are hit, by " + by;
    if (s.via) how += "; only together with " + s.via.map(viaLabel).join(" or ");
    return `${sourceLink(key)}<br><span class="desc">${how}</span>`;
  }
  function giverCount(k) {
    const by = {};
    for (const [t] of (DB.STAT_INFO[k] || {}).granted_by || []) by[t] = (by[t] || 0) + 1;
    return Object.entries(by).map(([t, n]) => n + " " + t.toLowerCase().replace("recipes", "food")).join(", ");
  }
  function dishCell(id, s) { // a dish acts through its stat keys
    const parts = Object.keys({ ...DB.RECIPES[id].mods, ...DB.RECIPES[id].effects }).filter((k) => s.fx["key:" + k] && changes(s.fx["key:" + k]));
    return parts.length ? parts.map((k) => statName(k) + ": " + codeText(s.fx["key:" + k], s, "key:" + k)).join("<br>") : NOTHING;
  }
  function someRows(list, row, n) { // the rows that change a path, then one line with the ones that change none
    const html = list.map(([label, f]) => [label, row(label, f)]);
    const isEmpty = ([, h]) => h.split("<td>" + NOTHING + "</td>").length - 1 === n;
    const none = html.filter(isEmpty).map(([l]) => l);
    return html.filter((x) => !isEmpty(x)).map(([, h]) => h).join("") + (none.length ? '<tr><td colspan="' + (n + 1) + '" class="desc">No effect on any path: ' + none.join(", ") + "</td></tr>" : "");
  }
  function pathMatrix(keys) {
    const src = keys.map((k) => RSRC[k]), moved = (m) => src.some((s) => s.fx[m] && changes(s.fx[m]));
    const row = (label, f) => "<tr><td>" + label + "</td>" + src.map((s) => "<td>" + f(s) + "</td>").join("") + "</tr>", part = (t) => `<tr><th colspan="${src.length + 1}">${t}</th></tr>`;
    const stats = Object.keys(DB.STAT_INFO).filter((k) => moved("key:" + k)), powers = [...new Set(src.flatMap((s) => Object.keys(s.fx)))].filter((m) => m.startsWith("power:") && moved(m));
    const head = "<tr><th>Changed by</th>" + keys.map((k) => "<th>" + pathHead(k) + "</th>").join("") + "</tr>";
    return `<table class="lib">${head}
      ${part("Pacts (as a whole)")}${someRows(Object.keys(DB.PACTS).map((p) => [link("pacts", p, DB.PACTS[p].name), (s) => cell(s, "pact:" + p)]), row, src.length)}
      ${part("Food")}${someRows(Object.keys(DB.RECIPES).map((r) => [link("food", r, DB.RECIPES[r].name), (s) => dishCell(r, s)]), row, src.length)}
      ${powers.length ? part("Powers") + powers.map((m) => row(modLabel(m), (s) => cell(s, m))).join("") : ""}
      ${part("Stats (cards, equipment, sets, pets, skills… that give them: open the stat)")}${stats.map((k) => row(statLink(k) + ' <span class="desc">' + giverCount(k) + "</span>", (s) => cell(s, "key:" + k))).join("")}</table>`;
  }
  const skillByName = (n) => Object.keys(DB.SKILLS).find((id) => DB.SKILLS[id].name === n) || "";
  // a row's family: the skill it comes from (cast, autocasts, the item effects on it, its burns); for a combination row the effect
  // that makes it (and that effect's skill); else the item / card it comes from
  // what the code ties an item to: its lg_skill, else the skill or event of its unique / legendary effect (engine EFFECT_SOURCE)
  function itemFamily(d) {
    if (d.lg_skill) return "skill:" + baseId(d.lg_skill);
    const src = Object.keys(d.effects || {}).map((k) => E.EFFECT_SOURCE[k]).find(Boolean);
    if (!src) return "";
    return src.startsWith("@") ? "event:" + src.slice(1) : "skill:" + baseId(src);
  }
  const dotSkill = (s) => (s.group === "DoT" ? skillByName(s.name.split(" from ").slice(1).join(" from ")) : ""); // "Bleed from Charge Attack"
  function familyOf(key) {
    const s = RSRC[key], sk = skillOfSource(key, s) || dotSkill(s);
    if (sk) return "skill:" + baseId(sk);
    if (s.via) {
      const k = s.via[0].split(":")[1], giver = Object.values(DB.ITEMS).find((d) => !d.soul_of && (d.effects || {})[k] != null);
      return (giver && itemFamily(giver)) || "fx:" + s.via[0];
    }
    const item = s.from && s.from[0] === "ITEMS" ? DB.ITEMS[s.from[1]] : null;
    return (item && itemFamily(item)) || (s.from ? "ent:" + s.from.join(":") : "row:" + key);
  }
  const FAMILY = {};
  for (const k of Object.keys(RSRC)) pushTo(FAMILY, familyOf(k), k);
  function fxFamilyName(kind, k) { // a combination family: the pact / power, or the things that give the effect
    if (kind === "pact") return name("PACTS", k);
    if (kind === "power") return "Power: " + powerName(k);
    const g = ((DB.STAT_INFO[k] || {}).granted_by || []).map(([t, r]) => ((DB[t] || {})[r] || {}).name || r);
    if (!g.length) return statName(k);
    return g.slice(0, 2).join(", ") + (g.length > 2 ? "…" : "") + ": " + statName(k);
  }
  const EVENT_NAMES = { basic: "Damage on your basic attacks", hit_taken: "Damage when you are hit", kill: "Damage from kills", time: "Damage on a timer",
    cannon: "The R cannon", own_cast: "Damage after your own casts", crit: "Damage on critical hits", wind_hit: "Damage on wind hits", any_hit: "Damage on any hit",
    magic_hit: "Damage on magic hits", bis: "Damage during Bis", dodge: "Damage on dodges", death: "Damage on death" };
  function familyName(f) {
    const [kind, a, b] = f.split(":");
    if (kind === "skill") return "Damage from " + ((DB.SKILLS[a] || {}).name || a);
    if (kind === "fx") return fxFamilyName(a, b);
    if (kind === "event") return EVENT_NAMES[a] || a;
    if (kind === "ent") return ((DB[a] || {})[b] || {}).name || b;
    return f.slice(4).split("|").pop(); // row:<kind>|<row name>: a row of its own
  }
  const familyRows = (keys) => [...new Set(keys.flatMap((k) => FAMILY[familyOf(k)]))];
  function familyHtml(keys) { // the whole family of these rows, side by side
    const all = familyRows(keys), fams = [...new Set(all.map(familyOf))];
    if (all.length < 2) return "";
    return `<h3>Every path of this damage: ${fams.map((f) => esc(familyName(f))).join(", ")}</h3><p class="desc">Each column is one way this damage happens (your own cast, a card or item autocast on attack or when hit, a combination); each row what a pact, dish, power or stat does on that path and by how much, measured (— = nothing).</p><div class="scroll">${pathMatrix(all)}</div>`;
  }
  function ownRows(table, id) {
    const keys = new Set(keysOf(table, id).map((k) => "key:" + k));
    const own = Object.keys(RSRC).filter((k) => RSRC[k].from && RSRC[k].from[0] === table && RSRC[k].from[1] === id);
    const with_ = Object.keys(RSRC).filter((k) => !own.includes(k) && (RSRC[k].via || []).some((m) => keys.has(m)));
    if (!own.length && !with_.length) return "";
    return `<h3>Its damage rows</h3><p class="desc">Open a row for what changes it: pacts, food, cards, equipment, sets, pets, skills and powers, on every path of that damage.</p>${rowList(own)}${with_.length ? "<h4>Rows that only exist together with it</h4>" + rowList(with_) : ""}`;
  }
  function sourcesOfSkill(id) {
    const s = DB.SKILLS[id];
    return Object.keys(RSRC).filter((k) => k === "Skill|" + id || (s && !k.startsWith("Skill|") && RSRC[k].name.endsWith(s.name)) || (s && RSRC[k].name.startsWith("Burn from " + s.name)));
  }
  function skillRelations(id) {
    const own = sourcesOfSkill(id);
    return `<h3>Interactions (measured)</h3><div class="kv">${autocastHtml(id)}</div>${own.length ? '<h4>Its damage rows (cast, autocasts, item effects)</h4><p class="desc">Open a row for what changes it, on every path of this damage.</p>' + rowList(own) : '<p class="desc">No damage row: no class learns it and nothing autocasts it, or it deals no damage.</p>'}`;
  }
  const entityDetail = (title, table, id, body, whole) => `<h2>${esc(title)}</h2>${body}${damageItChanges(table, id, whole)}`;
  const pactDetail = (id) => { const p = DB.PACTS[id]; return entityDetail(p.name, "PACTS", id, `<p class="desc">${esc(p.desc)}</p><div class="kv">${kv("Bonus", modList({ ...p.mods, ...p.effects }) + pactExtra(p))}</div>`, "pact:" + id); };
  const foodDetail = (id) => { const r = DB.RECIPES[id]; return entityDetail(r.name, "RECIPES", id, `<p class="desc">${esc(r.desc)}</p><div class="kv">${kv("Bonus", modList({ ...r.mods, ...r.effects }))}</div>`); };
  const petDetail = (id) => { const p = DB.PETS[id]; return entityDetail(p.name, "PETS", id, `<p class="desc">${esc(p.desc)}</p><div class="kv">${kv("Bonus", modList({ ...p.mods, ...p.effects }))}${kv("Pet skill", petSkill(p))}${DB.MONSTERS[id] ? kv("Monster", link("monsters", id, DB.MONSTERS[id].name)) : ""}</div>`); };
  function sourcesIntro() {
    return `<p class="desc">Every damage-meter row the builder computes, and what changes it: open a row to see, by pacts, food, cards, equipment, sets, pets, skills and powers, which ones raise it (and on which target), which pacts and dishes do nothing, and who autocasts it.</p><details><summary>How this is measured</summary><p class="desc">Measured with the engine (tools/relations.js): ${REL.probes} probe builds (each class / job at level 200 reborn with all its skills at Lv5, its evolved skills, each item with an effect of its own, each soul and each card with a proc on every class / job that can use it, and every combination where a row only hits with something added: a card Heal smites only with Quadrille, so the build plus that thing is measured again against everything, up to 3 steps deep; run state mid-fight: 2 kills/s, moving, half HP, 3 mirror images, 2 songs with Bis, stacks at 3-10), every stat / effect key of the stat dictionary at the largest value any item, card, pact, food or pet gives, every pact and every power, on a ${REL.targets.map(esc).join(", ")}. The engine follows the game code (file:line in builder/engine.js), so effects the builder shows as text only are not measured.</p></details>`;
  }
  const nums = (h) => plain(h).match(/\d+(?:\.\d+)?/g) || [];
  function moreText(text, chips) { // the text when it has a number the chips do not show (or there are no chips), else nothing
    const have = new Set(nums(chips));
    return !have.size || nums(esc(text)).some((n) => !have.has(n)) ? esc(text) : "";
  }
  const SECTIONS = {
    classes: { title: "Classes", rows: () => Object.entries(DB.CLASSES), cols: [["Class", (id, c) => link("classes", id, c.name)], ["HP", (id, c) => c.hp], ["Speed", (id, c) => c.speed], ["Armor", (id, c) => c.armor], ["Basic attack", (id, c) => `atk ${c.basic.atk} · ${c.basic.ranged ? "ranged" : "melee"}`], ["Jobs (what each adds)", (id, c) => [c.job2, c.job2_alt].filter(Boolean).map((j) => jobCell(j) + (j.trans ? " → " + jobCell(j.trans) : "")).join("<br>")]], detail: classDetail,
      intro: () => `<p class="desc">HP, speed, armor and basic attack are the class's; a job never changes speed, armor or the basic attack itself: it adds max HP % and damage, and many jobs a damage multiplier on top (player.gd:1676-1677, 1977). Star Gladiator, Soul Linker and Assassin also get their job weapon (equipment.gd:1086), which changes the basic attack while you wield it.</p><p class="desc">There is no fixed start skill: each run you choose which skills to prioritise or ban (or start with none) in the build settings.</p>` },
    skills: { title: "Skills", rows: () => Object.entries(DB.SKILLS), filters: { kind: ["Kind", (s) => KIND_OF(s)], tag: ["Tag", (s, id) => skillTags(id)], type: ["How it hits", (s) => TYPE_LABEL[s.type] || s.type], element: ["Element", (s) => s.element || "—"] },
      groups: (rows) => { const ids = new Set(rows.map(([id]) => id)); const by = Object.fromEntries(rows); const out = tree.map((g) => ({ family: g.family, title: g.title, rows: g.ids.filter((id) => ids.has(id)).map((id) => [id, by[id]]) })); out.push({ family: "Other", title: "Monster, pet and item skills (Plagiarism, procs)", rows: rows.filter(([id]) => !placed.has(id)) }); return out; },
      cols: [["Skill", (id, s) => link("skills", id, s.name) + (s.evolved ? ' <span class="tag">evolved</span>' : "")], ["Kind", (id, s) => KIND_OF(s)], ["Tags", (id) => skillTags(id).map((t) => '<span class="tag">' + esc(t) + "</span>").join(" ")], ["How it hits", (id, s) => esc(TYPE_LABEL[s.type] || s.type)], ["Dmg Lv1→5", dmgRange], ["CD", (id, s) => s.cooldown ?? ""], ["Copy from", (id) => (plagFrom[id] || []).map((m) => esc(name("MONSTERS", m))).join(", ")]], detail: skillDetail },
    items: { title: "Equipment", rows: () => Object.entries(DB.ITEMS),
      filters: { slot: ["Slot", (d) => d.slot], wkind: ["Weapon type", (d, id) => (d.slot === "weapon" ? weaponKindName(id) : [])], rarity: ["Rarity", (d) => rarityOf(d)], class: ["Can equip", (d, id) => equipClasses(id)], mod: ["Has stat", (d) => Object.keys({ ...d.mods, ...d.refine })], fx: ["Has effect", itemFx] },
      cols: [["Item", (id, d) => link("items", id, d.name)], ["Slot", (id, d) => (d.slot === "weapon" ? "weapon · " + weaponKindName(id) : d.slot)], ["Rarity", (id, d) => rarityTag(d, "Rank " + (d.rank ?? "—"))], ["Mods", (id, d) => modList(d.mods)], ["Special effects", (id, d) => { const src = d.soul_of ? DB.ITEMS[d.soul_of] || {} : d; return [Object.keys(src.effects || {}).length ? modList(src.effects) : "", src.proc ? "On attack: " + procText(src.proc) : "", src.proc_hit ? "When hit: " + procText(src.proc_hit) : "", src.lg_skill ? "Boosts " + skillLink(src.lg_skill) : ""].filter(Boolean).join("<br>") || '<span class="desc">—</span>'; }], ["Class", (id, d) => esc(d.class || "") + (d.job ? " " + esc(d.job.join("/")) : "")], ["Drops in", (id, d) => dropsIn(d)]], detail: itemDetail },
    cards: { title: "Cards", rows: () => Object.entries(DB.CARDS), filters: { type: ["Slot", (c) => c.type], kind: ["Kind", (c, id) => (E.isMvpCard(id) ? "MVP card" : "Normal card")], proc: ["Proc", (c) => [c.proc ? "on attack" : "", c.proc_hit ? "when hit" : ""].filter(Boolean).concat(c.proc || c.proc_hit ? [] : ["no proc"])] },
      cols: [["Card", (id, c) => link("cards", id, c.name) + (E.isMvpCard(id) ? ' <span class="tag">MVP</span>' : "")], ["Slot", (id, c) => c.type], ["Mods", (id, c) => modList(c.mods)], ["Effects", (id, c) => (Object.keys(c.effects || {}).length ? modList(c.effects) : "")], ["Proc on attack", (id, c) => procText(c.proc)], ["Proc when hit", (id, c) => procText(c.proc_hit)], ["Dropped by", (id) => (droppedBy[id] || []).map((m) => esc(DB.MONSTERS[m].name)).join(", ")]], detail: cardDetail,
      intro: () => `<p class="desc">MVP cards also fit the wings. "On attack" procs roll on your basic attack hits; "when hit" procs roll when a monster hits you.</p>` },
    monsters: { title: "Monsters", detail: monsterDetail, intro: () => `<p class="desc">Grouped by map. <b>Boss</b> = boss AI (field bosses and every MVP); <b>MVP</b> = the map's final boss; <b>Elite</b> = a stronger event monster (vs boss/elite bonuses apply). A monster can appear in several maps.</p>` + dangerIntro(), rows: () => Object.entries(DB.MONSTERS),
      filters: { element: ["Element", (m, id) => DB.MONSTER_ELEMENTS[id] || m.element || "neutral"], kind: ["Kind", (m) => mobKind(m)], map: ["Map", (m, id) => Object.keys(mobStages[id] || {}).map(stageName)] },
      groups: (rows) => [...stageOrder.map((s) => ({ family: regionOf[s] || "Other", title: `${stageName(s)} <span class="desc">${esc(DB.STAGES[s].map || "")}${DB.STAGES[s].mvp ? " · MVP " + esc(name("MONSTERS", DB.STAGES[s].mvp)) : ""}</span>`, rows: rows.filter(([id]) => (mobStages[id] || {})[s]).map(([id, m]) => [id, { ...m, _role: mobStages[id][s] }]) })), { family: "Other", title: "Not in a map's spawn list (tower, events, summons, training)", rows: rows.filter(([id]) => !mobStages[id]) }],
      cols: [["Monster", (id, m) => link("monsters", id, m.name)], ["Kind", (id, m) => mobKind(m)], ["Here as", (id, m) => esc(m._role || "")], ["Element", (id, m) => DB.MONSTER_ELEMENTS[id] || m.element || "neutral"], ["Base HP", (id, m) => m.hp ?? ""], ["Damage", (id, m) => m.damage ?? ""], ["Speed", (id, m) => m.speed ?? ""], ["Card", (id, m) => (m.card && DB.CARDS[m.card] ? link("cards", m.card, DB.CARDS[m.card].name) : "")], ["Copy", (id) => [].concat(DB.PLAGIARISM[id] || []).map(skillLink).join(", ")]] },
    sets: { title: "Sets", rows: () => Object.entries(DB.SETS), filters: { map: ["Drops in", (s, id) => (setMaps[id] || []).map(stageName)] },
      cols: [["Set", (id, s) => esc(s.name) + (s.build ? `<br><small class="desc">${esc(s.build)}</small>` : "")], ["Pieces", (id, s) => [...(s.items || []), ...(s.more || [])].map((i) => link("items", i, name("ITEMS", i))).join("<br>") + (s.cards ? "<br>Cards: " + s.cards.map((c) => link("cards", c, name("CARDS", c))).join(", ") : "")],
        [`Bonus`, (id, s) => (s.more ? `<b>2 pieces</b><br>${modList({ ...s.mods, ...s.effects })}<p class="desc">${esc(s.desc)}</p><b>4 pieces</b><br>${modList({ ...s.full_mods, ...s.full_effects })}<p class="desc">${esc(s.full_desc)}</p>` : `<b>Full set</b><br>${modList({ ...s.mods, ...s.effects })}<p class="desc">${esc(s.desc)}</p>`)],
        ["Drops in", (id) => (setMaps[id] || []).map((m) => esc(stageName(m))).join("<br>") || '<span class="desc">—</span>']],
      intro: () => `<p class="desc">Set pieces drop on the maps listed (STAGE_SETS). 4-piece sets give the 2-piece bonus at 2 and the 4-piece bonus at 4; the others need every listed piece (and card).</p>` },
    pacts: { title: "Pacts", rows: () => Object.entries(DB.PACTS), detail: pactDetail, filters: { tab: ["Tab", (p) => p.tab] }, cols: [["Pact", (id, p) => link("pacts", id, p.name)], ["Tab", (id, p) => p.tab], ["Unlock", (id, p) => p.unlock ?? ""], ["Bonus", (id, p) => modList({ ...p.mods, ...p.effects }) + pactExtra(p)], ["More", (id, p) => moreText(p.desc, modList({ ...p.mods, ...p.effects }) + pactExtra(p))]],
      intro: () => `<p class="desc">Sold by ${esc(npc("pacts").name)} (${esc(npc("pacts").title)}). Up to ${K.MAX_PACTS} at once.</p>` },
    food: { title: "Food", rows: () => Object.entries(DB.RECIPES), detail: foodDetail, cols: [["Dish", (id, r) => link("food", id, r.name)], ["Bonus", (id, r) => modList({ ...r.mods, ...r.effects })], ["More", (id, r) => moreText(r.desc, modList({ ...r.mods, ...r.effects }))]], intro: () => `<p class="desc">Cooked by ${esc(npc("chef").name)}. Dishes active at once = cook level (max ${K.CHEF_MAX_LEVEL}).</p>` },
    pets: { title: "Pets", rows: () => Object.entries(DB.PETS), filters: { kind: ["Kind", (p) => (p.mvp ? "MVP pet" : "Normal pet")] }, detail: petDetail, cols: [["Pet", (id, p) => link("pets", id, p.name) + (p.mvp ? ' <span class="tag">MVP</span>' : "")], ["Bonus", (id, p) => modList({ ...p.mods, ...p.effects })], ["Pet skill", (id, p) => petSkill(p)], ["Taming item", (id, p) => esc(p.item || "")], ["Item drop / tame", (id, p) => `${+(p.drop * 100).toFixed(2)}% / ${+(p.rate * 100).toFixed(0)}%`], ["Text", (id, p) => esc(p.desc)]] },
    upgrades: { title: "Upgrades", rows: () => [...Object.entries(DB.UPGRADES).map(([k, v]) => [k, { ...v, npc: "kafra" }]), ...Object.entries(DB.SAGE_UPGRADES).map(([k, v]) => [k, { ...v, npc: "sage" }])],
      groups: (rows) => { const by = Object.fromEntries(rows); const k = npc("kafra"), s = npc("sage"); return [...(DB.UPGRADE_SECTIONS || []).map((sec) => ({ family: `${k.name} — ${k.title}`, title: sec.name, rows: sec.ids.filter((id) => by[id] && by[id].npc === "kafra").map((id) => [id, by[id]]) })), { family: `${s.name} — ${s.title}`, title: "Level-up choices", rows: rows.filter(([, u]) => u.npc === "sage") }]; },
      cols: [["Upgrade", (id, u) => esc(u.name)], ["Max", (id, u) => u.max], ["First level (zeny)", (id, u) => (u.cost || 0).toLocaleString("en")], ["Per level", (id, u) => modList(u.mods)], ["Can switch off", (id) => ((DB.NO_TOGGLE || []).includes(id) ? "no" : "yes")], ["Text", (id, u) => esc(u.desc)]],
      intro: () => `<p class="desc">Upgrades are account-wide: every character gets them. A bought upgrade can be switched off and on again in the game (except the Kafra services). The Challenge curses make runs harder for more rewards.</p>` },
    potentials: { title: "Star potential", rows: () => Object.entries(DB.POTENTIAL_LINES), cols: [["Line", (id, l) => esc(l.text.replace("%s%%", "X%").replace("%s", "X"))], ["Stat", (id, l) => [l.mod, ...(l.fx || [])].filter(Boolean).map(statLink).join(", ")], ...["Rare", "Epic", "Legendary", "Perfect"].map((t, i) => [t, (id, l) => (l.vals[i] != null ? +(l.vals[i] * 100).toFixed(1) + "%" : "")])], intro: potIntro },
    traits: { title: "Purple traits", rows: () => Object.entries(DB.PURPLE_TRAITS), cols: [["Trait", (id, t) => esc(t.name)], ["Tier 1 / 2 / 3 (item slots)", (id, t) => Object.entries(t.fx).map(([k, v]) => statLink(k) + " " + v.map((x) => val(k, x)).join(" / ")).join("<br>")], ["Text", (id, t) => { let n = 0; return esc(t.text.replace(/%s/g, () => "XYZ"[n++] || "X")); }]], intro: () => `<p class="desc">A trait rolls on non-legendary, non-unique items with at least 1 slot; its tier is the item's slot count (1–3). Re-roll cost by tier: ${esc(JSON.stringify(DB.TRAIT_ROLL_COST))}, after ${K.TRAIT_ROLL_CHEAP} rolls: ${esc(JSON.stringify(DB.TRAIT_ROLL_LATE))} (equipment.gd:861-891).</p>` },
    refine: { title: "Refine, grade & sockets", rows: () => [], intro: refineIntro },
    elements: { title: "Elements", rows: () => [], intro: elementIntro },
    run: { title: "Altars & tower", rows: () => [...Object.entries(DB.ALTARS).map(([k, v]) => [k, { ...v, kind: "Altar" }]), ...Object.entries(DB.TOWER_BLESSINGS).map(([k, v]) => [k, { ...v, kind: "Tower blessing" }])], filters: { kind: ["Kind", (a) => a.kind] }, cols: [["Name", (id, a) => esc(a.name)], ["Kind", (id, a) => a.kind + (["baldur", "hel"].includes(id) ? " (Karma)" : "")], ["Bonus", (id, a) => modList(a.mods)], ["Text", (id, a) => esc(a.good || a.desc || "") + (a.bad ? `<br><span class="bad">${esc(a.bad)}</span>` : "")]], intro: towerIntro },
    titles: { title: "Titles", rows: titleRows, filters: { tier: ["Tier", (t) => TITLE_TIER[t.tier] || t.tier || "—"] }, cols: [["Title", (id, t) => esc(t.name) + (t.names ? ' <span class="desc">(' + t.names.length + " titles)</span>" : "")], ["Tier", (id, t) => esc(TITLE_TIER[t.tier] || t.tier || "")], ["Effect", (id, t) => modList(t.effects)], ["How", (id, t) => esc(t.desc || "")]] },
    sources: { title: "Interactions", rows: () => Object.entries(RSRC).sort(([a], [b]) => familyName(familyOf(a)).localeCompare(familyName(familyOf(b))) || a.localeCompare(b)), intro: sourcesIntro, detail: sourceDetail, filters: { family: ["Damage from", (s, id) => familyName(familyOf(id))], group: ["Row", (s) => s.group] },
      cols: [["Damage from", (id) => esc(familyName(familyOf(id))) + (FAMILY[familyOf(id)].length > 1 ? ' <span class="desc">(' + FAMILY[familyOf(id)].length + " paths)</span>" : "")], ["Damage row", (id) => sourceLink(id)], ["Row", (id, s) => esc(s.group)], ["Changed by", (id, s) => Object.values(s.fx).filter(changes).length], ["Lowered by", (id, s) => Object.entries(s.fx).filter(([, c]) => lowers(c)).map(([m]) => modLabel(m)).join(", ")], ["Builds", (id, s) => s.builds]] },
    stats: { title: "Stat dictionary", rows: () => Object.entries(DB.STAT_INFO), filters: { category: ["Category", (s) => s.category] }, cols: [["Stat", (id, s) => link("stats", id, s.name) + ` <span class="tag">${esc(id)}</span>`], ["Category", (id, s) => s.category], ["What it does", (id, s) => esc(s.desc).slice(0, 220)], ["Cap / returns", (id, s) => esc(s.cap)]], detail: statDetail },
  };

  // player.gd:943-949: the dance book (Bard / Clown) and a female hero (skills_f) change the skill list
  const pctTxt = (v) => +(v * 100).toFixed(2) + "%";
  function jobCell(j) { // the only stats a job changes: max HP %, damage, damage ×, and a job weapon for some
    const bits = ["+" + pctTxt(j.hp_bonus || 0) + " HP", "+" + pctTxt(j.dmg_bonus || 0) + " dmg"];
    if (j.dmg_more && j.dmg_more !== 1) bits.push("×" + j.dmg_more + " dmg");
    if (j.weapon_item) bits.push("gets " + ((DB.ITEMS[j.weapon_item] || {}).name || j.weapon_item));
    return esc(jobTitle(j)) + ' <small class="desc">(' + esc(bits.join(", ")) + ")</small>";
  }
  const jobTitle = (j) => (j.name_f ? j.name + " / " + j.name_f : j.name);
  function variants(j) {
    const alt = [];
    if (j.skills_dance) alt.push("<b>" + esc(j.name_f || "Dance book") + "</b> (dance book, the default for a female hero): " + j.skills_dance.map(skillLink).join(", "));
    if (j.skills_f) alt.push("<b>" + esc(j.name_f || "Female") + "</b> (female hero): " + j.skills_f.map(skillLink).join(", "));
    return alt.length ? '<p class="desc">' + alt.join("<br>") + "</p>" : "";
  }
  const sk = (ids) => (ids || []).map(skillLink).join(", ") || "—";
  function jobBlock(j, base) {
    if (!j) return "";
    const added = (list, from) => (base ? (list || []).filter((x) => !(from || []).includes(x)) : list);
    const kept = base && [...(base.skills || []), ...(base.passives || [])].every((x) => [...(j.skills || []), ...(j.passives || [])].includes(x));
    const keepText = kept ? "every " + esc(base.name) + " skill and passive" : "only the skills listed";
    const keeps = base ? kv("Keeps", keepText) : "";
    const extra = (j.extra_passives ? kv("Extra passive slots", "+" + j.extra_passives) : "") + (j.extra_skills ? kv("Extra skill slots", "+" + j.extra_skills) : "")
      + (DB.ROGUE_JOBS.includes(j.id) ? kv("Plagiarism", K.PLAGIARISM_ACTIVE + " copy slots + the global one") : "");
    const rows = keeps + kv(base ? "Adds skills" : "Skills", sk(added(j.skills, base && base.skills))) + kv(base ? "Adds passives" : "Passives", sk(added(j.passives, base && base.passives))) + kv("Damage bonus", "+" + +((j.dmg_bonus || 0) * 100).toFixed(2) + "% (×" + (j.dmg_more || 1) + " more)")
      + kv("HP bonus", "+" + +((j.hp_bonus || 0) * 100).toFixed(2) + "%") + extra;
    return `<h3>${esc(jobTitle(j))}</h3>${variants(j)}<p class="desc">${esc(j.desc)}</p><div class="kv">${rows}</div>` + (j.trans ? jobBlock({ ...j.trans, id: j.trans.id, trans: null }, j) : "");
  }
  function classDetail(id) {
    const c = DB.CLASSES[id];
    return `<h2>${esc(c.name)} ${buildLink({ class: id })}</h2><p class="desc">${esc(c.desc)}</p><div class="kv"><span>HP / speed / armor</span><span>${c.hp} / ${c.speed} / ${c.armor}</span><span>Start stats</span><span>${Object.entries(c.stats || {}).map(([k, v]) => k.toUpperCase() + " " + v).join(", ") || "—"}</span><span>Basic attack</span><span>atk ${c.basic.atk}, aspd ${c.basic.aspd}, range ${c.basic.range}${c.basic.ranged ? " (ranged)" : ""}</span><span>Skills</span><span>${sk(c.skills)}</span><span>Passives</span><span>${sk(c.passives)}</span><span>Weapon kinds</span><span>${esc((DB.JOB_WEAPON_KINDS[id] || []).join(", "))}</span></div>${jobBlock(c.job2)}${jobBlock(c.job2_alt)}`;
  }
  // where a key comes from: food, pets, pacts, cards, gear, potentials, account upgrades, titles, altars
  const SOURCE_TABLES = [["RECIPES", "Food"], ["PETS", "Pet"], ["PACTS", "Pact"], ["CARDS", "Card"], ["ITEMS", "Gear"], ["UPGRADES", "Kafra"], ["SAGE_UPGRADES", "Sage"], ["TITLES", "Title"], ["ALTARS", "Altar"], ["PURPLE_TRAITS", "Trait"]];
  const keySources = {};
  const addSrc = (k, what) => { if (!keySources[k]) keySources[k] = new Set(); keySources[k].add(what); };
  const rowKeys = (o) => ["mods", "effects", "refine", "aura"].flatMap((part) => Object.keys(o[part] || {}));
  for (const [tab, label] of SOURCE_TABLES) for (const [oid, o] of Object.entries(DB[tab] || {})) rowKeys(o).forEach((k) => addSrc(k, label + ": " + (o.name || oid)));
  for (const [lid, l] of Object.entries(DB.POTENTIAL_LINES || {})) (l.fx || []).forEach((k) => addSrc(k, "Star potential: " + lid));
  // the variables of each support formula (player.gd:1605-1615, 1744, 1839, 2765-2812; skills.gd:448-509, 576, 659, 1671-1677)
  // [key, only these source kinds (skill powers take buff power from gear, cards and food only, player.gd:1603-1608 power_boost)]
  const GC = ["Gear", "Card", "Food"];
  const SUPPORT_KEYS = {
    buff: (s) => { if (s.relief != null) return [["dex"]]; return s.bonus.every((k) => k === "aura_stats") ? [["buff_power"], ["grace_buff"]] : [["buff_power"], ["grace_buff"], ["dex"]]; },
    heal: () => [["dex"], ["heal_power"], ["grace_heal"]], shield: (s, id) => [["dex"], ["grace_shield"], ...(id.startsWith("kaite") ? [["kaite_power"]] : [])],
    steel_body: () => [["buff_power"], ["grace_buff"], ["dex"]], fury: () => [["buff_power"]], sacrifice: () => [["buff_power"]], heat: () => [["buff_power"]],
    union: () => [["buff_power", GC], ["grace_buff"], ["dex"]], gospel: () => [["buff_power", GC], ["grace_buff"], ["dex"]], soul_link: () => [["buff_power", GC], ["grace_buff"], ["dex"]],
    taunt: () => [["buff_power", GC], ["grace_buff"], ["dex"], ["grace_debuff"]], lex: () => [["grace_debuff"]], signum: () => [["buff_power"], ["grace_buff"], ["dex"], ["grace_debuff"]],
    mild_wind: () => [["buff_power", GC], ["grace_buff"]], full_strip: () => [], mirror: () => [],
  };
  const VAR_NAME = { buff_power: "buff_power", grace_buff: "grace_buff", dex: "DEX", heal_power: "heal_power", grace_heal: "grace_heal", grace_shield: "grace_shield", kaite_power: "kaite_power", grace_debuff: "grace_debuff", duration: "duration (+ DEX × " + K.DEX_DURATION + ")" };
  function supportKeys(id) {
    const s = DB.SKILLS[id], fn = dexRule(id) && SUPPORT_KEYS[s.type];
    if (!fn) return [];
    const keys = fn(s, id);
    if (s.duration != null) keys.push(["duration"]);
    return keys;
  }
  // one line per source kind: which of those variables each food / pact / card / gear / pet gives
  const SOURCE_LINES = [["Pacts", ["Pact"]], ["Cards", ["Card"]], ["Food", ["Food"]], ["Pets", ["Pet"]], ["Gear", ["Gear", "Star potential", "Trait"]], ["Account", ["Kafra", "Sage", "Title", "Altar"]]];
  const hasKind = (x, kinds) => kinds.some((p) => x.startsWith(p + ":"));
  function keyLine(k, only, kinds) { // "buff_power: Mastela Fruit Wine, …" for one source kind
    const list = [...(keySources[k] || [])].filter((x) => hasKind(x, kinds) && (!only || hasKind(x, only)));
    const label = (x) => (kinds.length > 1 ? x.replace(/^Gear: /, "") : x.replace(/^[^:]+: /, ""));
    return list.length ? k + ": " + list.map(label).join(", ") : "";
  }
  function sourceLines(id) {
    const keys = supportKeys(id).filter(([k]) => k !== "dex");
    return SOURCE_LINES.map(([title, kinds]) => [title, keys.map(([k, only]) => keyLine(k, only, kinds)).filter(Boolean).join(" · ")]).filter(([, t]) => t);
  }
  // which weapons each part of a weapon passive works with, from the code (the in-game text says "dagger")
  const allKinds = () => Object.values(DB.WEAPON_KIND_NAMES || {}).join(", ");
  const dualText = () => "only dual wielding: Assassin, Assassin Cross or Kagerou / Oboro (dual_ok, equipment.gd:937), main hand not a Katar or a Huuma, off-hand a " + (DB.OFFHAND_KINDS || []).map((k) => DB.WEAPON_KIND_NAMES[k] || k).join(", ") + " (offhand_fits, equipment.gd:961)";
  const WEAPON_PARTS = {
    right_hand_mastery: () => [["Basic damage + bleed chance", "every weapon (no needs_kind, player.gd:1750-1762): " + allKinds()]],
    left_hand_mastery: () => [["Double hit + bleed damage", "every weapon, two-handed, Katar and Huuma included (no needs_kind): " + allKinds()], ["Off-hand damage", dualText()]],
  };
  function detailExtras(id) { // weapon parts + what affects a support skill, as kv rows
    const parts = (WEAPON_PARTS[id.replace(/_x$/, "")] || (() => []))().map(([k, t]) => "<span>" + esc(k) + "</span><span>" + esc(t) + "</span>");
    const src = sourceLines(id).map(([k, t]) => "<span>" + esc(k) + "</span><span>" + esc(t) + "</span>");
    return parts.join("") + src.join("");
  }
  const usedBy = (id) => (owners[id] || (evoFrom[id] && owners[evoFrom[id].from]) || []).join(", ") || "—"; // EX skills: the owners of their base skill
  function buffLineOf(id, s) { // e.g. Gospel, Provoke: the hit grows with its stats, the buff part by its own rule
    const r = s.damage == null ? null : dexRule(id);
    if (!r || r[1] == null) return "";
    const how = r[1] ? "DEX — " : "buff power / Grace only, not DEX — ";
    return "<span>Its buff / debuff grows with</span><span>" + esc(how + r[2]) + "</span>";
  }
  function skillDetail(id) {
    const s = DB.SKILLS[id];
    const numeric = Object.keys(s.per_level || {}).concat(["damage", "count", "hits", "cooldown", "duration", "range", "area", "vuln", "mark", "frail", "hp_dmg", "hp_cost", "tank_hp", "tank_def", "tank_def_pct", "stance_chance", "status_chance", "amount", ...(s.bonus || [])]).filter((f, i, a) => a.indexOf(f) === i && (typeof s[f] === "number" || (s.per_level || {})[f] != null));
    const ev = DB.EVOLUTIONS[id], from = evoFrom[id];
    const hitText = (TYPE_LABEL[s.type] || s.type) + (howItHits(id) ? " — " + howItHits(id) : "");
    const growLabel = s.damage == null ? "Grows with" : "Damage grows with";
    const growText = growsWith(id) || "its level only";
    const buffLine = buffLineOf(id, s);
    const sb = skillBuild(id);
    return `<h2>${esc(s.name)}${sb ? " " + buildLink(sb) : ""}</h2><p class="desc">${esc(s.desc)}</p>
      <div class="kv"><span>Kind</span><span>${KIND_OF(s)}</span><span>Tags</span><span>${skillTags(id).filter((c) => s.damage == null || c !== elementChip(s)).map((t) => '<span class="tag">' + esc(t) + "</span>").join(" ") || "—"}</span><span>${s.damage == null ? "How it works" : "How it hits"}</span><span>${esc(hitText)}</span>${s.damage == null ? "" : `<span>Element</span><span>${esc(s.element || (s.elements || []).join("/") || "neutral (weapon)")}</span>`}
      <span>${growLabel}</span><span>${esc(growText)}</span>${madeFrom(id)}${buffLine}${detailExtras(id)}
      <span>Level cap</span><span>${s.evolved ? 1 : K.MAX_SKILL_LEVEL}, then over-level growth (×${s.over_dmg_step ?? s.over_step ?? K.OVERLEVEL_STEP} step)</span>
      ${s.boss_dmg ? `<span>vs bosses</span><span>×${s.boss_dmg}</span>` : ""}${DB.PUNISH_SKILLS[id] ? `<span>vs Broken boss</span><span>×${1 + K.PUNISH_DMG} (punish skill)</span>` : ""}${s.bonus ? `<span>Gives</span><span>${s.bonus.map(statLink).join(", ")}</span>` : ""}
      <span>Used by</span><span>${esc(usedBy(id))}</span>
      ${ev ? `<span>Evolves into</span><span>${skillLink(ev.to)} (needs Lv${K.MAX_SKILL_LEVEL} + passive ${passiveOr(ev)})</span>` : ""}
      ${from ? `<span>Evolved from</span><span>${skillLink(from.from)} + ${passiveOr(from)}</span>` : ""}
      ${plagFrom[id] ? `<span>Plagiarism from</span><span>${plagFrom[id].map((m) => link("monsters", m, name("MONSTERS", m))).join(", ")}</span>` : ""}</div>
      ${valuesByLevel(id, s, numeric)}${skillRelations(id)}${damageItChanges("SKILLS", id)}`;
  }
  // menus.gd:7245 heads tr("Gloria"), tr("Leyenda"); menus.gd:7254 tr("Especiales") (en.po: Gloria, Legend, Special)
  function titleRows() { // the weekly champion titles share one rule and one effect
    const by = {};
    for (const [id, t] of Object.entries(DB.TITLES)) {
      const k = t.tier + "|" + (t.desc || "") + "|" + JSON.stringify(t.effects || {});
      if (!by[k]) by[k] = [];
      by[k].push([id, t]);
    }
    return Object.values(by).map((g) => (g.length > 1 ? [g[0][0], { ...g[0][1], name: g.map(([, t]) => t.name).join(", "), names: g.map(([, t]) => t.name) }] : g[0]));
  }
  const TITLE_TIER = { especial: "Special", leyenda: "Legend", gloria: "Gloria" };
  function valuesByLevel(id, s, numeric) {
    if (!numeric.length) return "";
    const head = LEVELS.map((l) => "<th>" + l + "</th>").join("");
    const body = numeric.map((fl) => '<tr><td title="' + esc(fl) + '">' + esc(fl[0].toUpperCase() + fl.slice(1).replace(/_/g, " ")) + "</td>" + LEVELS.map((l) => '<td class="num">' + +E.skillValue(id, fl, l).toFixed(3) + "</td>").join("") + "</tr>").join("");
    return `<h3>Values by level</h3><div class="scroll"><table><thead><tr><th>Field</th>${head}</tr></thead><tbody>${body}</tbody></table></div>
      <p class="desc">Above Lv${s.evolved ? 1 : 5}: damage grows ×(1 + step × 2 × steps), other growing fields ×(1 + step × 0.95 × steps); steps = 1/level to +5, 0.5 to +145, 0.25 after. Fields in OVERLEVEL_NEVER (count, pierce, status chance…) stop at the cap.</p>`;
  }
  function growthCell(k, m, w) {
    if (m[k] != null) return val(k, m[k]);
    return w[k] == null ? "" : val(k, w[k]);
  }
  function growth(id, tier, hel) {
    const d = DB.ITEMS[id];
    const rows = [];
    for (let r = 0; r <= (d.refine || d.wings ? K.MAX_REFINE : 0); r++) rows.push([r, E.itemMods({ id, slots: tier, refine: r, cards: [], hel }), d.wings ? E.wingFx(r) : {}]);
    const keys = [...new Set(rows.flatMap(([, m, w]) => [...Object.keys(m), ...Object.keys(w)]))];
    const head = keys.map((k) => "<th>" + esc(statName(k)) + "</th>").join("");
    const body = rows.map(([r, m, w]) => "<tr><td>+" + r + "</td>" + keys.map((k) => '<td class="num">' + growthCell(k, m, w) + "</td>").join("") + "</tr>").join("");
    return `<div class="scroll"><table><thead><tr><th>Refine</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  function gradesText(d) {
    if (d.slot === "weapon") return DB.WEAPON_GRADES.slice(1).map((g) => g.name + ": +" + g.dmg * 100 + "% damage (×), " + (g.chance * 100) + "% success").join("<br>");
    const gg = DB.GEAR_GRADES[d.slot];
    if (!gg) return "Not gradable";
    return gg.vals.slice(1).map((v, i) => DB.WEAPON_GRADES[i + 1].name + ": " + gg.keys.map(statLink).join(", ") + " " + val(gg.keys[0], v)).join("<br>");
  }
  function socketText(d, id) {
    if (d.wings) return "2 (MVP cards only)";
    if (E.sockets({ id, slots: 0 }) === 0 && (d.face && d.slot === "low")) return "none";
    if (d.legendary || d.unique) return "0 + up to " + K.SOCKET_MAX_LEGENDARY + " extra (chance " + DB.SOCKET_CHANCE_LEGENDARY.map((c) => c * 100 + "%").join(" / ") + ")";
    return "item slots (0–3) + " + K.SOCKET_MAX_EXTRA + " extra";
  }
  function tierPicker(d, id) {
    if (d.legendary || d.unique || d.wings || d.soul_of || "fixed_slots" in d) return "";
    return "<p>Slots (tier): " + [0, 1, 2, 3].map((t) => '<a href="#/lib/items/' + id + "/" + t + '">' + t + " (×" + DB.ITEM_TIERS[t].mult + ")</a>").join(" · ") + "</p>";
  }
  function itemTopRows(d, id) { // class, weapon kind, element
    const jobs = d.job ? " · " + esc(d.job.join(", ")) : "";
    const kind = E.weaponKind(id), two = E.twoHanded(id) ? " · two-handed (positive mods ×1.5, no shield)" : "";
    return {
      cls: d.class ? kv("Class", link("classes", d.class, name("CLASSES", d.class)) + jobs) : "",
      weapon: d.slot === "weapon" ? kv("Weapon kind", esc(DB.WEAPON_KIND_NAMES[kind] || kind || "—") + two) : "",
      element: d.element ? kv("Element", esc(d.element)) : "",
    };
  }
  function itemFxRows(fx) {
    return (fx.proc ? kv("Proc on attack", procText(fx.proc)) : "") + (fx.proc_hit ? kv("Proc when hit", procText(fx.proc_hit)) : "") + (fx.lg_skill ? kv("Skill boost", skillLink(fx.lg_skill)) : "");
  }
  function itemWhereRows(d) { // soul, drops, awakening
    return {
      soul: d.soul_of ? kv("Soul of", link("items", d.soul_of, name("ITEMS", d.soul_of)) + " — gives its effects/proc while the item itself is not worn (needs rebirth)") : "",
      drops: (d.stage ? kv("Drops in", esc(stageName(d.stage))) : "") + (d.mvp ? kv("Dropped by", esc(name("MONSTERS", d.mvp)) + " (MVP)") : ""),
      wing: d.wings ? kv("Awakening", esc(K.HEL_WINGS_NAME || "Wings of Hel") + ": Hel's Requiem from the Hel Tower, taken to the Valkyrie — base bonuses ×" + K.HEL_WINGS_MULT + " (except " + (DB.HEL_WINGS_KEEP || []).join(", ") + ")") : "",
    };
  }
  const setsRow = (id) => (setOf[id] ? kv("Sets", setOf[id].map((x) => link("sets", x, DB.SETS[x].name)).join(", ")) : "");
  function itemGrowth(d, id, tier) {
    const wingLevels = d.wings ? "<h3>Wing levels (by refine)</h3><table><tbody>" + (DB.WING_LEVELS || []).map((t, i) => "<tr><td>+" + (i + 1) + '</td><td style="text-align:left">' + esc(t) + "</td></tr>").join("") + "</tbody></table>" : "";
    const hel = d.wings ? "<h3>Growth by refine — " + esc(K.HEL_WINGS_NAME || "Wings of Hel") + "</h3>" + growth(id, tier, true) : "";
    const grow = d.mods || d.refine || d.wings ? "<h3>Growth by refine</h3>" + tierPicker(d, id) + growth(id, tier, false) + hel : "";
    return { wingLevels, grow };
  }
  // does an autocast of the skill (a card or other gear) trigger this item's unique / legendary effect? (engine PROC_FX, from the game code)
  function autocastRow(fx) {
    const rows = Object.keys(fx.effects || {}).filter((k) => E.PROC_FX[k]).map((k) => {
      const [on, why] = E.PROC_FX[k], word = { true: '<span class="tag good">yes</span>', false: '<span class="tag bad">no</span>' }[on] || '<span class="tag">n/a</span>';
      return statLink(k) + " " + word + ' <span class="desc">' + esc(why) + "</span>";
    });
    return rows.length ? kv("With autocasts", rows.join("<br>") + '<br><span class="desc">An autocast (a card or another item casting the skill) runs the same cast as yours; worn as a soul it counts the same, but a soul is only on when your class / job could use its item (equipment.gd:466).</span>') : "";
  }
  function itemDetail(id) {
    const d = DB.ITEMS[id];
    const src = d.soul_of ? DB.ITEMS[d.soul_of] : null;
    const tier = +(location.hash.split("/")[4] || (d.legendary || d.unique ? 0 : 3));
    const fx = src || d, top = itemTopRows(d, id), where = itemWhereRows(d), tail = itemGrowth(d, id, tier);
    const refineNote = d.refine ? " · base mods also grow +" + K.REFINE_STAT_STEP * 100 + "%/refine" : "";
    const ib = { ...(d.class ? { class: d.class } : { anyItem: true }), gear: { [d.slot === "acc" ? "acc1" : d.slot]: { id } } };
    return `<h2>${esc(d.name)} ${rarityTag(d, "")} ${buildLink(ib)}</h2><p class="desc">${esc(d.desc || (src && src.desc) || "")}</p>
      <div class="kv"><span>Slot</span><span>${esc(d.slot)}${d.face ? " (face)" : ""}</span>${top.cls}
      ${top.weapon}
      ${top.element}
      <span>Base mods</span><span>${modList(d.mods)}</span><span>Per refine</span><span>${modList(d.refine)}${refineNote}</span>
      <span>Effects</span><span>${modList(fx.effects)}</span>${itemFxRows(fx)}${autocastRow(fx)}
      ${where.soul}
      ${where.drops}
      ${where.wing}
      <span>Sockets</span><span>${socketText(d, id)}</span>
      <span>Grades</span><span>${gradesText(d)}</span>${setsRow(id)}</div>
      ${tail.wingLevels}
      ${tail.grow}${ownRows("ITEMS", src ? d.soul_of : id)}${damageItChanges("ITEMS", src ? d.soul_of : id)}`;
  }
  function monsterDetail(id) {
    const m = DB.MONSTERS[id];
    if (!m) return "<p>Unknown monster.</p>";
    const maps = Object.entries(mobStages[id] || {}).map(([s, role]) => esc(stageName(s)) + ' <span class="desc">(' + esc(role) + ")</span>").join("<br>") || '<span class="desc">not in a map\'s spawn list</span>';
    const copy = [].concat(DB.PLAGIARISM[id] || []).map(skillLink).join(", ");
    return `<h2>${esc(m.name)}</h2><div class="kv">${kv("Kind", mobKind(m))}${kv("Element", esc(DB.MONSTER_ELEMENTS[id] || m.element || "neutral"))}
      ${kv("Base HP / damage / speed", (m.hp ?? "—") + " / " + (m.damage ?? "—") + " / " + (m.speed ?? "—"))}${kv("Maps", maps)}
      ${m.card && DB.CARDS[m.card] ? kv("Card", link("cards", m.card, DB.CARDS[m.card].name)) : ""}${copy ? kv("Plagiarism copies", copy) : ""}
      ${DB.PETS[id] ? kv("Pet", link("pets", id, DB.PETS[id].name)) : ""}</div>`;
  }
  function cardDetail(id) {
    const c = DB.CARDS[id];
    const procs = (c.proc ? kv("Proc on attack", procText(c.proc)) : "") + (c.proc_hit ? kv("Proc when hit", procText(c.proc_hit)) : "");
    const drops = (droppedBy[id] || []).map((m) => link("monsters", m, DB.MONSTERS[m].name)).join(", ") || "—";
    const own = c.proc ? '<p class="desc">A card that auto-casts a skill you also own adds proc chance × ' + K.CARD_OWN_SKILL_DMG + " to that skill's damage multiplier (CARD_OWN_SKILL_DMG).</p>" : "";
    return `<h2>${esc(c.name)}</h2><p class="desc">${esc(c.desc)}</p><div class="kv"><span>Socket in</span><span>${esc(c.type)}${E.isMvpCard(id) ? " · also wings (MVP card)" : ""}</span><span>Mods</span><span>${modList(c.mods)}</span><span>Effects</span><span>${modList(c.effects)}</span>${procs}<span>Dropped by</span><span>${drops}</span>${setsRow(id)}</div>
      ${own}${ownRows("CARDS", id)}${damageItChanges("CARDS", id)}`;
  }
  function statDetail(id) {
    const s = DB.STAT_INFO[id];
    const consts = Object.keys(s.constants || {}).length ? kv("Constants", Object.entries(s.constants).map(([k, v]) => '<span class="pill">' + esc(k) + " = " + esc(v) + "</span>").join(" ")) : "";
    const granted = s.granted_by.map(([t, r]) => { const sec = GRANT_SEC[t]; return sec && DB[t][r] ? link(sec, r, DB[t][r].name) : esc(r); }).join(", ") || "—";
    return `<h2>${esc(s.name)} <span class="tag">${esc(id)}</span></h2><div class="kv"><span>Category</span><span>${esc(s.category)}</span><span>What it does</span><span>${esc(s.desc)}</span><span>Cap / returns</span><span>${esc(s.cap)}</span>${s.ref ? kv("Main formula", esc(s.ref)) : ""}${consts}</div>
      <h3>Granted by (${s.granted_by.length})</h3><p>${granted}</p>
      <h3>Damage rows it changes (measured)</h3><p>${reachOf("key:" + id)}</p>
      <h3>Where the game reads it (${s.n_reads})</h3><p class="desc">${s.reads.map(esc).join(", ")}${s.n_reads > s.reads.length ? ", …" : ""}</p>`;
  }
  const fmtX = (v) => (v >= 1000 ? v.toExponential(2) : +v.toFixed(2));
  // danger scaling (game_data.gd:12386-12487)
  function dangerIntro() {
    const hell = (d) => Math.max(0, d - K.DANGER_HELL_FROM + 1), based = (d) => Math.min(d, K.DANGER_HELL_FROM - 1);
    const hellMult = (e, l, h) => Math.pow(e, Math.min(h, K.HELL_LATE_FROM - 1)) * Math.pow(l, Math.max(0, h - K.HELL_LATE_FROM + 1));
    const curve = (e, l, d) => (hell(d) > 0 ? Math.pow(e, based(d) - 1) : Math.pow(e, Math.min(based(d), K.DANGER_STEEP_FROM) - 1) * Math.pow(l, Math.max(0, based(d) - K.DANGER_STEEP_FROM)));
    const squeeze = (d) => DB.HELL_HP_SQUEEZE[Math.min(Math.max(hell(d), 0), DB.HELL_HP_SQUEEZE.length - 1)];
    const hp = (d, crowd) => (hell(d) >= K.HELL_HP_TRIM_FROM ? K.HELL_HP_TRIM : 1) * K.DANGER_TOUGH_HP * (crowd ? curve(K.DANGER_HP_CROWD, K.DANGER_HP_CROWD_LATE, d) : Math.pow(1.2, based(d) - 1)) * hellMult(K.HELL_HP, K.HELL_HP_LATE, hell(d)) * squeeze(d);
    const dmg = (d, crowd) => K.DANGER_TOUGH_DMG * (crowd ? curve(K.DANGER_DMG_CROWD, K.DANGER_DMG_CROWD_LATE, d) : Math.pow(1.11, based(d) - 1)) * hellMult(K.HELL_DMG, K.HELL_DMG_LATE, hell(d));
    const f = fmtX;
    const rows = []; for (let d = 1; d <= K.DANGER_MAX; d++) rows.push(`<tr><td>${hell(d) ? "Hell " + hell(d) : "Danger " + d}</td><td class="num">×${f(hp(d, true))}</td><td class="num">×${f(hp(d, false))}</td><td class="num">×${f(dmg(d, true))}</td><td class="num">×${f(dmg(d, false))}</td><td class="num">${d <= 3 ? "+" + DB.EARLY_DANGER_DMG[d] * 100 + "% yours" : ""}</td></tr>`);
    return `<details><summary>Danger / Hell scaling of monsters (full ramp)</summary><div class="scroll"><table><thead><tr><th>Level</th><th>Horde HP</th><th>Boss HP</th><th>Horde dmg</th><th>Boss dmg</th><th>Your bonus</th></tr></thead><tbody>${rows.join("")}</tbody></table></div><p class="desc">Hell multipliers ramp in over ${K.HELL_RAMP}s; MVPs get ×${K.MVP_HP_LOW}–${K.MVP_HP_HIGH} more HP before Hell. Monsters have no defence: only HP grows.</p></details>`;
  }
  function potIntro() {
    return `<p class="desc">Each item (not souls) has up to 3 lines. A roll keeps the tier or raises it (${DB.POTENTIAL_UP.map((c, i) => DB.POTENTIAL_TIERS[i].name + "→" + DB.POTENTIAL_TIERS[i + 1].name + " " + c * 100 + "%").join(", ")}); line 1 has the item tier, lines 2–3 have it with ${K.POTENTIAL_SAME * 100}% chance (else one tier lower). A Legendary line is Perfect with ${K.POTENTIAL_PERFECT * 100}% chance; a Tear upgrades a non-perfect Legendary line to Perfect. Two-handed weapons: effect lines ×1.5 (potential.gd, equipment.gd:583).</p>`;
  }
  function towerIntro() {
    return `<p class="desc">Altars and tower blessings are repeatable: the builder asks how many you took.</p><details><summary>Tower first-clear rewards</summary><p class="desc">Endless Tower first clears: ${Object.entries(DB.TOWER_REWARDS).map(([f, r]) => "floor " + f + " " + (r === "legend" ? "+1 legendary slot" : "+" + K.TOWER_POWER * 100 + "% damage and HP")).join(", ")}. Hel Tower first clears: ${Object.entries(DB.HEL_TOWER_REWARDS || {}).map(([f, r]) => "floor " + f + " " + Object.entries(r).map(([k, v]) => v + " " + k).join(" + ")).join(", ")}.</p></details>`;
  }
  function rateCell(c) {
    let style = "";
    if (c >= 1) style = "color:var(--good)";
    else if (c < 0.5) style = "color:var(--bad)";
    return '<td class="num" style="' + style + '">' + Math.round(c * 100) + "%</td>";
  }
  function elemCell(v) {
    let style = "";
    if (v > 1) style = "background:color-mix(in srgb, var(--good) 22%, transparent)";
    else if (v < 1) style = "background:color-mix(in srgb, var(--bad) " + (v <= 0 ? 35 : 18) + "%, transparent)";
    return '<td class="num" style="' + style + '">' + (v <= 0 ? "0" : "×" + v) + "</td>";
  }
  function refineIntro() {
    const rr = Object.entries(DB.REFINE_RATES).map(([k, t]) => "<tr><td>" + (k === "armor" ? "Armor" : "Weapon Lv" + k.slice(1)) + "</td>" + t.map(rateCell).join("") + "</tr>").join("");
    const gradeHead = Object.keys(DB.GEAR_GRADES).map((k) => "<th>" + k + ": " + DB.GEAR_GRADES[k].keys.map(statName).join("/") + "</th>").join("");
    const gradeRows = DB.WEAPON_GRADES.slice(1).map((g, i) => "<tr><td>" + g.name + '</td><td class="num">+' + g.dmg * 100 + "%</td>" + Object.values(DB.GEAR_GRADES).map((gg) => '<td class="num">' + +(gg.vals[i + 1] * 100).toFixed(1) + "%</td>").join("") + '<td class="num">' + DB.HARMONY_SHARE[i + 1] * 100 + '%</td><td class="num">' + g.chance * 100 + "%</td></tr>").join("");
    return `<h3>Refine</h3><p class="desc">Max +${K.MAX_REFINE}. Every refine level multiplies the item's positive base mods by (1 + ${K.REFINE_STAT_STEP} × refine) (crit damage at 1/3 speed) and adds its "per refine" mods. Weapons past their safe level get +${K.REFINE_OVER_DMG * 100}% damage per level (REFINE_OVER_DMG). Slot tier multiplies base mods: ${DB.ITEM_TIERS.map((t, i) => i + " slots ×" + t.mult).join(", ")}.</p>
      <div class="scroll"><table class="elem"><thead><tr><th class="corner">Item ↓ · step →</th>${DB.REFINE_RATES.armor.map((_, i) => "<th>+" + i + "→" + (i + 1) + "</th>").join("")}</tr></thead><tbody>${rr}</tbody></table></div><p class="desc">Success chance of each refine step (green = safe, red = under 50%).</p>
      <h3>Grade</h3><div class="scroll"><table class="elem"><thead><tr><th class="corner">Grade</th><th>Weapon dmg (×)</th>${gradeHead}<th>Harmony share</th><th>Success</th></tr></thead><tbody>${gradeRows}</tbody></table></div>
      <p class="desc">Weapon grade multiplies all damage (grade_mult). Harmony: with ≥${K.HARMONY_MIN_PIECES} graded pieces among ${DB.HARMONY_SLOTS.join(", ")}, harmony level = lowest grade and every graded piece adds its grade bonus × the share again. Failed grades build pity (max ${K.GRADE_PITY_MAX}).</p>
      <h3>Sockets</h3><p class="desc">Normal items roll 0–3 slots (weights ${DB.SLOT_WEIGHTS.join("/")}) and can get ${K.SOCKET_MAX_EXTRA} extra socket (chance by rank ${DB.SOCKET_CHANCE.map((c) => c * 100 + "%").join(" / ")}, cost ${DB.SOCKET_COST.join(" / ")} zeny). Legendary/unique items have 0 slots and up to ${K.SOCKET_MAX_LEGENDARY} extra (chance ${DB.SOCKET_CHANCE_LEGENDARY.map((c) => c * 100 + "%").join(" / ")}, cost ${DB.SOCKET_COST_LEGENDARY.join(" / ")} + enriched ore). Low face and souls: no sockets. Wings: MVP cards only (2 shown in game). Mid face takes headgear cards.</p>`;
  }
  function elementIntro() {
    const head = DB.ELEMENT_ORDER.map((e) => "<th>" + e + "</th>").join("");
    const body = DB.ELEMENT_ORDER.map((a) => "<tr><td><b>" + a + "</b></td>" + DB.ELEMENT_TABLE[a].map(elemCell).join("") + "</tr>").join("");
    return `<p class="desc"><b>Rows = the element of your hit</b> (skill or weapon). <b>Columns = the monster's element.</b> Each cell is the damage multiplier. Green = you deal more, red = you deal less, 0 = immune.</p>
      <div class="scroll"><table class="elem"><thead><tr><th class="corner">Your hit ↓ · Monster →</th>${head}</tr></thead><tbody>${body}</tbody></table></div>
      <p class="desc">Floor ×${K.MIN_ELEMENT_MULT}. A Frozen monster counts as <b>water</b> and a Stone-cursed one as <b>earth</b> (enemy.gd:501), and both take at least ×${K.STATUS_SHATTER}. Elemental reactions: Frozen + wind and Stone + fire hit as a combo (STATUS_COMBO). Spider Web: ${DB.WEB_ELEMENTS.join("/")} ×${K.WEB_FIRE}. weak_bonus applies when the multiplier is above 1.</p>`;
  }

  // ---------- render ----------
  const state = { q: "", f: {}, sort: {} };
  function plain(h) { // the text of an HTML cell (tags dropped), for sorting
    const str = String(h ?? "");
    let out = "", i = 0;
    while (i < str.length) {
      const lt = str.indexOf("<", i), gt = lt < 0 ? -1 : str.indexOf(">", lt);
      if (gt < 0) { out += str.slice(i); break; }
      out += str.slice(i, lt); i = gt + 1;
    }
    return out.trim();
  }
  const numKey = (n) => (isNaN(n) ? -Infinity : n);
  function sortRows(S, so, rows) {
    const fn = S.cols[so.i][1];
    const keyed = rows.map((r) => { const t = plain(fn(r[0], r[1])); const n = parseFloat(t.replace(/^[^\d+-]*/, "")); return [r, t, n]; });
    const numeric = keyed.filter(([, t]) => t).every(([, , n]) => !isNaN(n));
    const dir = so.desc ? -1 : 1;
    keyed.sort((a, b) => (numeric ? numKey(a[2]) - numKey(b[2]) : a[1].localeCompare(b[1])) * dir);
    return keyed.map(([r]) => r);
  }
  function headCell(so, h, i) {
    let cls = "";
    if (so && so.i === i) cls = "sorted" + (so.desc ? " desc" : "");
    return '<th data-lsort="' + i + '" title="Sort" class="' + cls + '">' + h + "</th>";
  }
  function table(S, sec, rows0) {
    const so = state.sort[sec], rows = so ? sortRows(S, so, rows0) : rows0;
    const head = S.cols.map(([h], i) => headCell(so, h, i)).join("");
    const body = rows.map(([rid, r]) => "<tr>" + S.cols.map(([, fn]) => "<td>" + (fn(rid, r) ?? "") + "</td>").join("") + "</tr>").join("") || '<tr><td colspan="' + S.cols.length + '" class="desc">Nothing matches.</td></tr>';
    return `<div class="scroll"><table class="lib"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  function filterSelect(S, sec, fk, label, fn) {
    const vals = [...new Set(S.rows().flatMap(([rid, r]) => [].concat(fn(r, rid)).map(String)))].filter(Boolean).sort();
    const opts = vals.map((v) => "<option" + (state.f[sec + fk] === v ? " selected" : "") + ">" + esc(v) + "</option>").join("");
    return `<span class="lf"><label>${label}</label><select data-lf="${sec + fk}"><option value="">any</option>${opts}</select></span>`;
  }
  function filteredRows(S, sec) {
    let rows = S.rows();
    const q = state.q.toLowerCase();
    if (q) rows = rows.filter(([rid, r]) => (rid + " " + JSON.stringify(r)).toLowerCase().includes(q));
    for (const [fk, [, fn]] of Object.entries(S.filters || {})) { const want = state.f[sec + fk]; if (want) rows = rows.filter(([rid, r]) => [].concat(fn(r, rid)).map(String).includes(want)); }
    return rows;
  }
  function groupedList(S, sec, rows) {
    let fam = "";
    return S.groups(rows).filter((g) => g.rows.length).map((g) => { const head = g.family === fam ? "" : '<h3 class="grp">' + esc(g.family) + "</h3>"; fam = g.family; return `${head}<h4>${g.title} <span class="tag">${g.rows.length}</span></h4>${table(S, sec, g.rows)}`; }).join("");
  }
  function listBody(S, sec) {
    const rows = filteredRows(S, sec);
    const filters = Object.entries(S.filters || {}).map(([fk, [label, fn]]) => filterSelect(S, sec, fk, label, fn)).join(" ");
    const intro = S.intro ? S.intro() : "";
    if (!S.cols) return intro;
    const list = S.groups && !state.sort[sec] ? groupedList(S, sec, rows) : table(S, sec, rows);
    const sortHint = state.sort[sec] ? '<a href="#" data-lunsort="1">grouped view</a>' : "click a column to sort (flat list)";
    const grouped = S.groups ? '<span class="desc">' + sortHint + "</span>" : "";
    return intro + `<div class="row"><span class="lf grow"><label>Search</label><input id="lq" placeholder="Search ${S.title.toLowerCase()}…" value="${esc(state.q)}"></span> ${filters} <span class="tag">${rows.length}</span>${grouped}</div>${list}`;
  }
  function render(sec0, id) {
    const S = SECTIONS[sec0] || SECTIONS.classes;
    const sec = SECTIONS[sec0] ? sec0 : "classes";
    const nav = Object.entries(SECTIONS).map(([k, v]) => '<a href="#/lib/' + k + '" class="' + (k === sec ? "on" : "") + '">' + v.title + "</a>").join("");
    const body = id && S.detail ? `<p><a href="#/lib/${sec}">← ${S.title}</a></p>` + S.detail(decodeURIComponent(id)) : listBody(S, sec);
    document.getElementById("library").innerHTML = `<nav class="libnav">${nav}</nav><section class="libbody">${body}</section>`;
  }
  window.Library = { render, knownTypes: () => Object.keys(TYPE_LABEL), typeLabel: (t) => TYPE_LABEL[t] || t };
  const rerender = () => { const p = location.hash.split("/"); render(p[2], p[3]); };
  document.addEventListener("input", (e) => { if (e.target.id === "lq") { state.q = e.target.value; rerender(); const i = document.getElementById("lq"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } });
  document.addEventListener("change", (e) => { if (e.target.dataset.lf != null) { state.f[e.target.dataset.lf] = e.target.value; rerender(); } });
  document.addEventListener("click", (e) => {
    const sec = location.hash.split("/")[2];
    const th = e.target.closest("th[data-lsort]");
    if (th && e.target.closest("#library")) { const i = +th.dataset.lsort, so = state.sort[sec]; state.sort[sec] = so && so.i === i ? { i, desc: !so.desc } : { i, desc: false }; rerender(); }
    else if (e.target.dataset.lunsort) { e.preventDefault(); delete state.sort[sec]; rerender(); }
  });
})();
