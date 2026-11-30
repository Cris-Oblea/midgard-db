// Midgard Survivors damage engine — a line-by-line port of the game's GDScript formulas (v0.2.14).
// Every function names the source it mirrors (midgard-db/src/0.2.14/scripts/...). No UI code here.
// Works in the browser (window.Engine) and in Node (module.exports) for tests.
(function (root) {
  "use strict";
  const STATS = ["str", "agi", "vit", "int", "dex", "luk"];
  const num = (v) => (typeof v === "number" && isFinite(v) ? v : 0);
  const pctOf = (x) => (x * 100).toFixed(0) + "%";
  const pct = (x) => (x * 100).toFixed(1) + "%";
  const killsPerSec = (sh) => Math.max(0, num((sh.b.engine || {}).kills_per_sec)); // run state: monsters you kill per second
  const asRow = (group) => (x) => ({ group, name: x.name, hit: x.hit, hits: 1, every: isFinite(x.every) ? x.every : null, dps: x.dps, note: x.note || "" });
  function petShape(ps, many) {
    if (ps.kind === "nova") return `hits everything within ${ps.radius} m × area`;
    return many ? ps.count + " strikes on different monsters (one on a lone target)" : "1 strike";
  }
  const stripNumbers = (n) => String(n).split(" ").filter((w) => !/^\(?[×x]?[\d.]+%?\)?$/.test(w) && !/^Lv\d+$/.test(w)).join(" "); // a row name without its numbers (levels, counts)
  const perSec = (rate, gap) => rate / (1 + rate * gap); // random events with a dead time after each one
  function crowdOf(sh) {
    const g = sh.b.engine || {}, n = Math.max(1, Math.floor(num(g.crowd_n)));
    return { n, r: num(g.crowd_r) > 0 ? num(g.crowd_r) : 0.5 * Math.sqrt(n / 0.9), edge: g.crowd_at === "edge" };
  }
  // the share of a disk of radius G covered by a disk of radius R whose centre is d away (circle-circle lens area / π G²)
  function lensShare(R, G, d) {
    if (R <= 0) return 0;
    if (d + G <= R) return 1;
    if (d >= R + G) return 0;
    if (d + R <= G) return (R * R) / (G * G);
    const a = R * R * Math.acos((d * d + R * R - G * G) / (2 * d * R)), b = G * G * Math.acos((d * d + G * G - R * R) / (2 * d * G));
    const c = 0.5 * Math.sqrt(Math.max(0, (-d + R + G) * (d + R - G) * (d - R + G) * (d + R + G)));
    return (a + b - c) / (Math.PI * G * G);
  }
  function aoeCount(q, count, per, magic) { const k = q.pick(count), total = k * per; return magic ? Math.min(q.n, total) : total; }
  function dropShare(q, A, h) { return Math.min(q.n, Math.max(1, q.n * Math.min(1, (h * h) / Math.max(h * h, A * A)))); }
  function rayHit(q) { // a 1 m wide ray from you meets one of the others (inside: any direction; edge: the half toward the group)
    if (q.n <= 1) return 0;
    const p = Math.min(1, (q.n - 1) * (q.R * 1) / (Math.PI * q.R * q.R));
    return q.edge ? 0.5 * p : p;
  }
  const smiteOn = (sh, skill) => skill === "heal" && sh.effects.lg_heal != null; // a Heal autocast smites with Quadrille (skills.gd:612)
  // Berserk frenzy (lord_knight.gd:588 berserk_tick): a monster within BERSERK_RANGE sets lk_frenzy for BERSERK_HOLD s; input "frenzy" (default on)
  const frenzyOn = (x) => num(x.effects.berserk_aspd) > 0 && (x.b.engine || {}).frenzy !== false;
  function palWeights(S, base) { // paladin.gd:89 v2_weights: Shield Boomerang STR + HP; Grand / Holy Cross the higher of INT / STR, + HP
    if (base === "shield_boomerang" || S.int <= S.str) return { str: 0.5, hp: 1 };
    return { int: 0.5, hp: 1 };
  }
  function firstPass(ch) { // the chance that each one is the first to pass, over every order (kicks.shuffle())
    const out = ch.map(() => 0);
    const walk = (left, q) => { for (const i of left) { const w = q / left.length; out[i] += w * ch[i]; walk(left.filter((j) => j !== i), w * (1 - ch[i])); } };
    walk(ch.map((_, i) => i), 1);
    return out;
  }
  function dotDps(d, rate, burnK) {
    const chance = Math.min(1, num(d.chance));
    if (d.perSec) return d.total; // poison: already per second at its stacks
    if (!(rate > 0) || !(d.over > 0)) return null;
    if (d.kind.startsWith("Burn")) return d.total * rate * chance * burnK(rate * chance); // dots.gd:111 every ignition adds to the pool, all of it is paid; × heat × crowd
    return d.total * rate * chance;
  }
  function dotRowsOf(label, list, rate, burnK) { // rate = applications per second
    return list.map((d) => {
      const chance = Math.min(1, num(d.chance)), on = rate > 0 && chance > 0;
      const what = d.perSec ? "per second" : "total per application over " + d.over + " s";
      return { group: "DoT", name: d.kind + " from " + label, hit: d.total, hits: 1, every: on ? 1 / (rate * chance) : null, dps: dotDps(d, rate, burnK),
        note: what + (d.kind.startsWith("Burn") ? "; ignitions pile into the pool and heat up (+" + (burnK.heatPct || 0) + "% avg over the fight)" : "") };
    });
  }
  function binomMinMean(n, p, cap) { // E[min(cap, X)], X ~ Binomial(n, p)
    let pk = Math.pow(1 - p, n), e = 0;
    for (let k = 0; k <= n; k++) {
      e += Math.min(cap, k) * pk;
      pk = p < 1 ? pk * (n - k) / (k + 1) * p / (1 - p) : 0;
    }
    return p >= 1 ? Math.min(cap, n) : e;
  }
  function squareShare(rr, h) { // share of a square (half-side h) covered by a centred circle of radius rr: πr² minus the four segments past the sides
    if (rr <= h) return Math.PI * rr * rr / (4 * h * h);
    if (rr >= h * Math.SQRT2) return 1;
    const seg = rr * rr * Math.acos(h / rr) - h * Math.sqrt(rr * rr - h * h);
    return (Math.PI * rr * rr - 4 * seg) / (4 * h * h);
  }
  function dropHits(n, area, reach) { // drops uniform in a square of half-side area around the target
    const p = squareShare(reach, area);
    return { count: n * p, note: n + " drops, " + pctOf(p) + " land within " + reach.toFixed(2) + " m of it" };
  }
  function twoHandRow(sh, ba) { // lord_knight.gd:547 two_hand_swing: once per melee swing, basic_atk × power × th_share, its own tag
    if (ba.ranged || !(num(sh.effects.th_share) > 0)) return null;
    const hit = ba.per * ba.hitPower * num(sh.effects.th_share) * ba.crit;
    return { group: "Basic", name: "Two-Hand Mastery swing", element: ba.element, hit, hits: 1, every: 1 / ba.swingsPerSec, dps: hit * ba.swingsPerSec, note: "own bar in game (two_hand_mastery), once per swing" };
  }
  const danceBook = (b) => (b.book ? b.book === "dance" : !!b.female); // player.gd:5698 book_for_job
  const isSummonSkill = (s) => s.type === "summon" || (s.type === "doram" && ["picky", "tarou"].includes(s.doram));
  const DOUBLE_MAX = 9; // player.gd:3516 DOUBLE_MAX_HITS
  // double_hits (player.gd:3517): floor(c) + 1 with the remainder; Sucsamad (lg_chain_double) chains +1 while < 9 with chance p
  function doubleHits(fx) {
    const c = Math.max(0, num(fx.double)), top = DOUBLE_MAX, p = num(fx.lg_chain_double), n = Math.floor(c), f = c - n;
    const chained = (n0) => { let e = Math.min(n0, top); if (n0 > 0 && p > 0) for (let k = 1; n0 + k <= top; k++) e += Math.pow(p, k); return e; };
    return (1 - f) * chained(n) + f * chained(n + 1);
  }

  const pctS = (v) => (v * 100).toFixed(1) + "%";
  const slotName = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const baseSkill = (id) => id.replace(/_x$/, "");
  const soulOf = (id) => baseSkill(id).startsWith("soul_strike");
  function comboKind(a, b) { // main.gd:11179
    const pair = [a, b];
    if (pair.includes("earth")) { if (pair.includes("fire")) return "lava"; return pair.includes("water") ? "mud" : "sand"; }
    if (pair.includes("water") && pair.includes("fire")) return "vapor";
    return pair.includes("water") ? "conduct" : "blaze";
  }
  function rng(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
  const aspdKeep = (cut) => (cut <= 0.8 ? 1 - cut : 0.2 / (1 + 5 * (cut - 0.8))); // player.gd:3094-3141
  const credit = (tab, k, s, v) => { if (!tab[k]) tab[k] = {}; tab[k][s] = num(tab[k][s]) + v; };
  const mAll = (x, obj, label, scale = 1) => { for (const [k, v] of Object.entries(obj || {})) x.M(k, v * scale, label); };
  const fAll = (x, obj, label, scale = 1) => { for (const [k, v] of Object.entries(obj || {})) x.F(k, v * scale, label); };
  const capStatus = (over, word) => (over ? word : "ok");
  const ailments = (t) => (t.poison_stacks > 0 ? 1 : 0) + (t.burning ? 1 : 0) + (t.bleeding ? 1 : 0);
  function tmAfterCrit(c) { // main.gd:6915-6927: Provoke / mark vuln (the higher one), Lex Aeterna on the next skill hit
    const { t, mul, d, src } = c;
    const vuln = Math.max(t.provoke ? d.provoke : 0, t.mark ? d.mark : 0);
    if (vuln > 0) mul(t.provoke && d.provoke >= d.mark ? "Provoke" : "Eswoo mark", 1 + vuln, false);
    if (t.lex && d.lex > 1 && src === "skill") mul("Lex Aeterna (next skill hit)", d.lex, false);
  }
  function wingFx(r) { // game_data.gd:8637
    const fx = {};
    const cap = (r >= 1 ? 2 : 0) + (r >= 4 ? 2 : 0) + (r >= 10 ? 5 : 0);
    if (cap > 0) fx.wing_stat_cap = cap;
    if (r >= 2) fx.wing_stun = 1;
    if (r >= 3) fx.wing_card = r >= 8 ? 0.3 : 0.15;
    if (r >= 5) fx.wing_ymir = 0.5;
    if (r >= 6) fx.wing_break_cd = 0.3;
    if (r >= 7) fx.wing_fill = 0.25;
    if (r >= 9) fx.wing_broken = 0.2;
    return fx;
  }
  const homunMutated = (b) => num((b.skills || {}).call_homunculus_x) > 0; // player.gd:3076
  const fmtN = (x) => Math.round(x).toLocaleString("en-US");
  const add = (o, k, v) => { o[k] = num(o[k]) + v; };

  function make(DB) {
    const K = DB.K, KP = DB.KP || {};
    function skillOfTag(tag) { // game_data.gd:13846 skill_of_tag
      if (DB.SKILLS[tag]) return tag;
      if (tag.startsWith("homun_")) return "call_homunculus";
      let tt = tag.split("@")[0];
      if (tt.includes(":")) tt = tt.split(":").pop();
      return DB.SKILLS[tt] ? tt : "";
    }

    // ---------- GameData helpers (autoload/game_data.gd) ----------
    const skillCap = (id) => (DB.SKILLS[id].evolved ? 1 : K.MAX_SKILL_LEVEL);
    function overlevelSteps(over, full = K.OVERLEVEL_FULL, half = K.OVERLEVEL_HALF) {
      if (over <= full) return over;
      if (over <= half) return full + (over - full) * 0.5;
      return full + (half - full) * 0.5 + (over - half) * 0.25;
    }
    function overMult(s, field, over) {
      if (field === "damage") return 1 + (s.over_dmg_step ?? s.over_step ?? K.OVERLEVEL_STEP) * K.OVERLEVEL_DMG_K * overlevelSteps(over);
      return 1 + (s.over_step ?? K.OVERLEVEL_STEP) * K.OVERLEVEL_BUFF_K * overlevelSteps(over);
    }
    function skillValue(id, field, level) { // game_data.gd:14095
      const s = DB.SKILLS[id];
      const per = s.per_level || {};
      const top = skillCap(id);
      let value = num(s[field]) + num(per[field]) * (Math.min(level, top) - 1);
      if (level > top && s.over_add && field in s.over_add) return value + s.over_add[field] * (level - top);
      if (level > top && (s.over_never || []).includes(field)) return value;
      if (level > top && (DB.OVERLEVEL_FIELDS.includes(field) || (s.bonus || []).includes(field)) && !DB.OVERLEVEL_NEVER.includes(field))
        value *= overMult(s, field, level - top);
      else if (level > top && DB.OVERLEVEL_SHRINK.includes(field))
        value /= 1 + K.OVERLEVEL_STEP * overlevelSteps(level - top);
      return value;
    }
    const skillDmgAmp = (sd) => (sd <= 0 ? Math.max(0.1, 1 + sd) : 1 + Math.min(sd, K.SKILL_DMG_FULL) + Math.max(0, sd - K.SKILL_DMG_FULL) * K.SKILL_DMG_MULT);
    const softHaste = (h) => h / (1 + Math.max(0, h) / K.HASTE_SOFT);
    function elementMult(atk, def) {
      const row = DB.ELEMENT_TABLE[atk] || DB.ELEMENT_TABLE.neutral;
      return Math.max(K.MIN_ELEMENT_MULT, row[Math.max(0, DB.ELEMENT_ORDER.indexOf(def))]);
    }
    // game_data.gd:1161 sn_pool: the Super Novice learns the skills (or passives) of every SN_CLASSES class
    const snPool = (passive) => [...new Set(DB.SN_CLASSES.flatMap((c) => (DB.CLASSES[c] || {})[passive ? "passives" : "skills"] || []))].filter((id) => DB.SKILLS[id]);
    const skillStats = (id) => DB.SKILL_SCALE[id.replace(/_x$/, "")] || (DB.SKILLS[id] && DB.SKILLS[id].magic ? DB._SCALE_MAGIC : DB._SCALE_PHYS);
    function weaponKind(id) { // game_data.gd:7538 weapon_kind
      if (DB.WEAPON_KINDS[id]) return DB.WEAPON_KINDS[id];
      const d = DB.ITEMS[id] || {};
      if (d.weapon_type === "katar") return "katar";
      if (id.startsWith("huuma")) return "huuma";
      return d.class === "gunslinger" ? "gun" : "";
    }
    const mvpCards = new Set(Object.values(DB.MONSTERS).filter((m) => m.mvp && m.card).map((m) => m.card));
    const isMvpCard = (c) => mvpCards.has(c);
    const cardMerges = (id) => { const s = DB.SKILLS[id] || {}; return s.damage != null && !(DB.CARD_SKILL_CAST || []).includes(id) && !["heal", "shield", "buff", "summon"].includes(s.type); };
    const MODELLED_POWERS = ["kafra_emperium", "gospel", "heat_barrel", "critical_explosion", "over_thrust_x", "temper_fire", "temper_water", "temper_wind", "temper_earth"]; // powers with no stat mods the sheet still models
    const POWER_TABLES = ["HEXES", "PET_POWERS", "SKILL_POWERS", "POWER_DROPS", "LEGEND_POWERS"];
    const powerDef = (id) => { for (const t of POWER_TABLES) if ((DB[t] || {})[id]) return DB[t][id]; return null; }; // game_data.gd:11235 power_def
    const MELEE_TYPES = ["melee_arc", "aoe_self", "backstab", "asura"]; // skills.gd:36
    function traitFx(id, tier) {
      const out = {};
      const d = DB.PURPLE_TRAITS[id] || {};
      for (const f in d.fx || {}) { const v = d.fx[f][Math.min(3, Math.max(1, tier)) - 1]; if (v > 0) out[f] = v; }
      return out;
    }
    // player.gd:5698 book_for_job: the chosen book, else dances for a female hero; :5640 performer only for Bard / Clown
    function performer(b) { const j = jobOf(b).id || ""; if (j !== "bard" && j !== "clown") return ""; return danceBook(b) ? "dance" : "song"; }
    function jobOf(b) { // player.gd next_job
      const c = DB.CLASSES[b.class];
      if (!b.job || b.level < K.JOB_CHANGE_LEVEL) return {};
      const path = b.job === "alt" ? c.job2_alt : c.job2;
      if (!path) return {};
      const job = { ...path };
      if (b.reborn && path.trans) Object.assign(job, path.trans);
      delete job.trans;
      // player.gd:943-949: the dance book swaps a Bard / Clown skill list (Dancer / Gypsy), a female hero swaps skills_f (Oboro)
      if (job.skills_dance && danceBook(b)) job.skills = job.skills_dance;
      delete job.skills_dance;
      if (b.female && job.skills_f) job.skills = job.skills_f;
      delete job.skills_f;
      if (b.female && job.name_f) job.name = job.name_f; // menus.gd:2092
      return job;
    }

    // ---------- Equipment (core/equipment.gd) ----------
    const itemDef = (it) => DB.ITEMS[it.id] || {};
    const cardsOf = (it) => ((it && it.cards) || []).filter((c) => DB.CARDS[c]); // empty sockets are ""
    const isSoul = (it) => "soul_of" in itemDef(it);
    const isFace = (it) => !!itemDef(it).face;
    // can_wear (equipment.gd:919): only weapons (weapon_allowed) and shields (usable_shield, :917) are checked; every other slot takes any item
    function canWear(b, id) {
      const d = DB.ITEMS[id] || {}, jobId = jobOf(b).id || "";
      if (d.slot === "weapon") return weaponAllowed(b.class, jobId, id) && (!d.book || d.book === performer(b)); // equipment.gd:898
      if (d.slot !== "shield") return true;
      const w = b.gear && b.gear.weapon;
      return (DB.SHIELD_CLASSES.includes(b.class) || DB.SHIELD_JOBS.includes(jobId)) && !DB.SHIELD_NO_JOBS.includes(jobId)
        && !(w && (weaponKind(w.id) === "katar" || twoHands(w))); // no shield with a katar or both hands busy
    }
    // weapon_allowed (game_data.gd:7564): the item's job list first, then its class / also_class, else the job's (or class's) weapon kinds
    function weaponAllowed(cls, jobId, id) {
      const d = DB.ITEMS[id] || {};
      if (d.job && !d.job.includes(jobId)) return false;
      if ((d.not_job || []).includes(jobId)) return false;
      if ((d.class || "") === cls || (d.also_class || []).includes(cls)) return true;
      const who = jobId && DB.JOB_WEAPON_KINDS[jobId] ? jobId : cls;
      return (DB.JOB_WEAPON_KINDS[who] || []).includes(weaponKind(id));
    }
    const shieldRank = (it) => (itemDef(it).legendary ? 4 : num(itemDef(it).rank || 1)); // equipment.gd:1071
    const slotless = (it) => (isFace(it) && itemDef(it).slot === "low") || isSoul(it);
    const twoHanded = (id) => DB.TWO_HANDED_KINDS.includes(weaponKind(id)) || !!(DB.ITEMS[id] || {}).two_hand; // game_data.gd:7517 two_handed (+ the two_hand flag, 0.2.15)
    const twoHands = (it) => itemDef(it).slot === "weapon" && twoHanded(it.id);
    function weaponLevel(it) {
      const d = itemDef(it);
      if ("wlv" in d) return d.wlv;
      if (d.legendary) return 4;
      if ((d.rank || 1) <= 1) { const first = Object.entries(DB.ITEMS).find(([, o]) => o.slot === "weapon" && (o.class || "") === (d.class || "")); return first && first[0] === it.id ? 1 : 2; }
      return Math.min(4, (d.rank || 1) + 1);
    }
    function refineSafe(it) {
      const t = DB.REFINE_RATES[itemDef(it).slot === "weapon" ? "w" + weaponLevel(it) : "armor"];
      let s = 0; while (s < t.length && t[s] >= 1) s++;
      return s;
    }
    function sockets(it) { // equipment.gd:506 — wings: code adds +1 at refine 5, the game shows 2 -> 2 (user's observation)
      if (slotless(it)) return 0;
      if (itemDef(it).wings) return 2;
      return (it.slots || 0) + (it.extra_slots || 0);
    }
    function potValue(k, t, perfect) {
      const vals = DB.POTENTIAL_LINES[k].vals;
      let i = Math.min(Math.max(t, 1), DB.POTENTIAL_TIERS.length) - 1;
      if (i >= DB.POTENTIAL_TIERS.length - 1 && perfect) i += 1;
      return vals[Math.min(i, vals.length - 1)];
    }
    const potLines = (it) => ((it.pot && it.pot.lines) || []).filter((l) => l && DB.POTENTIAL_LINES[l.k]).slice(0, 3);
    function baseMods(it, r) { // _base_mods (equipment.gd:619)
      const out = {}, d = itemDef(it);
      const mult = DB.ITEM_TIERS[Math.min(3, Math.max(0, it.slots || 0))].mult;
      const grow = d.refine ? 1 + K.REFINE_STAT_STEP * r : 1;
      for (const k in d.mods || {}) {
        let v = d.mods[k] * mult;
        if (it.hel && d.wings && v > 0 && !(DB.HEL_WINGS_KEEP || []).includes(k)) v *= K.HEL_WINGS_MULT;
        let g = grow;
        if (k in DB.REFINE_SLOW_GROWTH && d.refine) g = 1 + K.REFINE_STAT_STEP * DB.REFINE_SLOW_GROWTH[k] * r;
        add(out, k, v > 0 ? v * g : v);
      }
      for (const k in d.refine || {}) add(out, k, d.refine[k] * r);
      const over = r - refineSafe(it);
      if (d.slot === "weapon" && over > 0) add(out, "dmg", K.REFINE_OVER_DMG * over);
      return out;
    }
    function cardK(it) { return 1 + (itemDef(it).wings ? num(wingFx(it.refine || 0).wing_card) : 0); }
    function gradeMods(it, out) { // weapon grade multiplier or gear grade keys
      const g = it.grade || 0, slot = itemDef(it).slot;
      if (!(g > 0)) return;
      if (slot === "weapon") add(out, "grade_mult", DB.WEAPON_GRADES[g].dmg);
      else if (DB.GEAR_GRADES[slot]) for (const k of DB.GEAR_GRADES[slot].keys) add(out, k, DB.GEAR_GRADES[slot].vals[g]);
    }
    function potentialMods(it, out) { for (const l of potLines(it)) { const d = DB.POTENTIAL_LINES[l.k]; if (d.mod) add(out, d.mod, potValue(l.k, l.t, l.p)); } }
    function cardMods(it, out) { for (const c of cardsOf(it)) for (const [k, v] of Object.entries(DB.CARDS[c].mods || {})) add(out, k, v > 0 ? v * cardK(it) : v); }
    function itemMods(it, withCards = true) { // item_mods (equipment.gd:583)
      const out = baseMods(it, it.refine || 0);
      potentialMods(it, out);
      if (twoHands(it)) for (const k in out) if (out[k] > 0) out[k] *= 1 + K.TWO_HANDED_BONUS;
      gradeMods(it, out);
      if (withCards) cardMods(it, out);
      return out;
    }
    // soul_active (equipment.gd:466): souls open after rebirth or for no_rebirth classes (player.gd:653), off while the
    // source item is worn, and only when the source fits this class/job (a weapon: usable here or on this class's line)
    function soulActive(b, it) {
      const src = itemDef(it).soul_of, u = DB.ITEMS[src] || {}, cls = b.class, jobId = jobOf(b).id || "";
      if (!(b.reborn || (DB.CLASSES[cls] || {}).no_rebirth)) return false;
      if (Object.values(b.gear || {}).some((o) => o && o.id === src)) return false;
      const lineJobs = ["job2", "job2_alt"].flatMap((k) => { const j = (DB.CLASSES[cls] || {})[k]; return j ? [j.id, (j.trans || {}).id].filter(Boolean) : []; });
      if (u.slot === "weapon") return weaponAllowed(cls, jobId, src) || (jobId === "" && !u.book && (weaponAllowed(cls, "", src) || lineJobs.some((j) => weaponAllowed(cls, j, src))));
      if (u.class && u.class !== cls && !(u.also_class || []).includes(cls)) return false;
      if (!u.job || u.job.includes(jobId)) return true;
      return jobId === "" && lineJobs.some((j) => u.job.includes(j));
    }
    function itemEffects(it, b) { // effects() per item (equipment.gd:1144)
      const d = itemDef(it);
      let fx = {};
      if (isSoul(it)) fx = soulActive(b, it) ? { ...((DB.ITEMS[d.soul_of] || {}).effects || {}) } : {};
      else fx = { ...(d.effects || {}) };
      if (d.wings) for (const [k, v] of Object.entries(wingFx(it.refine || 0))) add(fx, k, v);
      if (it.trait) for (const [k, v] of Object.entries(traitFx(it.trait, it.slots || 0))) // trait_tier = clamp(slots, 1, 3) (equipment.gd:870)
        add(fx, k, v);
      const pk = twoHands(it) ? 1 + K.TWO_HANDED_BONUS : 1;
      for (const l of potLines(it)) for (const e of DB.POTENTIAL_LINES[l.k].fx || []) add(fx, e, potValue(l.k, l.t, l.p) * pk);
      return fx;
    }
    function harmonyLevel(gear) { // harmony_of (equipment.gd:300): the lowest grade over enough graded armour pieces
      let n = 0, low = 99;
      for (const k of DB.HARMONY_SLOTS) {
        const it = gear[k], kind = it && DB.ITEMS[it.id] && !isFace(it) ? itemDef(it).slot : "";
        if (!kind || kind === "weapon" || !DB.GEAR_GRADES[kind]) continue;
        n++; low = Math.min(low, it.grade || 0);
      }
      return n >= K.HARMONY_MIN_PIECES && low < 99 ? low : 0;
    }
    function harmony(gear) { // harmony_of + harmony_mods (equipment.gd:300-349)
      const level = harmonyLevel(gear), out = {};
      if (level <= 0) return { level, mods: out };
      const share = DB.HARMONY_SHARE[Math.min(level, DB.HARMONY_SHARE.length - 1)];
      for (const k of DB.HARMONY_SLOTS) {
        const it = gear[k], gg = it && it.grade > 0 && !isFace(it) ? DB.GEAR_GRADES[itemDef(it).slot] : null;
        if (gg) for (const key of gg.keys) add(out, key, gg.vals[it.grade] * share);
      }
      return { level, mods: out };
    }
    function activeSets(gear, cards) { // active_sets (equipment.gd:1173)
      const has = (id) => Object.values(gear).some((it) => it && it.id === id);
      const out = [];
      for (const [id, st] of Object.entries(DB.SETS)) {
        if (st.more) {
          const worn = [...(st.items || []), ...st.more].filter(has).length;
          if (worn >= 2) out.push(id);
          if (worn >= 4) out.push(id + "@4");
          continue;
        }
        if ((st.items || []).every(has) && (st.cards || []).every((c) => cards.includes(c))) out.push(id);
      }
      return out;
    }
    function setPart(sid) {
      if (!sid.endsWith("@4")) return DB.SETS[sid];
      const st = DB.SETS[sid.slice(0, -2)];
      return { name: st.name + " (4 pieces)", mods: st.full_mods || {}, effects: st.full_effects || {} };
    }

    // ---------- Player.recompute + _counters (core/player.gd:1576-2034) ----------
    // b.extra = {key: value} adds a what-if bonus to both buckets (used for marginal value).
    // ---------- the character sheet (player.gd recompute 1548-1990), in phases over one context, same order as before ----------
    function sheetCtx(b) {
      const x = { b, job: jobOf(b), cls: DB.CLASSES[b.class], gear: b.gear || {}, mods: {}, effects: {}, notes: [], src: { m: {}, f: {} } };
      x.M = (k, v, s) => { if (!v) return; add(x.mods, k, v); credit(x.src.m, k, s, v); };
      x.F = (k, v, s) => { if (!v) return; add(x.effects, k, v); credit(x.src.f, k, s, v); };
      x.weapon = x.gear.weapon;
      // player.gd:3192 _bow_style: a Rogue / Stalker, or a Thief before the job change, holding a bow shoots like an archer
      const bowClass = (DB.BOW_JOBS || []).includes(x.job.id || "") || (b.class === "thief" && !x.job.id);
      if (x.cls && bowClass && x.weapon && weaponKind(x.weapon.id) === "bow") x.cls = { ...x.cls, basic: DB.BOW_ROGUE_BASIC, ammo: "arrows", bow_style: true };
      return x;
    }
    function gearItemFx(x, slot, it) {
      const label = slotName(slot) + ": " + itemDef(it).name;
      for (const [k, v] of Object.entries(itemEffects(it, x.b))) {
        if (k !== "splash") x.F(k, v, label);
        else if (v > num(x.effects.splash)) { x.effects.splash = v; x.src.f.splash = { [label]: v }; }
      }
    }
    function gearEffects(x) { // gear effects, collected first (gear_fx in the game)
      const { b, gear, effects } = x;
      for (const [id, lv] of Object.entries(b.upgrades || {})) if (lv > 0 && DB.UPGRADES[id] && !(b.upgrades_off || []).includes(id)) mAll(x, DB.UPGRADES[id].mods, "Upgrade: " + DB.UPGRADES[id].name, lv);
      if (x.weapon && itemDef(x.weapon).fists) x.M("dmg", itemDef(x.weapon).fists * b.level, "Fists × level");
      for (const [slot, it] of Object.entries(gear)) if (it && DB.ITEMS[it.id]) gearItemFx(x, slot, it);
      x.statCap = K.MAX_STAT + num(effects.wing_stat_cap);
      x.socketed = Object.values(gear).flatMap(cardsOf);
      x.album = (b.album || []).filter((c) => DB.CARDS[c]);
      x.setIds = activeSets(gear, [...x.socketed, ...x.album]);
      for (const sid of x.setIds) fAll(x, setPart(sid).effects, "Set: " + setPart(sid).name);
      const dishBuff = (b.dishes || []).reduce((a, d) => a + num(((DB.RECIPES[d] || {}).effects || {}).buff_power), 0); // 0.2.14: food counts too (player.gd:1606-1607)
      x.gearBuff = num(effects.buff_power) + [...x.socketed, ...x.album].reduce((a, c) => a + num((DB.CARDS[c].effects || {}).buff_power), 0) + dishBuff;
      x.pacts = (b.pacts || []).filter((p) => DB.PACTS[p]).slice(0, K.MAX_PACTS);
      const lhm = num((b.skills || {}).left_hand_mastery);
      const offhandShare = K.OFFHAND_SHARE + (lhm > 0 ? skillValue("left_hand_mastery", "offhand", lhm) : 0);
      x.offhandMult = (it) => (itemDef(it).offhand_full ? 1 : offhandShare);
      for (const id of x.pacts) mAll(x, DB.PACTS[id].mods, "Pact: " + DB.PACTS[id].name);
    }
    const KARMA = ["baldur", "hel"]; // karma.gd take_altar: their dmg goes to risk_dmg (multiplies)
    const ALTAR_KEYS = ["dmg", "max_hp_pct", "regen", "loot", "card", "xp", "crit", "crit_dmg", "proc_chance", "hit_proc", "skill_dmg", "summon_dmg"]; // altars.gd:448
    function altarMod(x, id, a, n, k, v) {
      if (KARMA.includes(id)) { if (k === "max_hp_pct") x.M(k, v * n, "Altar: " + a.name); return k === "dmg" ? v * n : 0; }
      if (!ALTAR_KEYS.includes(k)) return 0;
      x.M(k, v * n, "Altar: " + a.name + " ×" + n);
      if (k === "proc_chance" || k === "hit_proc") x.F(k, v * n, "Altar: " + a.name + " ×" + n);
      return 0;
    }
    function altarDmg(x, id, n) { // karma altars' dmg goes to risk_dmg (returned), the rest to mods
      const a = DB.ALTARS[id];
      if (!a || !(n > 0)) return 0;
      let risk = 0;
      for (const [k, v] of Object.entries(a.mods || {})) risk += altarMod(x, id, a, n, k, v);
      return risk;
    }
    function blessingDmg(x, id, n) { // tower blessings' dmg goes to risk_dmg (returned)
      const t = DB.TOWER_BLESSINGS[id];
      if (!t || !(n > 0)) return 0;
      let dmg = 0;
      for (const [k, v] of Object.entries(t.mods || {})) { if (k === "dmg") dmg += v * n; else x.M(k, v * n, "Tower blessing: " + t.name); }
      return dmg;
    }
    function runBuffs(x) { // player.gd:1625-1650: altars, Karma altars, tower blessings (tower_mods)
      const { b, mods, src, M } = x;
      let riskDmg = 0, towerDmg = 0;
      for (const [id, n] of Object.entries(b.altars || {})) riskDmg += altarDmg(x, id, n);
      for (const [id, n] of Object.entries(b.blessings || {})) towerDmg += blessingDmg(x, id, n);
      runState(x);
      const boonRisk = K.VALHALLA_DMG * num(b.valhalla) + K.HEL_PACT_DMG * num(b.hel_pacts); // karma.gd:422-430 route boons
      mods.risk_dmg = riskDmg + towerDmg + boonRisk;
      if (riskDmg + towerDmg) src.m.risk_dmg = { "Karma altars / tower blessings": riskDmg + towerDmg };
      if (boonRisk) credit(src.m, "risk_dmg", "Karma route boons", boonRisk);
      x.top = b.tower_top || 0;
      const powerFloors = Object.entries(DB.TOWER_REWARDS).filter(([fl, kind]) => kind === "power" && +fl <= x.top).length;
      x.towerPower = K.TOWER_POWER * powerFloors;
      M("dmg", x.towerPower, "Tower power floors"); M("max_hp_pct", x.towerPower, "Tower power floors");
    }
    function runState(x) { // per-run counters the game keeps on the hero
      const { b, M } = x;
      const bonds = Math.min(K.SOUL_BOND_MAX, Math.max(0, Math.floor(num(b.soul_bonds)))); // skills.gd:2565, player.gd:1612
      M("dmg", K.SOUL_BOND_DMG * bonds, "Soul bonds ×" + bonds);
      const toys = b.toys || {};
      let toyN = 0;
      for (const [id, n0] of Object.entries(toys)) { const t = (DB.MORROC_TOYS || {})[id]; if (t) toyN += Math.min(num(t.max) || 1, Math.max(0, Math.floor(num(n0)))); }
      for (const [id, n0] of Object.entries(toys)) { // player.gd:1626-1634 mods × count, :1731 fx × count
        const t = (DB.MORROC_TOYS || {})[id], n = t ? Math.min(num(t.max) || 1, Math.max(0, Math.floor(num(n0)))) : 0;
        if (!(n > 0)) continue;
        mAll(x, t.mods, "Morroc toy: " + t.name, n); fAll(x, t.fx, "Morroc toy: " + t.name, n);
        if (id === "broken_toy") M("dmg", K.TOY_BROKEN_DMG * toyN * n, "Broken toy: " + toyN + " toys × " + n);
      }
      const kills = killsPerSec(x) * (num((b.engine || {}).fight_time) || 30) / 2; // the kills at half the fight: HP grows with them
      const slowKills = (k, full, slow) => Math.min(k, full) + Math.floor(Math.max(0, k - full) / Math.max(1, slow) + 1e-6);
      const stew = DB.RECIPES.immortal_stew, root = DB.SAGE_UPGRADES.sage_root, rootLv = Math.min(num((b.sage || {}).sage_root), num(root.max));
      if ((b.dishes || []).includes("immortal_stew")) M("max_hp", num(stew.per_kill) * slowKills(kills, num(stew.full_kills) || 500, num(stew.slow_every) || 10), "Immortal Stew: " + Math.round(kills) + " kills (half the fight)");
      if (rootLv > 0 && kills > 0) M("max_hp", slowKills(kills, rootLv * num(root.per_level), num(root.slow_every)), "Root of Life Lv" + rootLv + ": " + Math.round(kills) + " kills (half the fight)");
      M("xp", K.VALHALLA_XP * num(b.valhalla), "Valhalla blessing"); M("max_hp_pct", K.VALHALLA_HP * num(b.valhalla), "Valhalla blessing");
    }
    function gearItemMods(x, slot, it) {
      const share = slot === "shield" && itemDef(it).slot === "weapon" ? x.offhandMult(it) : 1;
      mAll(x, itemMods(it, false), slotName(slot) + ": " + itemDef(it).name, share);
      for (const c of cardsOf(it)) for (const [k, v] of Object.entries(DB.CARDS[c].mods || {})) x.M(k, (v > 0 ? v * cardK(it) : v) * share, "Card: " + DB.CARDS[c].name);
    }
    function gearMods(x) {
      for (const [slot, it] of Object.entries(x.gear)) if (it && DB.ITEMS[it.id]) gearItemMods(x, slot, it);
      x.harm = harmony(x.gear);
      mAll(x, x.harm.mods, "Harmony Lv" + x.harm.level);
      mAll(x, x.b.extra, "What-if"); fAll(x, x.b.extra, "What-if");
      // stat_pct is taken HERE (before sets, album cards, pet, food, skill bonuses) — same order as the game (player.gd:1658)
      x.statPct = {};
      for (const st of STATS) x.statPct[st] = num(x.mods[st + "_pct"]) + num(x.mods.all_pct);
    }
    function homunOn(x) { // player.gd:3052 homun_level: Call Homunculus, or a Merchant/Alchemist/Creator wearing the Embryo (embryo_baby)
      const { b, job, gear } = x, sk = b.skills || {};
      if (sk.call_homunculus || sk.call_homunculus_x) return true;
      return b.class === "merchant" && ["", "alchemist", "creator"].includes(job.id || "") && Object.values(gear).some((it) => it && it.id === "embryo");
    }
    function homunAura(x) {
      x.homunCap = 0;
      const first = homunOn(x) ? x.b.homunculus : "";
      if (!DB.HOMUNCULI[first]) return;
      const mut = homunMutated(x.b);
      x.homunCap = 1 + (x.job.id === "creator" ? 1 : 0) + Math.floor(num(x.effects.homun_extra)) + (mut ? 1 : 0); // homun_cap: effects so far (gear, sets, titles, pet)
      const kinds = [first, ...(x.b.homun_extra || []).filter((k, i, a) => DB.HOMUNCULI[k] && k !== first && a.indexOf(k) === i)].slice(0, x.homunCap);
      for (const kind of kinds) for (const [k, v] of Object.entries(DB.HOMUNCULI[kind].aura || {})) {
        const av = v * (mut ? K.MUTATION_AURA : 1), label = "Homunculus aura: " + kind.replace("homun_", "");
        if (DB.EFFECT_BONUS.includes(k)) x.F(k, av, label); else x.M(k, av, label);
      }
    }
    function wingCards(x) { // wing refine card bonus on positive card effects
      const wingIt = x.gear.wings;
      if (!wingIt || !(num(wingFx(wingIt.refine || 0).wing_card) > 0)) return;
      for (const c of cardsOf(wingIt)) for (const [k, v] of Object.entries(DB.CARDS[c].effects || {})) if (v > 0) x.F(k, v * num(x.effects.wing_card), "Wing card bonus: " + DB.CARDS[c].name);
    }
    function laterMods(x) { // the sources added after stat_pct
      const { b, job, mods, M } = x;
      x.tens = Math.floor(Math.min(x.top, K.TOWER_GEAR_TOP) / K.TOWER_TIER_FLOORS);
      M("dmg", num(mods.tower_dmg) * x.tens, "Tower gear (tower_dmg × " + x.tens + ")");
      M("max_hp_pct", num(mods.tower_hp) * x.tens, "Tower gear (tower_hp × " + x.tens + ")");
      for (const sid of x.setIds) mAll(x, setPart(sid).mods, "Set: " + setPart(sid).name);
      x.bankTens = Math.max(0, Math.log10(Math.max(1, num(b.bank)) / K.MERCHANT_BANK_FROM));
      if (b.class === "merchant") M("dmg", Math.min(K.MERCHANT_BANK_MAX, K.MERCHANT_BANK_DMG * x.bankTens), "Merchant bank (" + num(b.bank).toLocaleString("en") + " zeny)");
      if (job.id) { M("dmg", num(job.dmg_bonus), "Job: " + job.name); M("max_hp_pct", num(job.hp_bonus), "Job: " + job.name); }
      for (const c of x.album) mAll(x, DB.CARDS[c].mods, "Album: " + DB.CARDS[c].name);
      titleEffects(x);
      const pet = DB.PETS[b.pet];
      if (pet) { mAll(x, pet.mods, "Pet: " + pet.name); fAll(x, pet.effects, "Pet: " + pet.name); }
      homunAura(x);
      for (const d of b.dishes || []) { const r = DB.RECIPES[d]; if (r) { mAll(x, r.mods, "Food: " + r.name); fAll(x, r.effects, "Food: " + r.name); } }
      for (const c of [...x.album, ...x.socketed]) fAll(x, DB.CARDS[c].effects, "Card: " + DB.CARDS[c].name);
      wingCards(x);
      for (const [k, fxs] of Object.entries(DB.UPGRADE_EFFECTS)) for (const fx of fxs) x.F(fx, num(mods[k]), "Upgrade (" + k + ")");
    }
    function titleEffects(x) { // player.gd:1355 title_effect_ids: one title per group
      const groups = new Set();
      for (const tid of x.b.titles || []) {
        const t = DB.TITLES[tid];
        if (!t || (t.group && groups.has(t.group))) continue;
        if (t.group) groups.add(t.group);
        for (const [k, v] of Object.entries(t.effects || {})) x.F(k, v, "Title: " + t.name);
      }
    }
    function statFns(x) { // effective stats (player.gd:1518-1528) and buff_mult_for (player.gd:2814)
      const { b, cls, job, effects } = x;
      const capped = (v) => Math.min(v, x.statCap) + Math.max(0, v - x.statCap) * K.OVERSTAT_EFF;
      const startStats = cls.stats || {};
      x.capped = capped; x.startStats = startStats;
      x.statRaw = (id) => { const raw = (b.stats || {})[id], st = typeof raw === "number" ? { bought: raw } : raw || {}; /* a plain number = bought points */ return { base: num(startStats[id]) + (b.reborn || cls.no_rebirth ? K.REBIRTH_STAT_BONUS : 0) + num(st.bought ?? st.base), run: num(st.run) + (id === "str" || id === "int" ? num(effects.aura_stats) : 0) }; };
      x.effStat = (id) => { const r = x.statRaw(id); return (capped(r.base) + capped(r.run)) * (1 + num(x.statPct[id])); };
      const ownPoolG = new Set([...(cls.skills || []), ...(cls.passives || []), ...(job.skills || []), ...(job.passives || [])]);
      x.graceOn = (id) => num(effects.grace_buff) > 0 && ((b.plagiarized || []).includes(id.replace(/_x$/, "")) || (b.class !== "super_novice" && ownPoolG.has(id.replace(/_x$/, ""))));
      x.buffMultFor = (key, id) => {
        const dmg = DB.BUFF_POWER_DMG_KEYS.includes(key);
        const bp = (num(effects.buff_power) + (id && x.graceOn(id) ? num(effects.grace_buff) : 0)) * (dmg ? K.BUFF_POWER_DMG_SHARE : 1);
        if (key === "aura_stats") return 1 + bp;
        return (1 + bp) * (1 + K.DEX_SUPPORT * x.effStat("dex") * (dmg ? K.BUFF_DEX_DMG_SHARE : 1));
      };
    }
    function bonusSkipped(x, s) { // player.gd:1750-1762 a passive / buff bonus only counts when its gear and mount fit
      const { b, gear, weapon } = x;
      if (s.mounted && !b.riding) return true;
      if (s.needs_shield && !gear.shield) return true;
      if (s.needs_kind && !(weapon && weaponKind(weapon.id) === s.needs_kind)) return true;
      if (s.needs_weapon && !(weapon && itemDef(weapon).weapon_type === s.needs_weapon)) return true; // player.gd:1760
      return !!(s.song && !b.songs);
    }
    function skillBonusVals(x, id, lv, s) {
      const jobLine = x.job.id || "-", g = x.b.engine || {}; // job_line_id (player.gd:1439)
      for (const k of s.bonus || []) {
        if (s.job_only && s.job_only[k] && !s.job_only[k].includes(jobLine)) continue; // bonus_for_job (game_data.gd:14090)
        let val = skillValue(id, k, lv);
        if (s.type === "buff") val *= x.buffMultFor(k, id);
        if (s.song && g.bis) val *= K.BIS_MULT + (x.effects.lg_whip ? K.LG_WHIP_BIS * num(g.songs_n) : 0); // player.gd:1770 bis_mult
        const label = "Skill: " + s.name + " Lv" + lv;
        if (DB.EFFECT_BONUS.includes(k)) x.F(k, val, label); else x.M(k, val, label);
      }
    }
    function skillBonuses(x) { // skill bonus keys (player.gd:1749)
      for (const [id, lv] of Object.entries(x.b.skills || {})) {
        const s = DB.SKILLS[id];
        if (s && lv > 0 && !bonusSkipped(x, s)) skillBonusVals(x, id, lv, s);
      }
      partyBuffs(x);
    }
    function partyBuffs(x) { // player.gd:1772 party_buffs: level and power from the ally (skills.gd:1669)
      for (const [id, pb] of Object.entries(x.b.party_buffs || {})) {
        const s = DB.SKILLS[id], lv = Math.floor(num(pb && pb.level));
        if (!s || !(lv > 0) || num((x.b.skills || {})[id]) >= lv) continue;
        const power = pb.power == null || pb.power === "" ? num((DB.PARTY_BUFFS || {})[id] ?? 1) : num(pb.power);
        for (const k of s.bonus || []) { const v = skillValue(id, k, lv) * power, label = "Party: " + s.name + " Lv" + lv; if (DB.EFFECT_BONUS.includes(k)) x.F(k, v, label); else x.M(k, v, label); }
      }
    }
    function forgeCap(x, r) { // forge_max
      const sk = x.b.skills || {};
      if (sk.oridecon_research) return Math.max(K.FORGE_MAX_WS, r + K.FORGE_TEMP_FULL);
      return x.job.id === "whitesmith" ? K.FORGE_MAX_WS : K.FORGE_MAX;
    }
    function forgeMods(x) {
      const { job, weapon, effects, M } = x;
      x.forgeTemp = 0;
      if (!(DB.ENGINES.FORGE_JOBS || []).includes(job.id) || !weapon || !DB.ITEMS[weapon.id]) return;
      const r = weapon.refine || 0;
      const forge = Math.max(0, Math.min(num((x.b.engine || {}).forge), forgeCap(x, r) - r));
      if (forge > 0) { const now = baseMods(weapon, r), hot = baseMods(weapon, r + forge); for (const k in hot) M(k, hot[k] - num(now[k]), "Forge +" + forge + " (weapon at +" + (r + forge) + ")"); }
      M("skill_dmg", K.FORGE_SKILL * (r + forge), "Forge: +" + K.FORGE_SKILL * 100 + "% per refine (+" + (r + forge) + ")");
      M("basic_dmg", num(effects.forge_basic) * (r + forge), "forge_basic × refine");
      x.forgeTemp = Math.max(0, r + forge - Math.max(refineSafe(weapon), r)); // forge_temp_levels (heat fraction ignored)
    }
    function powerValue(x, id, k, v, own) { // player.gd:1616 own skill / legend powers × buff power (gear + cards + food, player.gd:1608 power_boost, :5612 power_mod_mult) + Grace, × DEX for DEX powers
      if (!own || !(v > 0)) return v;
      const dmgKey = DB.BUFF_POWER_DMG_KEYS.includes(k), share = dmgKey ? K.BUFF_POWER_DMG_SHARE : 1;
      const boost = 1 + x.gearBuff * share;
      const gb = x.graceOn(id) ? num(x.effects.grace_buff) * share : 0;
      const dexPower = (DB.DEX_POWERS || []).includes(id) || id.startsWith("spirit_");
      const dexShare = dmgKey ? K.BUFF_DEX_DMG_SHARE : 1;
      const dexK = dexPower ? 1 + K.DEX_SUPPORT * x.effStat("dex") * dexShare : 1;
      return v * (boost + gb) * dexK;
    }
    function powerMods(x, id) {
      const pw = powerDef(id);
      if (!pw) return;
      const own = !!((DB.SKILL_POWERS || {})[id] || (DB.LEGEND_POWERS || {})[id]);
      for (const [k, v] of Object.entries(pw.mods || {})) x.M(k, powerValue(x, id, k, v, own), "Power: " + (pw.name || id));
    }
    function powersAndPacts(x) {
      const { b, cls, job, M, F } = x;
      for (const id of b.powers || []) powerMods(x, id);
      for (const id of x.pacts) fAll(x, DB.PACTS[id].effects, "Pact: " + DB.PACTS[id].name);
      heatBarrel(x);
      const transSlots = b.reborn ? K.TRANS_EXTRA_SKILLS : 0;
      const jobSlots = job.id ? K.JOB_EXTRA_SKILLS + transSlots + num(job.extra_skills) : 0;
      x.maxSkills = cls.max_skills == null ? Math.max(1, K.MAX_SKILLS + jobSlots) : Math.max(1, cls.max_skills);
      x.attacks = Object.keys(b.skills || {}).filter((id) => DB.SKILLS[id] && DB.SKILLS[id].type !== "passive" && !DB.SOLITUDE_FREE_TYPES.includes(DB.SKILLS[id].type) && !DB.SKILLS[id].combo_only).length;
      x.freeSlots = Math.max(0, x.maxSkills - x.attacks);
      if (x.pacts.includes("devotion")) for (const [k, v] of Object.entries(DB.PACTS.devotion.per_free)) M(k, v * x.freeSlots, "Pact of Devotion × " + x.freeSlots + " free slots");
      if (x.pacts.includes("obsession") && x.attacks === 1) F("double_cast", DB.PACTS.obsession.double_cast, "Pact of Obsession (single attack skill)");
      x.lone = x.pacts.includes("solitude") ? x.freeSlots * DB.PACTS.solitude.per_free.targets : 0;
    }
    const ownedBase = (b, base) => Object.keys(b.skills || {}).findLast((id) => b.skills[id] > 0 && DB.SKILLS[id] && baseSkill(id) === base) || "";
    const buffBoostDmg = (fx) => 1 + num(fx.buff_power) * K.BUFF_POWER_DMG_SHARE; // player.gd:2864
    function heatBarrel(x) { // player.gd:6052-6107: standing still heats the barrel; stage 0-10, heat = base × HEAT_STILL_MAX × stage / 10
      const { b, effects, M } = x, sid = ownedBase(b, "heat_barrel");
      if (!sid || !(b.powers || []).includes("heat_barrel") || (b.engine || {}).moving) return;
      const lv = b.skills[sid], sk = DB.SKILLS[sid], most = Math.floor(num(effects.coins)), boost = buffBoostDmg(effects);
      const stage = Math.min(10, Math.max(0, Math.round(num((b.engine || {}).heat_stage ?? 10)))), k = K.HEAT_STILL_MAX * stage / 10;
      M("aspd", (skillValue(sid, "aspd", lv) + num(sk.coin_aspd) * most) * boost * k, "Heat Barrel stage " + stage);
      M("dmg", (skillValue(sid, "dmg", lv) + num(sk.coin_dmg) * most) * boost * k, "Heat Barrel stage " + stage);
    }
    function derivedCore(x) { // player.gd:1820-1968 haste, area, duration, skill amp, HP, defences
      const { mods, effects, cls } = x;
      const S = {}; for (const st of STATS) S[st] = x.effStat(st);
      x.S = S;
      x.haste = K.DEX_HASTE * S.dex + num(mods.haste);
      x.agiHaste = K.AGI_SKILL_HASTE * S.agi;
      x.gradeHaste = num(mods.grade_haste);
      x.focus = Math.min(1, Math.max(0, num(effects.spell_focus)));
      x.softH = softHaste(x.haste);
      const focusAmp = 1 + num(effects.focus_dmg) * x.focus * Math.max(0, x.softH);
      const ampOn = num(effects.amp) > 0;
      x.areaCap = ampOn ? K.AMP_AREA_MAX : K.AREA_MAX;
      x.areaRaw = K.INT_AREA * Math.max(S.str, S.int) + num(mods.area) + num(mods.magnet) * num(effects.magnet_area);
      x.areaOver = Math.max(0, x.areaRaw - x.areaCap);
      x.durationRaw = K.DEX_DURATION * S.dex + num(mods.duration);
      const durationOver = Math.max(0, x.durationRaw - K.DURATION_MAX);
      x.skillBase = 1 + x.areaOver * (ampOn ? K.AMP_OVERFLOW_DMG : K.AREA_OVERFLOW_DMG) + durationOver * K.DURATION_OVERFLOW_DMG;
      let skillAmp = skillDmgAmp(num(mods.skill_dmg));
      if (num(effects.dragon) > 0) skillAmp *= 1 + K.DRAGON_HASTE_DMG * Math.max(0, x.haste - softHaste(x.haste));
      x.skillAmp = skillAmp * focusAmp;
      x.hpRaw = (num(cls.hp) + K.VIT_FLAT_HP * S.vit + num(mods.max_hp)) * (1 + num(mods.max_hp_pct) + K.VIT_HP_PCT * S.vit) * (1 + num(mods.grade_hp));
      x.armor = num(cls.armor) + num(mods.armor);
      x.dodgeRaw = num(cls.dodge) + num(mods.dodge) + K.AGI_FLEE * S.agi;
      const unlucky = (DB.OATHS || []).find((o) => o.id === "unlucky"), rank = Math.min(2, Math.floor(num(x.b.oath_unlucky)));
      const luck = rank > 0 && unlucky ? num(unlucky.val[rank - 1]) : 1;
      x.dodgeRaw *= 1 - (1 - luck) * K.OATH_UNLUCKY_FLEE;
      x.pdodgeRaw = Math.min(K.PERFECT_DODGE_CAP, K.LUK_PERFECT_DODGE * S.luk) * luck;
      const shieldIt = x.gear.shield && itemDef(x.gear.shield).slot === "shield" ? x.gear.shield : null;
      x.blockRaw = num(effects.block) > 0 && shieldIt ? num(effects.block) + K.BLOCK_PER_REFINE * (shieldIt.refine || 0) : 0;
      x.moveRaw = num(cls.speed) * (1 + K.AGI_MOVE * S.agi + num(mods.move));
      x.moveCap = (x.b.riding ? K.MOVE_SPEED_MAX_MOUNTED : K.MOVE_SPEED_MAX) * ((x.b.powers || []).includes("kafra_star") ? 1 + num((DB.KAFRA_WALK || {}).star_over) : 1); // max_move_speed (player.gd:1429)
      x.move = Math.min(x.moveCap, x.moveRaw);
      x.gallop = Math.min(K.GALLOP_MAX, num(effects.gallop) * Math.max(0, x.moveRaw / num(cls.speed) - 1)); // player.gd:1837
    }
    function weaponFeel(x) { // the weapon's kind vs the class's own (WEAPON_KIND_ATTACK)
      const ownKinds = DB.JOB_WEAPON_KINDS[x.job.id || x.b.class] || DB.JOB_WEAPON_KINDS[x.b.class] || [];
      const wk = x.weapon ? weaponKind(x.weapon.id) : "", bk = ownKinds[0] || "";
      const wa = DB.WEAPON_KIND_ATTACK[wk], ba = DB.WEAPON_KIND_ATTACK[bk];
      return wk && wk !== bk && wa && ba ? { aspd: wa.aspd - ba.aspd, dmg: wa.dmg / ba.dmg, reach: num(wa.reach) - num(ba.reach) } : { aspd: 0, dmg: 1, reach: 0 }; // player.gd:3245
    }
    function derivedAspd(x) {
      const { b, cls, job, mods, S } = x;
      x.feel = weaponFeel(x);
      const sphereMax = Math.floor(num(mods.spheres));
      x.spheres = sphereMax > 0 ? Math.min(sphereMax, (b.engine || {}).spheres ?? sphereMax) : 0;
      const berserk = frenzyOn(x) ? x.effects.berserk_aspd : 0; // lord_knight.gd:578 berserk_aspd × berserk_k (1 in frenzy, :572)
      const aspdBonus = num(mods.aspd) + K.SPHERE_ASPD * x.spheres + berserk;
      const tier = b.reborn ? "trans" : "job2";
      const jobAspd = job.id ? DB.JOB_ASPD_BONUS[tier] : 0;
      const aspdBase = num(cls.basic && cls.basic.aspd) + x.feel.aspd + jobAspd;
      const agiCut = (1 + S.agi * K.AGI_ASPD_PER_POINT) / K.AGI_ASPD_DIV / 10;
      x.rawDelay = (200 - aspdBase) * aspdKeep(agiCut) * aspdKeep(Math.max(0, aspdBonus)) * 0.02;
      x.attackDelay = Math.max(K.MIN_ATTACK_DELAY, x.rawDelay);
      let swing = Math.max(1, K.MIN_ATTACK_DELAY / Math.max(x.rawDelay, 1e-9));
      if (swing > K.SWING_SOFT_FROM) swing = K.SWING_SOFT_FROM + Math.pow(swing - K.SWING_SOFT_FROM, K.SWING_SOFT_POW);
      x.swing = swing;
    }
    // Bone Helm (summons.gd:127 each skeleton bite -> uniques.gd:538 bone_hits; bone_hp = U_BONE_HP_K × ln(1 + bites / U_BONE_HP_N)):
    // the bites of the skeletons alive (kills/s × u_bone × U_BONE_TIME, max U_BONE_MAX, one per 0.6 s × summon pace) over half the fight
    function boneHp(x) {
      if (x.effects.u_bone == null) return 0;
      const alive = Math.min(K.U_BONE_MAX, killsPerSec(x) * num(x.effects.u_bone) * K.U_BONE_TIME);
      x.boneBites = alive / (0.6 * summonPace(x).share) * (num((x.b.engine || {}).fight_time) || 30) / 2;
      return K.U_BONE_HP_K * Math.log(1 + x.boneBites / K.U_BONE_HP_N);
    }
    function derivedHp(x) { // player.gd:1840-1858: × grade, × (1 + bone_hp), regen, feathers, Berserk frenzy
      const { S, cls, mods } = x;
      x.boneHp = boneHp(x);
      let hp = x.hpRaw * (1 + x.boneHp);
      x.regen = 0.15 + 0.25 * S.vit + num(cls.regen) + num(mods.regen) * Math.max(1, hp * K.REGEN_PCT); // player.gd:1846
      const feathers = Math.max(0, Math.floor(num(x.b.feathers))); // karma.gd:268 Valkyrie feathers
      if (feathers > 0) { hp *= Math.pow(K.FEATHER_HP, feathers); x.regen += hp * K.FEATHER_REGEN * feathers; }
      if (frenzyOn(x)) hp *= K.BERSERK_HP; // player.gd:1857 lk_frenzy halves max HP (after feathers)
      x.maxHp = hp;
    }
    function derivedDamage(x) { // _counters (player.gd:1998), crit, basic / proc mults
      const { b, job, mods, effects, src, S, lone } = x;
      const coins = Math.min(Math.max(0, Math.floor(num(b.coins))), Math.floor(num(effects.coins))); // gain_coin (player.gd:5318): capped by the gear's coins
      x.coins = coins;
      let dmgMult = 1 + num(mods.dmg) + K.COIN_DMG * coins;
      dmgMult *= Math.max(0.1, 1 + num(mods.risk_dmg));
      dmgMult *= 1 + num(mods.grade_mult);
      dmgMult *= job.dmg_more || 1;
      dmgMult *= 1 + num(effects.dragon);
      if (b.hel_marks > 0) dmgMult *= Math.pow(K.HEL_MARK_DMG, b.hel_marks);
      x.mpt = mptPower(x);
      if (x.mpt > 0) dmgMult *= 1 + x.mpt; // _counters (player.gd:2018)
      x.dmgMult = dmgMult;
      const fury = furyCrit(x);
      const soloCrit = lone ? DB.PACTS.solitude.per_free.crit * lone : 0, soloBasic = lone ? DB.PACTS.solitude.per_free.basic_dmg * lone : 0;
      x.critRaw = 0.03 + K.LUK_CRIT * S.luk + num(mods.crit) + fury.crit + K.COIN_CRIT * coins + soloCrit;
      if (lone) { src.m.crit = src.m.crit || {}; src.m.crit["Pact of Solitude × " + lone] = soloCrit; src.m.basic_dmg = src.m.basic_dmg || {}; src.m.basic_dmg["Pact of Solitude × " + lone] = soloBasic; }
      x.crit = Math.min(x.critRaw, 1);
      x.critDmg = 1.5 + num(mods.crit_dmg) + K.LUK_CRIT_DMG * S.luk + fury.critDmg + Math.max(0, x.critRaw - 1) * K.CRIT_OVERFLOW_DMG;
      x.ultra = x.critDmg >= K.ULTRA_CRIT_AT;
      x.basicStat = DB.SKILLS.mace_mastery && (b.skills || {}).mace_mastery ? Math.max(S.str, S.int) : S.str;
      x.basicMult = 1 + K.STR_DMG * x.basicStat + num(mods.basic_dmg) + num(mods.sphere_power) * x.spheres + soloBasic;
      x.procMult = 1 + K.STR_DMG * S.str + num(mods.proc_dmg);
      x.cardSkill = {};
      for (const c of [...x.album, ...x.socketed]) for (const key of ["proc", "proc_hit"]) { const pr = DB.CARDS[c][key]; if (pr && cardMerges(pr.skill)) add(x.cardSkill, pr.skill, pr.chance); }
    }
    function mptPower(x) { // forge.gd:186 vent: MPT_PER × min(temp levels, MPT_CAP) from MPT_MIN levels, while over_thrust_x lasts
      const { b } = x;
      if (!(b.powers || []).includes("over_thrust_x") || !(num((b.skills || {}).over_thrust_x) > 0) || !(DB.ENGINES.FORGE_JOBS || []).includes(x.job.id)) return 0;
      return x.forgeTemp >= K.MPT_MIN ? K.MPT_PER * Math.min(x.forgeTemp, K.MPT_CAP) : 0;
    }
    function furyCrit(x) { // skills.gd:442 fury: crit / crit_dmg × buff_boost_dmg while critical_explosion lasts (player.gd:2011)
      const { b, effects } = x, sid = ownedBase(b, "critical_explosion");
      if (!sid || !(b.powers || []).includes("critical_explosion") || DB.SKILLS[sid].type !== "fury") return { crit: 0, critDmg: 0 };
      const boost = buffBoostDmg(effects), lv = b.skills[sid];
      const out = { crit: skillValue(sid, "crit", lv) * boost, critDmg: skillValue(sid, "crit_dmg", lv) * boost };
      credit(x.src.m, "crit", "Critical Explosion", out.crit); credit(x.src.m, "crit_dmg", "Critical Explosion", out.critDmg);
      return out;
    }
    function ownAsProc(x, bs) { // player.gd:2309 gunslinger mark skills / taekwon kicks (not Soul Linker) are cast as procs
      if (x.b.class === "gunslinger") return (DB.GUN_MARK_SKILLS || []).includes(bs);
      return x.b.class === "taekwon" && x.job.id !== "soul_linker" && (DB.SKILLS[bs] || {}).type === "kick";
    }
    const rogueGrowth = (x, bs) => x.b.class === "thief" && DB.ROGUE_JOBS.includes(x.job.id) && (x.b.skills || {}).intimidate && (DB.ENGINES.thief_arts.ROGUE_OWN || []).includes(bs); // thief_arts.gd:656 own_growth
    const edgeCap = (fx) => (fx.lg_muramasa != null ? EN.lord_knight.MURA_EDGE_MAX : EN.lord_knight.EDGE_MAX); // lord_knight.gd:403
    function skillMath(x) { // weights, skill_mult_for, proc kind, cd_for, double cast (player.gd:2232-2390)
      const { b, job, S, effects, mods } = x;
      const plagiarized = new Set(b.plagiarized || []);
      const ownPool = new Set([...(x.cls.skills || []), ...(x.cls.passives || []), ...(job.skills || []), ...(job.passives || [])]);
      x.isPlag = (id) => plagiarized.has(baseSkill(id)) && !ownPool.has(baseSkill(id));
      const weights = (id) => { // skill_weights (player.gd:2384)
        if (job.id === "paladin" && Object.keys(EN.paladin.V2_SCALE).includes(baseSkill(id)) && !x.isPlag(id)) return palWeights(S, baseSkill(id)); // paladin.gd:89
        if (x.isPlag(id) || DB.HIGHER_STAT_SKILLS.includes(baseSkill(id))) return S.int > S.str ? { int: 1 } : { str: 1 };
        if (baseSkill(id) === "reflect_shield" && job.id === "paladin") return { str: 1, hp: 1 }; // PALADIN.on: paladin.gd:94
        return skillStats(id);
      };
      x.weightsOf = weights;
      x.hpStat = Math.pow(Math.max(1, x.maxHp), K.HP_STAT_POW) / K.HP_STAT_DIV;
      x.procKind = (skill) => {
        const magic = !!skill && "int" in skillStats(skill);
        const basicM = 1 + K.STR_DMG * x.basicStat + num(mods.basic_dmg) + num(mods.sphere_power) * x.spheres + (x.lone ? DB.PACTS.solitude.per_free.basic_dmg * x.lone : 0);
        return (basicM + num(mods.proc_dmg) + (magic ? K.STR_DMG * Math.max(0, S.int - x.basicStat) : 0)) * procLevelMult(b.level) * K.PROC_DMG * num(DB.PROC_SKILL_DMG[skill] ?? 1) * (1 + num(effects.proc_power));
      };
      x.skillMultFor = (tag, plain) => { // skill_mult_for (player.gd:2257); plain = skill_mult_plain (player.gd:2294): no own-as-proc / rogue growth
        const id = skillOfTag(tag);
        if (!id) { // a tag that is no skill: skill_mult (the higher of STR / INT), INT only for MAGIC_TAGS (player.gd:2264)
          const byStr = (x.skillBase + K.INT_SKILL_DMG * S.str) * x.skillAmp, byInt = (x.skillBase + K.INT_SKILL_DMG * S.int) * x.skillAmp;
          return (DB.MAGIC_TAGS || []).includes(tag) ? byInt : Math.max(byStr, byInt);
        }
        if (tag.startsWith("proc:")) plain = true; // no own-as-proc / growth / card bonus on an autocast's tag
        let out = x.skillBase, hpW = 0;
        for (const [k, w] of Object.entries(weights(id))) { if (k === "hp") hpW += w; else out += w * K.INT_SKILL_DMG * S[k]; }
        out *= x.skillAmp;
        const bs = baseSkill(id);
        if (!plain && ownAsProc(x, bs)) out = Math.max(out, x.procKind(bs));
        else if (!plain && rogueGrowth(x, bs)) out *= procLevelMult(b.level);
        const cb = 1 + (tag.startsWith("proc:") ? 0 : num(x.cardSkill[bs]) * K.CARD_OWN_SKILL_DMG);
        return out * cb + (hpW > 0 ? hpW * cb * K.INT_SKILL_DMG * x.hpStat * x.skillAmp : 0);
      };
      x.cdFor = (id) => { // player.gd:2366
        const h = x.haste + x.agiHaste * (1 - num(weights(id).int));
        if (effects.lg_asura_haste != null && baseSkill(id) === "asura_strike" && DB.SKILLS[id]) { // player.gd:2370 Hurricane Fury: full haste, no soft cap, floor ASURA_LG_MIN_CD s
          const top = skillValue(id, "cooldown", num((b.skills || {})[id]) || 1);
          return top > K.ASURA_LG_MIN_CD ? Math.max(1 / (1 + Math.max(0, h)) / (1 + x.gradeHaste), K.ASURA_LG_MIN_CD / top) : 1;
        }
        return 1 / (1 + softHaste(h) * (1 - x.focus)) / (1 + x.gradeHaste);
      };
      x.doubleCast = (id) => doubleCastOf(x, weights(id), plagiarized);
    }
    function doubleCastOf(x, w, plagiarized) { // player.gd:2232 -> {chance, intPart, cap, maxCasts}
      const { S, job, effects } = x;
      const pts = num(w.str) * S.str + num(w.int) * S.int;
      let sage = 0, cap = K.INT_DOUBLE_MAX;
      if (num(effects.sage_double) > 0 && ["sage", "professor"].includes(job.id)) { sage = effects.sage_double * (job.id === "professor" ? K.SAGE_DOUBLE_PROF : 1); cap = Infinity; }
      else if (num(effects.sage_double) > 0 && plagiarized.has("double_casting")) sage = effects.sage_double * K.SAGE_DOUBLE_COPIED;
      const intRaw = K.INT_DOUBLE * pts;
      return { chance: Math.min(cap, intRaw) + num(effects.double_cast) + sage, intRaw, cap, maxCasts: job.id === "professor" ? K.MULTI_CAST_MAX_PROF : K.MULTI_CAST_MAX };
    }
    function ammoOf(x) { // ammo element and bonus (skills.gd:80 arrow_bonus)
      const { b, cls, weapon, effects } = x;
      const weaponEl = weapon ? weapon.endow || itemDef(weapon).element || "neutral" : "neutral";
      const ammoTable = (DB.AMMO || {})[cls.ammo || "arrows"] || {};
      x.ammoDef = cls.ammo ? ammoTable[b.ammo] || ammoTable[Object.keys(ammoTable)[0]] || {} : {};
      const ammoEl = x.ammoDef.element || "neutral";
      x.arrowEl = ammoEl === "neutral" ? weaponEl : ammoEl;
      const match = weaponEl === ammoEl ? 1 + K.ENDOW_MATCH : 1;
      x.arrowBonus = ammoEl === "neutral" ? 1 : (1 + num(effects.arrow_dmg)) * match;
      const rangedBasic = !!(cls.basic && cls.basic.ranged);
      if (effects.holy_weapon) x.basicEl = "holy";
      else x.basicEl = rangedBasic ? x.arrowEl : temperedWeapon(x, weaponEl);
    }
    function elementOfSkill(x, sk) { // skills.gd:14 element_of + :60 melee_element
      const falcon = x.b.class === "archer" && (sk.falcon_passive || sk.type === "falcon_assault");
      if (sk.uses_arrows || falcon) return x.effects.holy_weapon ? "holy" : x.arrowEl;
      if (x.effects.holy_weapon && (sk.element || "neutral") === "neutral") return "holy";
      const el = sk.element || "neutral";
      return el === "neutral" && MELEE_TYPES.includes(sk.type) && !sk.element && !sk.magic && !sk.song ? x.basicEl : el;
    }
    const cardProc = (from, c, key, k) => ({ from, card: cardMerges(DB.CARDS[c][key].skill), whenHit: key === "proc_hit", ...DB.CARDS[c][key], chance: DB.CARDS[c][key].chance * k });
    function itemProcs(x, slot, it, wingOn, out) {
      const k = 1 + (slot === "wings" && wingOn ? num(x.effects.wing_card) : 0);
      for (const c of cardsOf(it)) for (const key of ["proc", "proc_hit"]) if (c && DB.CARDS[c][key]) out.push(cardProc("Card: " + DB.CARDS[c].name, c, key, k));
      let pd = itemDef(it);
      if (isSoul(it)) pd = soulActive(x.b, it) ? DB.ITEMS[pd.soul_of] || {} : {};
      if (pd.proc) out.push({ from: slotName(slot) + ": " + pd.name, card: false, ...pd.proc });
      if (pd.proc_hit) out.push({ from: slotName(slot) + ": " + pd.name, card: false, whenHit: true, ...pd.proc_hit });
    }
    function procListOf(x) { // procs on basic attack (player.gd:3846): cards (skipped when you own the skill: they boost it instead) + gear/souls
      const out = [], gear = x.gear;
      const wingOn = gear.wings && num(wingFx(gear.wings.refine || 0).wing_card) > 0;
      for (const c of x.album) for (const key of ["proc", "proc_hit"]) if (DB.CARDS[c][key]) out.push(cardProc("Album: " + DB.CARDS[c].name, c, key, 1));
      for (const [slot, it] of Object.entries(gear)) if (it && DB.ITEMS[it.id]) itemProcs(x, slot, it, wingOn, out);
      return out;
    }
    function sheet(b) {
      const x = sheetCtx(b);
      gearEffects(x); runBuffs(x); gearMods(x); laterMods(x); statFns(x); skillBonuses(x); forgeMods(x); powersAndPacts(x);
      derivedCore(x); derivedAspd(x); derivedHp(x); derivedDamage(x); skillMath(x); ammoOf(x);
      const { S, cls, gear, effects } = x;
      // Heal amount (skills.gd:660 + player.gd:6219) for heal_power analysis
      const healLv = (b.skills || {}).heal || 0;
      const vitHeal = 1 + K.VIT_HEAL * S.vit, supportMult = 1 + K.DEX_SUPPORT * S.dex;
      const healCast = healLv ? (skillValue("heal", "amount", healLv) * (1 + x.maxHp * K.HEAL_HP_PCT)) * (1 + num(effects.heal_power)) * supportMult * vitHeal : 0;
      // basic attack (player.gd:3163 basic_atk, 3301 _basic_attack)
      const basicAtk = (num(cls.basic && cls.basic.atk) + (1 + x.basicStat * K.RO_STAT_PER_PICK) * K.BASIC_STR_ATK) * (1 + num(effects.aura_blade)) * x.feel.dmg;
      const arrowMult = (sk) => (sk.uses_arrows ? x.arrowBonus : 1) * (sk.archer_arrow ? 1 + num(effects.arrow_skill_dmg) : 1) * (sk.thrown ? 1 + num(effects.throw_dmg) : 1);
      const agiSpecial = x.capped(Math.max(0, x.statRaw("agi").base - num(x.startStats.agi))) + x.capped(num(((b.stats || {}).agi || {}).run)); // player.gd:3619: base - class start (rebirth bonus counts)
      const offhandIt = gear.shield && itemDef(gear.shield).slot === "weapon" ? gear.shield : null;
      const sh = { offhand: offhandIt ? x.offhandMult(offhandIt) : 0, maxSkills: x.maxSkills, attacks: x.attacks, freeSlots: x.freeSlots, lone: x.lone, feel: x.feel, b, job: x.job, mods: x.mods, effects, src: x.src, basicAtk, basicEl: x.basicEl, agiSpecial, procList: procListOf(x), cls, stats: S, statRaw: x.statRaw, statCap: x.statCap, statPct: x.statPct, setIds: x.setIds, harmony: x.harm.level, dmgMult: x.dmgMult, critRaw: x.critRaw, crit: x.crit, critDmg: x.critDmg, ultra: x.ultra,
        basicMult: x.basicMult, procMult: x.procMult, skillBase: x.skillBase, skillAmp: x.skillAmp, areaRaw: x.areaRaw, areaCap: x.areaCap, areaMult: 1 + Math.min(x.areaCap, x.areaRaw), areaOver: x.areaOver, durationRaw: x.durationRaw, haste: x.haste, softHaste: x.softH, agiHaste: x.agiHaste,
        maxHp: x.maxHp, boneHp: x.boneHp, regen: x.regen, move: x.move, moveCap: x.moveCap, gallop: x.gallop, coins: x.coins, mpt: x.mpt, homunCap: x.homunCap, armor: x.armor, dodgeRaw: x.dodgeRaw, pdodgeRaw: x.pdodgeRaw, blockRaw: x.blockRaw, moveRaw: x.moveRaw, attackDelay: x.attackDelay, rawDelay: x.rawDelay, swing: x.swing, aspd: 200 - x.attackDelay / 0.02,
        healCast, supportMult, vitHeal, hpStat: x.hpStat, skillMultFor: x.skillMultFor, weightsOf: x.weightsOf, procKind: x.procKind, cdFor: x.cdFor, doubleCast: x.doubleCast, isPlag: x.isPlag, towerPower: x.towerPower, tens: x.tens, notes: x.notes, buffMultFor: x.buffMultFor, graceOn: x.graceOn, elementOf: (sk) => elementOfSkill(x, sk), arrowMult, arrowBonus: x.arrowBonus, ammoDef: x.ammoDef, spheres: x.spheres, bankTens: x.bankTens, forgeTemp: x.forgeTemp, basicStat: x.basicStat,
        mild: !!((b.skills || {}).mild_wind || (b.skills || {}).mild_wind_x) };
      sh.analysis = analyse(sh);
      return sh;
    }

    // ---------- caps & diminishing returns (from the code paths listed in docs/stats.md) ----------
    const overNote = (over) => (over > 0 ? over + " points above the cap count ×" + K.OVERSTAT_EFF + " (OVERSTAT_EFF). Wings refine raise the cap." : "Full value.");
    function rowsStats(sh, row) {
      for (const s of STATS) {
        const r = sh.statRaw(s), over = Math.max(0, r.base - sh.statCap) + Math.max(0, r.run - sh.statCap);
        row(s, { value: r.base + r.run, effective: sh.stats[s], cap: sh.statCap + " per part (base / run)", status: capStatus(over > 0, "soft"), note: overNote(over) });
      }
      const critOver = sh.critRaw > 1;
      row("crit", { value: sh.critRaw, effective: sh.crit, cap: "100%", status: capStatus(critOver, "converted"),
        note: critOver ? pctS(sh.critRaw - 1) + " above 100% becomes +" + pctS((sh.critRaw - 1) * K.CRIT_OVERFLOW_DMG) + " crit damage — nothing is lost." : "Below cap." });
      const ultraNote = sh.ultra ? "Ultra crit active: crits ×" + K.ULTRA_CRIT_BONUS + " more." : "×" + (K.ULTRA_CRIT_AT - sh.critDmg).toFixed(2) + " more crit damage unlocks ultra crits (×" + K.ULTRA_CRIT_BONUS + ").";
      row("crit_dmg", { value: sh.critDmg, effective: sh.critDmg, cap: "ultra at ×" + K.ULTRA_CRIT_AT + ", lethal at ×" + K.LETHAL_CRIT_AT, status: "ok", note: ultraNote });
      const sd = num(sh.mods.skill_dmg), sdSoft = sd > K.SKILL_DMG_FULL;
      row("skill_dmg", { value: sd, effective: skillDmgAmp(sd) - 1, cap: "+" + pctS(K.SKILL_DMG_FULL) + " full, then ×" + K.SKILL_DMG_MULT, status: capStatus(sdSoft, "soft"),
        note: sdSoft ? "Above +" + pctS(K.SKILL_DMG_FULL) + " every point counts ×" + K.SKILL_DMG_MULT + " (SKILL_DMG_MULT)." : "Full value up to +" + pctS(K.SKILL_DMG_FULL) + "." });
      const dragonNote = num(sh.effects.dragon) > 0 ? " Dragonology turns the lost part into skill damage." : "";
      row("haste", { value: sh.haste, effective: sh.softHaste, cap: "soft: h / (1 + h/" + K.HASTE_SOFT + ")", status: capStatus(sh.haste > 0.5, "soft"),
        note: "Each extra 10% haste now gives " + pctS(softHaste(sh.haste + 0.1) - sh.softHaste) + " real haste." + dragonNote });
    }
    function rowsCaps(sh, row) {
      const overK = num(sh.effects.amp) > 0 ? K.AMP_OVERFLOW_DMG : K.AREA_OVERFLOW_DMG;
      row("area", { value: sh.areaRaw, effective: Math.min(sh.areaCap, sh.areaRaw), cap: pctS(sh.areaCap), status: capStatus(sh.areaOver > 0, "converted"),
        note: sh.areaOver > 0 ? pctS(sh.areaOver) + " over the cap becomes ×" + (1 + sh.areaOver * overK).toFixed(2) + " skill base damage." : "Below cap." });
      const durOver = sh.durationRaw > K.DURATION_MAX;
      row("duration", { value: sh.durationRaw, effective: Math.min(K.DURATION_MAX, sh.durationRaw), cap: pctS(K.DURATION_MAX),
        status: capStatus(durOver, "converted"), note: durOver ? "Overflow ×" + K.DURATION_OVERFLOW_DMG + " → skill base damage." : "Below cap." });
      const mvpNote = "Bosses ignore " + pctS(K.BOSS_FLEE_IGNORE) + ", MVPs " + pctS(K.MVP_FLEE_IGNORE);
      const dodgeOver = sh.dodgeRaw > K.FLEE_CAP;
      row("dodge", { value: sh.dodgeRaw, effective: Math.min(K.FLEE_CAP, sh.dodgeRaw), cap: pctS(K.FLEE_CAP), status: capStatus(dodgeOver, "wasted"),
        note: dodgeOver ? pctS(sh.dodgeRaw - K.FLEE_CAP) + " wasted. " + mvpNote + "." : mvpNote + "; mechanics can't be dodged." });
      row("perfect_dodge", { value: sh.pdodgeRaw, effective: Math.min(K.PERFECT_DODGE_CAP, sh.pdodgeRaw), cap: pctS(K.PERFECT_DODGE_CAP), status: capStatus(sh.pdodgeRaw > K.PERFECT_DODGE_CAP, "wasted"), note: "From LUK; dodges everything, mechanics too." });
      if (num(sh.effects.block) > 0) row("block", { value: sh.blockRaw, effective: Math.min(K.BLOCK_MAX, sh.blockRaw), cap: pctS(K.BLOCK_MAX), status: capStatus(sh.blockRaw > K.BLOCK_MAX, "wasted"),
        note: sh.blockRaw ? "Shield refine adds " + pctS(K.BLOCK_PER_REFINE) + "/level." : "Needs a shield equipped." });
      const floor = sh.rawDelay < K.MIN_ATTACK_DELAY;
      row("aspd", { value: num(sh.mods.aspd), effective: sh.aspd, cap: K.MIN_ATTACK_DELAY + "s per attack", status: capStatus(floor, "converted"),
        note: floor ? "Delay floor reached: extra speed becomes ×" + sh.swing.toFixed(2) + " hits per attack (soft above " + K.SWING_SOFT_FROM + ")." : (1 / sh.attackDelay).toFixed(2) + " attacks/s. ASPD bonus has diminishing returns above +80%." });
    }
    function rowsDefence(sh, row) {
      const cutOf = (d) => Math.max(0, d) / (Math.max(0, d) + K.DEF_K);
      row("armor", { value: sh.armor, effective: sh.armor / (Math.max(0, sh.armor) + K.DEF_K), cap: "Def / (Def + " + K.DEF_K + ")", status: "soft",
        note: "Damage taken −" + pctS(cutOf(sh.armor)) + "; next +10 Def → −" + pctS((sh.armor + 10) / (sh.armor + 10 + K.DEF_K)) + "." });
      for (const [k, label] of [["grade_mech", "mechanic damage cut"], ["grade_hit", "damage cut"]]) {
        const v = num(sh.mods[k]);
        if (v) row(k, { value: v, effective: Math.min(0.5, v), cap: "50%", status: capStatus(v > 0.5, "wasted"), note: label + ", capped at 50%." });
      }
      const vc = K.VIT_DMG_CUT * sh.stats.vit;
      row("vit_cut", { value: vc, effective: Math.min(K.VIT_DMG_CUT_MAX, vc), cap: pctS(K.VIT_DMG_CUT_MAX), status: capStatus(vc > K.VIT_DMG_CUT_MAX, "wasted"), note: "Damage cut from VIT." });
      row("max_hp_pct", { value: num(sh.mods.max_hp_pct), effective: sh.maxHp, cap: "none (linear)", status: "ok", note: "Max HP " + Math.round(sh.maxHp).toLocaleString("en") + ". Also feeds HP-scaling skills via HP^" + K.HP_STAT_POW + "." });
      row("move", { value: sh.moveRaw, effective: sh.move, cap: sh.moveCap + " (max_move_speed: " + K.MOVE_SPEED_MAX + ", " + K.MOVE_SPEED_MAX_MOUNTED + " mounted, Kafra Star ×" + (1 + num((DB.KAFRA_WALK || {}).star_over)) + ")", status: capStatus(sh.moveRaw > sh.moveCap, "wasted"), note: "Move speed in units/s." + (sh.gallop > 0 ? " Sleipnir gallop +" + pctS(sh.gallop) + " damage while moving." : "") });
    }
    function healRow(sh, row) {
      const hp = num(sh.effects.heal_power);
      if (!hp && !sh.healCast) return;
      let note = "Linear: no cap on the heal itself, but healing above missing HP is lost (Player.heal).", status = "ok";
      if (sh.healCast && num(sh.effects.u_bishop) > 0) {
        const capAt = sh.maxHp * K.U_BISHOP_HEAL_CAP, need = capAt / (sh.healCast / (1 + hp)) - 1;
        note += " Bible of the Fallen Bishop converts at most " + pctS(K.U_BISHOP_HEAL_CAP) + " max HP per heal (uniques.gd:692): your Heal is " + Math.round(sh.healCast).toLocaleString("en") + " vs cap " + Math.round(capAt).toLocaleString("en") + " → heal_power above " + pctS(Math.max(0, need)) + " adds nothing to Bible damage.";
        if (sh.healCast > capAt) status = "wasted";
      } else if (sh.healCast) note += " Your Heal: " + Math.round(sh.healCast).toLocaleString("en") + " per cast.";
      row("heal_power", { value: hp, effective: hp, cap: "see note", status, note });
    }
    function rowsSupport(sh, row) {
      const bp = num(sh.effects.buff_power);
      if (bp) row("buff_power", { value: bp, effective: bp * K.BUFF_POWER_DMG_SHARE, cap: "damage keys at " + K.BUFF_POWER_DMG_SHARE * 100 + "%", status: "soft",
        note: "Full on non-damage buff values; only " + K.BUFF_POWER_DMG_SHARE * 100 + "% on damage keys (" + DB.BUFF_POWER_DMG_KEYS.join(", ") + ")." });
      const sf = num(sh.effects.spell_focus);
      if (sf) row("spell_focus", { value: sf, effective: Math.min(1, sf), cap: "100%", status: capStatus(sf > 1, "wasted"), note: "Trades cooldown haste for damage (focus_dmg)." });
      healRow(sh, row);
      const dbl = num(sh.effects.double), top = KP.DOUBLE_MAX_HITS || 9;
      if (dbl) row("double", { value: dbl, effective: Math.min(dbl, top), cap: top + " extra hits", status: capStatus(dbl > top, "wasted"), note: "Basic attack extra hits: floor(chance) + 1 more with the remainder." });
    }
    function analyse(sh) { // caps & diminishing returns (from the code paths listed in docs/stats.md)
      const rows = {};
      const row = (key, o) => { rows[key] = Object.assign({ key, status: "ok" }, o); };
      rowsStats(sh, row); rowsCaps(sh, row); rowsDefence(sh, row); rowsSupport(sh, row);
      return rows;
    }

    // ---------- one skill hit (Skills.cast v() + World.damage_enemy) ----------
    // ---------- one skill hit (Skills.cast v() + World.damage_enemy), stage by stage ----------
    function songSteps(h) { // song_power: song_cast (Bis) × (1 + song_dmg) × chorus
      const { s, fx, g, id, mul } = h;
      if (!s.song) return;
      if (g.bis) mul("song cast during Bis", K.BIS_MULT + (fx.lg_whip ? K.LG_WHIP_BIS * num(g.songs_n) : 0));
      mul("song_dmg", 1 + num(fx.song_dmg));
      if (["dissonance", "scream"].includes(baseSkill(id))) mul("chorus (" + Math.max(1, num(g.songs_n)) + " songs)", 1 + K.CHORUS_DMG * Math.max(0, num(g.songs_n) - 1));
    }
    function ninjaSteps(h) {
      const { sh, s, fx, g, mul } = h, own = !h.proc; // the ninja part skips autocasts (skills.gd:151); charms do not
      if (own && sh.b.class === "ninja" && s.thrown && (sh.b.skills || {}).mirror_image_x && num(g.mirrors) > 0) mul("mirror images ×" + g.mirrors, 1 + num(g.mirrors) * skillValue("mirror_image_x", "mult", sh.b.skills.mirror_image_x));
      if (own && sh.b.class === "ninja" && s.ninjutsu && s.element === "fire") mul("fire ninjutsu burn_power", 1 + num(fx.burn_power));
      if (s.ninjutsu && num(g.charms) > 0) mul("charms ×" + g.charms, 1 + (K.CHARM_DMG + num(fx.charm_dmg)) * num(g.charms));
    }
    function zenySteps(h) { // cart skills (skills.gd:879 _zeny_mult): run zeny, bank zeny, Mammonite early bonus
      const { sh, s, fx, mul } = h;
      const runZ = num(sh.b.run_zeny), bankM = 1 + Math.min(K.BANK_POWER_MAX, K.BANK_POWER * sh.bankTens), mam = (s.name || "").startsWith("Mammonite");
      if (fx.lg_mammon && mam) mul("Golden Axe: run zeny × bank", (1 + Math.min(K.GOLDEN_AXE_RUN_MAX, runZ / K.CART_ZENY_STEP)) * bankM);
      if (s.zeny_power) mul("run zeny", 1 + Math.min(K.CART_ZENY_MAX, runZ / K.CART_ZENY_STEP));
      if (s.bank_power) mul("bank zeny", bankM);
      if (mam) mul("Mammonite early levels", 1 + EN.Skills.MAMMONITE_EARLY * Math.min(1, Math.max(0, 1 - (sh.b.level - 1) / (EN.Skills.MAMMONITE_EARLY_LEVEL - 1))));
    }
    function baseSteps(h) { // the v("damage") modifiers and per-skill multipliers, in the game's order
      const { sh, s, fx, id, mul } = h;
      songSteps(h);
      if (s.magic && num(fx.amp) > 0) mul("Mystical Amplification (1+amp)", 1 + fx.amp);
      ninjaSteps(h);
      if (!h.proc && DB.ROGUE_JOBS.includes(sh.job.id) && sh.isPlag(id)) mul("Rogue copy", 1 + K.ROGUE_COPY_DMG); // not on autocasts (skills.gd:145)
      // Paladin EX skills add HP and Def to their damage (skills.gd:161): + scaling_hp × tank_hp + armor × tank_def
      if (s.tank_hp && h.base > 0) mul("+ " + s.tank_hp + " × max HP + " + s.tank_def + " × Def", 1 + (sh.maxHp * s.tank_hp + sh.armor * s.tank_def) / h.base);
      // shield skills (player.gd:2484 shield_mult, used by paladin.gd:299 and skills.gd:1356): 1 + scale × refine + 0.15 × (rank − 1)
      const shield = sh.b.gear && sh.b.gear.shield;
      if (s.shield_scale && shield) mul("shield +" + num(shield.refine) + " rank " + shieldRank(shield) + " grade " + num(shield.grade), 1 + s.shield_scale * num(shield.refine) + K.SHIELD_RANK_DMG * (shieldRank(shield) - 1) + EN.paladin.V2_SHIELD_GRADE * num(shield.grade)); // player.gd:2489
      // Spiral Pierce (skills.gd:416 × spiral_power, player.gd:2877): +SPIRAL_REFINE per weapon refine, × (1 + spiral_dmg)
      if (s.type === "drill") mul("Spiral power (weapon +" + num((sh.b.gear.weapon || {}).refine) + ", spiral_dmg)", (1 + K.SPIRAL_REFINE * num((sh.b.gear.weapon || {}).refine)) * (1 + num(fx.spiral_dmg)));
      if (s.stance === true && !h.proc) { // skills.gd:2314 _kick: × (1 + stance_over), the stance chance past 100% (player.gd:4986)
        const over = Math.max(0, skillValue(id, "stance_chance", h.level) + num(fx.stance) - 1);
        if (over > 0) mul("Stance chance over 100% (Kihop)", 1 + over);
      }
      mul("arrow / thrown mult (skills.gd:80)", sh.arrowMult(s));
      zenySteps(h);
      if (h.proc) mul("banked autocasts (proc_bake, skills.gd:165)", h.proc.held);
    }
    function elementsOf(h) { // random elements average; melee_element → basic_element → Mild Wind; Rudra: neutral arrows → holy (skills.gd:2175)
      const { sh, s, fx, id, t } = h;
      let els = s.elements && !s.uses_arrows ? s.elements : [sh.elementOf(s)];
      if (sh.mild && !s.element && !s.magic && MELEE_TYPES.includes(s.type)) els = [bestMild(t)];
      if (fx.lg_rudra != null && baseSkill(id) === "arrow_shower" && els[0] === "neutral") els = ["holy"];
      return els;
    }
    function chainSteps(h) { // the target chain, the job engine, lance and summon multipliers (main.gd:6576-6881)
      const { sh, s, fx, id, t, mul } = h;
      const tag = h.proc ? h.proc.tag : id;
      const tms = h.els.map((e) => targetMults(sh, t, e, h.proc ? { tag, proc: true } : { bossDmg: s.boss_dmg ?? 1, tag: id })); // same target chain as every other hit
      h.tm = tms[0];
      for (const [l, fct] of h.tm.steps) mul(l, fct);
      h.el = tms.reduce((acc, x) => acc + x.m * x.el, 0) / tms.length / h.tm.m; // random element: average
      for (const [l, fct] of jobMult(sh, tag, "skill", t).steps) mul(l, fct);
      if (h.proc) return;
      // lance multipliers belong to kind_mult in the game (main.gd:6867-6871); shown as steps, same product
      if (s.lance && sh.b.riding) mul("lance skill mounted", K.MOUNT_LANCE);
      if (s.lance && sh.b.gear && sh.b.gear.weapon && weaponKind(sh.b.gear.weapon.id) === "spear") mul("lance skill with a spear", K.SPEAR_LANCE);
      if ((DB.SUMMON_TAGS || []).includes(id) && !isSummonSkill(s)) {
        mul("summon_power (1 + summon_dmg)", 1 + num(fx.summon_dmg));
        mul("_core_summon (boss bonus, swing overflow)", summonCore(sh, t));
      }
    }
    function hitCount(h) { // count + Shield Chain hops (paladin.gd:294) + legend / one-target rules
      const { sh, s, fx, id, level, g, lg } = h;
      let count = s.count != null ? skillValue(id, "count", level) + num(sh.mods.count) : 1;
      if (s.type === "shield_chain") {
        const stored = s.evolved ? Math.min(EN.paladin.CHAIN_STORE, num(g.chain_store ?? EN.paladin.CHAIN_STORE)) : 0;
        const n = Math.max(1, Math.floor(count)) + Math.floor(num(fx.lg_chain)) + stored; // alone it hits the same target
        count = n + EN.paladin.V2_CHAIN_RAMP * n * (n - 1) / 2; // paladin.gd:375: hop k on the same target ×(1 + V2_CHAIN_RAMP × k), as hit-equivalents
      }
      return (lg.count ?? count) * lg.hits;
    }
    function comaOf(h) { // Coma (u_coma, main.gd:6931): own magic skill hits on non-bosses ×U_COMA_HIT_MULT (expected); on a boss the Coma uptime
      const { sh, s, fx, t } = h;
      if (t.boss) return comaBoss(sh, t);
      return s.magic && num(fx.u_coma) > 0 ? 1 + Math.min(1, fx.u_coma) * (K.U_COMA_HIT_MULT - 1) : 1;
    }
    function grenadeOf(h) { // Destroyer (lg_grenades, skills.gd:1127 → main.gd:8681): one grenade per hit monster, fire, ×DESTROYER_GRENADE_DMG, same tag
      const { sh, s, fx, t, id } = h;
      if (fx.lg_grenades == null || !s.grenades) return 0;
      const tf = targetMults(sh, t, "fire", { bossDmg: s.boss_dmg ?? 1, tag: id });
      const g = h.expected * K.DESTROYER_GRENADE_DMG * tf.m * tf.el / (h.tm.m * h.el);
      h.lg.notes.push(["Destroyer: a fire grenade on each hit monster (max " + K.DESTROYER_GRENADES + "), " + K.DESTROYER_FUSE + " s later, radius " + K.DESTROYER_GRENADE_RADIUS + " × √area", fmtN(g) + " expected (in DPS)"]);
      return g;
    }
    function asuraEchoOf(h) { // Hurricane Fury echo (main.gd:17565): the blast falls again ASURA_ECHO_DELAY s later at ×lg_asura_echo, one at a time
      const { fx, id, cd, casts } = h;
      if (!(num(fx.lg_asura_echo) > 0) || baseSkill(id) !== "asura_strike" || !cd) return 0;
      const per = Math.min(casts / cd, 1 / K.ASURA_ECHO_DELAY);
      h.lg.notes.push(["Hurricane Fury: ghost Asura " + K.ASURA_ECHO_DELAY + " s later at ×" + fx.lg_asura_echo + ", one at a time", per.toFixed(2) + " echoes/s (in DPS)"]);
      return h.expected * h.count * fx.lg_asura_echo * per;
    }
    // the same DPS split the way the game's damage meter splits it (main.gd:7164 _core_meter: the Coma extra goes to its own row u_coma;
    // tags of their own get their own rows: gungnir; same-tag extras stay in the skill's bar in game but are shown apart here)
    function meterParts(h) {
      const { s, t, id, expected, coma, count, echo, odin, grenade, dx, echoPerSec, fx } = h, rate = h.cd ? h.casts / h.cd : 0, plain = expected / coma, parts = [];
      const part = (name, hit, dps, meter, hits = 1) => { if (dps > 0 || hit > 0) parts.push({ name, hit, dps, meter, hits }); };
      const share = h.tm.comboShare || 0, sameBar = "in " + s.name + "'s bar in game (same tag)";
      part(s.name, plain * (1 - share), plain * (1 - share) * count * rate, "own bar (tag " + id + ")");
      if (share > 0) part("Status combo from " + s.name, plain * share, plain * share * count * rate, "own bar in game (status_combo): the part owed to the status / boss mark", count);
      const comaName = "Coma (Lich's Bone Wand)" + (t.boss ? " on a boss: ×" + K.U_COMA_BOSS_MULT + " uptime" : "");
      if (coma > 1) part(comaName, expected - plain, (expected - plain) * count * rate, "own bar in game (u_coma)", count);
      if (echo) part("Encyclopedia echo after " + s.name, expected * echo, expected * echo * count * rate, sameBar, count);
      if (odin) part("Judgement of Odin after " + s.name, odin.hit, odin.hit * odin.per * rate, "own bar in game (gungnir)");
      if (grenade) part("Destroyer grenade after " + s.name, grenade, grenade * rate, sameBar);
      if (dx.perCast) part("Catnip powder after " + s.name, dx.perCast, dx.perCast * rate, sameBar);
      if (dx.perSec(rate)) part("Spear Catnip Meteor after " + s.name, dx.perSec(rate) / Math.min(rate, 1 / K.DORAM_SPEAR_METEOR_GAP), dx.perSec(rate), "in Catnip Meteor's bar in game");
      if (echoPerSec) part("Ghost Asura (Hurricane Fury)", expected * count * fx.lg_asura_echo, echoPerSec, sameBar);
      return parts;
    }
    // proc = { kind, held, tag } for an autocast: same cast, its own kind (proc mult), bank and tag "proc:<skill>"
    // _roll_stance (player.gd:4966): the owned stance kicks of that kind in a random order, the first that passes its chance fires (Union:
    // always, on attack); on attack per basic hit (player.gd:3805), on hit per hit taken with a HIT_ICD gap (:5001); one kick per beat + rest
    function stanceEvery(sh, t, id) {
      const onHit = !!DB.SKILLS[id].on_hit, sk = sh.b.skills || {};
      const kicks = Object.keys(sk).filter((k) => sk[k] > 0 && DB.SKILLS[k] && DB.SKILLS[k].stance === true && !!DB.SKILLS[k].on_hit === onHit);
      const union = !onHit && (sh.b.powers || []).includes("union");
      const ch = kicks.map((k) => (union ? 1 : Math.min(1, skillValue(k, "stance_chance", sk[k]) + num(sh.effects.stance))));
      const shares = firstPass(ch), any = shares.reduce((a, x) => a + x, 0), i = kicks.indexOf(id);
      if (i < 0 || !(any > 0)) return null;
      const checks = onHit ? num((sh.b.engine || {}).hits_taken ?? 2) : basicAttack(sh, t).procChecksPerSec;
      const gap = onHit ? Math.max(K.HIT_ICD, K.STANCE_BEAT + K.STANCE_REST) : K.STANCE_BEAT + K.STANCE_REST;
      const rate = perSec(checks * any, gap) * shares[i] / any;
      return rate > 0 ? 1 / rate : null;
    }
    function skillHit(sh, id, level, target, proc) {
      const s = DB.SKILLS[id], t = target || {};
      const h = { sh, s, id, level, t, proc, fx: sh.effects, g: sh.b.engine || {}, base: skillValue(id, "damage", level) };
      const steps = [["skill_value(damage, Lv" + level + ")", h.base]];
      h.mul = (label, fct) => { if (fct !== 1) { h.base *= fct; steps.push([label, fct]); } };
      baseSteps(h);
      h.raw = h.base; // base_in of damage_enemy: the cast's value before the target chain
      h.els = elementsOf(h);
      const element = h.els.length > 1 ? h.els.join("/") : h.els[0];
      chainSteps(h);
      h.lg = legendCast(sh, id, s, s.count != null ? skillValue(id, "count", level) + num(sh.mods.count) : 1, level, t, !!proc);
      h.mul(h.lg.dmgLabel, h.lg.dmg);
      const kind = proc ? proc.kind : sh.skillMultFor(id);
      const critX = sh.critDmg * (sh.ultra ? K.ULTRA_CRIT_BONUS : 1);
      const after = h.tm.after;
      const normal = h.base * sh.dmgMult * kind * h.el * after;
      h.count = hitCount(h);
      h.cd = s.cooldown != null ? skillValue(id, "cooldown", level) * sh.cdFor(id) * h.lg.cd : null;
      if (s.stance === true && !proc) h.cd = stanceEvery(sh, target || {}, id); // main.gd:8097 a stance kick only comes from the stance roll
      const dc = sh.doubleCast(id);
      h.casts = 1 + Math.min(dc.chance, dc.maxCasts); // expected casts per trigger
      h.coma = proc ? comaBoss(sh, t) : comaOf(h); // the per-hit Coma is for own casts only (uniques.gd:3759); a boss in Coma takes ×2 from all
      h.expected = normal * (1 + h.tm.crit * (critX - 1)) * h.coma;
      // Encyclopedia echo (lg_quake, main.gd:7013 _encyclo_echo): Earth Spike / Heaven's Drive hit again 0.5 s later at 60 %
      h.echo = h.fx.lg_quake && ["earth_spike", "heavens_drive"].includes(baseSkill(id)) ? K.ENCYCLO_ECHO : 0;
      // elemental combo (main.gd _wiz_combo): reaction = react × COMBO_MULT × (1+combo_dmg), then hits again as wiz_combo (INT mult)
      const comboOn = comboOnFor(sh) && s.magic && DB.COMBO_ELEMENTS.includes(element);
      h.odin = gungnir(sh, id, level, t, h.els, Math.max(1, Math.floor(h.lg.count0))); // one strike per spear thrown, not per hit
      h.grenade = grenadeOf(h);
      h.dx = doramExtras(sh, id, s, level, t, h.expected, h.lg.notes);
      const odinSum = (h.odin ? h.odin.hit * h.odin.per : 0) + h.grenade + h.dx.perCast;
      h.echoPerSec = proc ? 0 : asuraEchoOf(h);
      const parts = meterParts(h);
      const dps = h.cd ? (h.expected * (1 + h.echo) * h.count + odinSum) * h.casts / h.cd + h.echoPerSec + h.dx.perSec(h.casts / h.cd) : null;
      const react = h.base * h.tm.pre / (h.tm.m * h.tm.again);
      const perCast = h.expected * (1 + h.echo) * h.count + odinSum;
      return { id, element, react, perCast, raw: h.raw, base: h.base, steps, kind, el: h.el, after, dmgMult: sh.dmgMult, normal, crit: normal * critX, expected: h.expected, count: h.count, cd: h.cd, double: dc.chance, casts: h.casts, comboOn, coma: h.coma, echo: h.echo, odin: h.odin, notes: h.lg.notes, parts, dps };
    }

    // legendary bows and the Lyre change how often / how many times a skill hits (one target)
    const bisPeriod = (sh) => Math.max(2, K.BIS_EVERY - num(sh.effects.bis_faster)) * K.BEAT_TIME; // player.gd:5758, 5658
    const ownsSong = (sh) => Object.keys(sh.b.skills || {}).some((k) => (DB.SKILLS[k] || {}).song);
    function stabWeight(sh, s, i) { // one stab relative to a plain one (main.gd:9947-9958)
      if (!s.escalate) return 1 + 0.18 * i;
      const critX = sh.critDmg * (sh.ultra ? K.ULTRA_CRIT_BONUS : 1), k = Math.min(i, K.BACKSTAB_X_GROWTH_CAP);
      return Math.pow(K.BACKSTAB_X_GROWTH, k) * (1 + Math.min(1, sh.crit + K.BACKSTAB_X_CRIT * k) * (critX * Math.pow(K.BACKSTAB_X_CRIT_DMG, k) - 1)) / (1 + Math.min(1, sh.crit) * (critX - 1));
    }
    // the target's hit radius (enemy.gd:278 def.radius, :321 ×MVP_RADIUS for MVPs; 0.4 default, enemy.gd:13)
    function targetRadius(t) {
      const m = t && t.monster && DB.MONSTERS[t.monster];
      if (!m || m.radius == null) return 0.4;
      return m.radius * (m.mvp ? K.MVP_RADIUS : 1);
    }
    // hits per cast on ONE target, by skill type (skills.gd): where count means "how many different targets", a lone target takes one
    const ONE_TARGET_TYPES = ["radial", "aoe_target", "ground", "cart_cannon", "ice_trail", "falcon"]; // skills.gd:1338 (one shot aims at it), 1580, 1816, 1835, 407, 2213, 2240
    const typeHits = (id, level) => Math.max(1, Math.floor(skillValue(id, "hits", level)));
    function rainHits(sh, s, id, level, count, R) { // main.gd:12822 arrow_rain: one arrow on the target, the rest on a sunflower in the area; ≤ max_hits per monster per rain
      const n = Math.floor(count), free = n - 1, area = skillValue(id, "area", level) * sh.areaMult, reach = num(s.hit_radius || 1) * Math.sqrt(sh.areaMult) + R;
      let inside = n > 0 ? 1 : 0;
      for (let k = 0; k < free; k++) if (area * Math.sqrt((k + 0.5) / free) <= reach) inside++;
      const cap = num(s.max_hits) > 0 ? num(s.max_hits) : Infinity;
      return { count: Math.min(cap, inside), note: inside + " of " + n + " arrows land on it (hit " + reach.toFixed(2) + " m incl. its radius), capped at " + cap + " per rain (main.gd:12770)" };
    }
    function tornadoHits(sh, s, id, level) { // main.gd:11714: rounds = hits + round(AT_HEAT_HITS × heat), or the storm's rounds
      const heat = Math.min(1, num(sh.forgeTemp) / K.FORGE_TEMP_FULL), base = typeHits(id, level);
      const every = (s.storm ? num(s.storm_every || 0.22) : 0.22) / (1 + K.AT_HEAT_PACE * heat);
      const rounds = s.storm ? Math.max(base, Math.ceil(num(s.storm) / every)) : base + Math.round(K.AT_HEAT_HITS * heat);
      return { count: rounds, note: rounds + " rounds at forge heat " + heat.toFixed(2) };
    }
    const LONE_RULES = {
      jupitel: (sh, s, id, lv) => ({ count: typeHits(id, lv), note: "one target, " + typeHits(id, lv) + " hits (main.gd:11911)" }),
      gospel: (sh, s, id, lv) => { // player.gd:5483 _tick_gospel: a verse at 0.3 s then every `every` s while it lasts; 2 of the 8 verses smite
        const dur = skillValue(id, "duration", lv), ticks = dur >= 0.3 ? Math.floor((dur - 0.3) / num(s.every) + 1e-9) + 1 : 0;
        return { count: ticks * 2 / 8, note: ticks + " verses in " + dur + " s, a smite is 2 of 8 (player.gd:5489)" };
      },
      acid_terror: (sh, s, id, lv) => ({ count: typeHits(id, lv), note: "one target, " + typeHits(id, lv) + " hits (skills.gd:1709)" }),
      drill: (sh, s, id, lv) => ({ count: typeHits(id, lv), note: typeHits(id, lv) + " drills (main.gd:11885)" }),
      boomerang: (sh, s, id, lv, count) => ({ count: count * 2, note: "each spear hits out and back (main.gd:11099)" }),
      axe_tornado: (sh, s, id, lv) => tornadoHits(sh, s, id, lv),
      bolt: (sh, s, id, lv, count, R) => ("rain" in s ? rainHits(sh, s, id, lv, count, R) : null),
      huuma_storm: (sh, s, id, lv, count, R) => dropHits(Math.floor(count), skillValue(id, "area", lv) * Math.sqrt(sh.areaMult) * 0.8, num(s.hit_area) * Math.sqrt(sh.areaMult) + R), // skills.gd:1452
      petal_rain: (sh, s, id, lv, count, R) => dropHits(Math.floor(count), skillValue(id, "area", lv) * sh.areaMult * 0.7, num(s.hit_area) * Math.sqrt(sh.areaMult) + R), // skills.gd:1489
      doram: (sh, s, id, lv, count, R) => (s.doram === "lunatic" // doram.gd:438, count + summon_count (doram.gd:46)
        ? dropHits(Math.max(1, Math.floor(count) + Math.floor(num(sh.effects.summon_count))), skillValue(id, "area", lv) * Math.sqrt(sh.areaMult) * 0.7, num(s.hit_area || 1.4) * Math.sqrt(sh.areaMult) + R) : null),
    };
    function loneHits(sh, s, id, level, count, R) {
      if (ONE_TARGET_TYPES.includes(s.type)) return { count: 1, note: "count = targets: one on a lone target" };
      const rule = LONE_RULES[s.type];
      return rule ? rule(sh, s, id, level, count, R) : null;
    }
    const LEGEND_CAST = [
      (sh, bs, s, out) => {
        const l = loneHits(sh, s, out.id, out.level, num(out.count0), out.radius);
        if (!l) return;
        out.count = l.count;
        out.notes.push(["Hits on one target", l.note]);
      },
      (sh, bs, s, out) => { // main.gd:11884 Spiral Pierce: ×boss_mult on bosses
        if (s.boss_mult && out.boss) { out.dmg *= s.boss_mult; out.dmgLabel = (out.dmgLabel ? out.dmgLabel + ", " : "") + "boss_mult (bosses)"; }
      },
      (sh, bs, s, out) => { // uniques.gd:1141 Ifrit fury: U_VOLCANO_FURY_TIME s of cut_cooldowns(delta × U_VOLCANO_HASTE) after each eruption; expected uptime
        if (sh.effects.u_volcano == null || s.cooldown == null) return;
        const rate = volcanoRate(sh), period = rate > 0 ? num(sh.effects.u_volcano) / Math.min(rate, 1 / K.U_VOLCANO_GAP) : Infinity;
        const up = Math.min(1, K.U_VOLCANO_FURY_TIME / period);
        out.cd *= 1 / (1 + K.U_VOLCANO_HASTE * up);
        out.notes.push(["Ifrit Mask fury: +" + K.U_VOLCANO_HASTE * 100 + "% cooldown speed " + pctOf(up) + " of the time", "cooldown ×" + (1 / (1 + K.U_VOLCANO_HASTE * up)).toFixed(3)]);
      },
      (sh, bs, s, out) => { // doram.gd:435 Bunny Charm: stun chance ×2 (non-bosses), each stun (max DORAM_CARROT_RAINS_MAX per cast) rains DORAM_CARROT_RAIN more carrots
        if (sh.effects.lg_carrot_stun == null || bs !== "lunatic_carrot_beat") return;
        const n = out.count ?? Math.floor(num(out.count0)), p = Math.min(1, 2 * num(s.stun_chance)); // carrots that land on it
        const N = Math.max(1, Math.floor(num(out.count0))); // each of the N carrots lands with n / N and stuns with p; the cap is per cast
        const rains = out.boss ? 0 : binomMinMean(N, Math.min(1, n / N) * p, K.DORAM_CARROT_RAINS_MAX); // rain carrots (±0.6 m) always land (hit ≥ 1.4 m)
        out.count = n + rains * K.DORAM_CARROT_RAIN;
        out.notes.push(["Bunny Charm: stun ×2, " + rains.toFixed(2) + " carrot rains × " + K.DORAM_CARROT_RAIN + (out.boss ? " (bosses are never stunned)" : ""), "count " + out.count.toFixed(2) + " (in DPS)"]);
      },
      (sh, bs, s, out) => { // main.gd:8182 / skills.gd:2434 Sky Leap Boots: +LG_FKICK_BOUNCES rebounds ×LG_FKICK_GROW each, only to monsters not yet kicked
        if (sh.effects.lg_fkick != null && s.type === "flying_kick")
          out.notes.push(["Sky Leap Boots: " + K.LG_FKICK_BOUNCES + " more rebounds, ×" + K.LG_FKICK_GROW + " each", "other monsters only (not in DPS)"]);
      },
      (sh, bs, s, out) => { // skills.gd:1267 Murasame: each Mirror Image shadow throws one shot worth count × LG_MIRROR_DMG (non-hitscan thrown projectiles)
        const mirrors = num((sh.b.engine || {}).mirrors);
        if (sh.effects.lg_mirror == null || !s.thrown || s.type !== "projectile" || s.hitscan || mirrors <= 0) return;
        out.hits *= 1 + K.LG_MIRROR_DMG * mirrors;
        out.notes.push(["Murasame: " + mirrors + " shadows throw with you at ×" + K.LG_MIRROR_DMG, "×" + (1 + K.LG_MIRROR_DMG * mirrors).toFixed(2) + " hits (in DPS)"]);
      },
      (sh, bs, s, out) => { // Back Stab on a lone target (skills.gd:237-256, main.gd:9947-9995): stab i ×(1 + 0.18 i), EX ×1.45^min(i,7) with +0.1 crit and ×1.12 crit dmg per step; repeats ×BS_REPEAT (Ginnungagap ×LG_BACKSTAB_REPEAT)
        if (bs !== "back_stab") return;
        const fx = sh.effects, extra = num(sh.mods.count), lg = fx.lg_backstab != null;
        let stabs = Math.max(1, Math.floor(num(out.count0)) - extra + Math.min(extra, K.BS_EXTRA_STABS));
        if (lg) stabs = Math.max(stabs, s.evolved ? K.LG_BACKSTAB_EVOLVED : K.LG_BACKSTAB_HITS + num(out.level));
        if (s.evolved) { // LUK adds jumps: chance luk/(luk+BS_LUK_K), ×BS_LUK_FADE each time
          let c = sh.stats.luk / (sh.stats.luk + K.BS_LUK_K), p = 1, more = 0;
          for (let k = 0; k < 40 && p > 1e-6; k++) { p *= c; more += p; c *= K.BS_LUK_FADE; }
          stabs += more;
        }
        const rep = lg ? K.LG_BACKSTAB_REPEAT : K.BS_REPEAT;
        let sum = 0;
        for (let i = 0; i < Math.ceil(stabs); i++) sum += Math.min(1, stabs - i) * stabWeight(sh, s, i) * (i > 0 ? rep : 1);
        out.count = sum;
        out.notes.push(["Back Stab on a lone target: " + stabs.toFixed(2) + " stabs" + (lg ? " (Ginnungagap)" : "") + ", repeats ×" + rep, "≈ " + sum.toFixed(2) + " × one stab (in DPS)"]);
      },
      (sh, bs, s, out) => { // skills.gd:2170: the whole rain falls LG_RUDRA_WAVES times
        if (sh.effects.lg_rudra == null || bs !== "arrow_shower") return;
        out.hits = Math.max(K.LG_RUDRA_WAVES, num(s.waves) || 1);
        out.notes.push(["Rudra Bow: the rain falls " + out.hits + " times, " + K.LG_RUDRA_WAVE + " s apart", "×" + out.hits + " hits (in DPS)"]);
      },
      (sh, bs, s, out) => { // skills.gd:1210: +LG_DS_BOUNCES bounces, alone it bounces on the same target, ×LG_DS_GROW each (main.gd:13048, 12797)
        if (sh.effects.lg_ds == null || !s.hitscan || s.cast_fx !== "flash") return;
        const bounces = Math.floor(num(s.pierce)) + K.LG_DS_BOUNCES;
        let sum = 0;
        for (let k = 0; k <= bounces; k++) sum += out.proc ? 1 : Math.pow(K.LG_DS_GROW, k); // an autocast folds its arrows and drops bounce_grow (skills.gd:1224)
        out.hits = sum;
        out.notes.push(["Ballista: " + bounces + " bounces back on the target, ×" + K.LG_DS_GROW + " each", "×" + sum.toFixed(2) + " per arrow (in DPS)"]);
      },
      (sh, bs, s, out) => { // skills.gd:1834 _fire_ring: LG_RING_SEGMENTS walls around you (+2 EX), ×LG_RING_DMG, ×LG_RING_TIME duration
        if (sh.effects.lg_firewall == null || bs !== "fire_wall") return;
        out.dmg = K.LG_RING_DMG; out.dmgLabel = "Mighty Staff fire ring"; out.count = 1;
        out.notes.push(["Mighty Staff: " + (K.LG_RING_SEGMENTS + (s.evolved ? 2 : 0)) + " walls in a ring at " + K.LG_RING_RADIUS * (s.evolved ? 1.25 : 1) + " × √area around you", "one wall on a lone target (count 1)"]);
      },
      (sh, bs, s, out) => { // skills.gd:1323: two side lines at ±LG_FALKEN_ANGLE rad, ×LG_FALKEN_SIDE; they mostly pass beside a lone target
        if (sh.effects.lg_falken != null && bs === "sharp_shooting")
          out.notes.push(["Falken Blitz: 2 side shots at ±" + K.LG_FALKEN_ANGLE + " rad", "×" + K.LG_FALKEN_SIDE + " each, mostly other targets (not in DPS)"]);
      },
      (sh, bs, s, out) => { // encore.gd:160: every Bis cuts cooldowns LG_LYRE_CUT s, capped at CHAIN_CUT_MAX of the cooldown (player.gd:5442)
        if (sh.effects.lg_lyre == null || !ownsSong(sh) || s.cooldown == null) return;
        const p = bisPeriod(sh);
        out.cd = Math.max(1 - K.CHAIN_CUT_MAX, p / (p + K.LG_LYRE_CUT));
        out.notes.push(["Lyre of Bragi: −" + K.LG_LYRE_CUT + " s cooldown every Bis (" + p + " s)", "cooldown ×" + out.cd.toFixed(3)]);
      },
    ];
    function legendCast(sh, id, s, count0, level, t, proc) {
      const out = { hits: 1, cd: 1, dmg: 1, dmgLabel: "", count: null, notes: [], count0, level, boss: !!t.boss, radius: targetRadius(t), id, proc };
      for (const rule of LEGEND_CAST) rule(sh, id.replace(/_x$/, ""), s, out);
      return out;
    }

    // Doram legends that add hits to a cast (doram.gd:478 spear_meteor, :500 catnip_powder; skills.gd:1605-1609)
    function doramExtras(sh, id, s, level, t, expected, notes) {
      const fx = sh.effects, sk = sh.b.skills || {}, out = { perCast: 0, perSec: () => 0 };
      const meteorHit = (base, element, tag) => { const tm = targetMults(sh, t, element, { tag }); return base * tm.m * jobMult(sh, tag, "skill", t).m * sh.dmgMult * sh.skillMultFor(tag) * tm.el * tm.after * critAvg(sh, tm); };
      if (s.catnip && fx.lg_catnip_powder != null) { // a cloud per meteor: DORAM_POWDER_DMG of its damage every DORAM_POWDER_TICK s for DORAM_POWDER_TIME s, earth (one on a lone target)
        const ticks = Math.round(K.DORAM_POWDER_TIME / K.DORAM_POWDER_TICK), base = skillValue(id, "damage", level) * (s.magic && num(fx.amp) > 0 ? 1 + fx.amp : 1);
        out.perCast += ticks * meteorHit(base * K.DORAM_POWDER_DMG, "earth", id);
        notes.push(["Leaf Talisman: catnip powder " + ticks + " ticks × " + K.DORAM_POWDER_DMG * 100 + "% (earth)", fmtN(out.perCast) + " per cast (in DPS)"]);
      }
      const mid = ["catnip_meteor_x", "catnip_meteor"].find((k) => sk[k]) || "";
      if (s.elements && num(fx.lg_spear_meteor) > 0 && mid) { // a Catnip Meteor of the spear's element, at most every DORAM_SPEAR_METEOR_GAP s; raw skill_value (no amp)
        const base = skillValue(mid, "damage", sk[mid]) * num(fx.lg_spear_meteor);
        let one = s.elements.reduce((a, e) => a + meteorHit(base, e, mid), 0) / s.elements.length;
        if (fx.lg_catnip_powder != null) one += Math.round(K.DORAM_POWDER_TIME / K.DORAM_POWDER_TICK) * meteorHit(base * K.DORAM_POWDER_DMG, "earth", mid);
        out.perSec = (castRate) => one * Math.min(castRate, 1 / K.DORAM_SPEAR_METEOR_GAP);
        notes.push(["Magic Foxtail: a Catnip Meteor per spear (max one per " + K.DORAM_SPEAR_METEOR_GAP + " s)", fmtN(one) + " each (in DPS)"]);
      }
      return out;
    }

    // Judgement of Odin (lg_gungnir, main.gd:11116 gungnir_strike): every spear of Spear Boomerang (main.gd:11092) and every
    // Spiral Pierce cast (skills.gd:419) strikes for skill damage × GUNGNIR_MULT (main.gd:11145) with tag "gungnir":
    // not a skill, so plain skill_mult (player.gd:2264, 1934) and no card bonus; always a lance (main.gd:6559); basic element
    function gungnir(sh, id, level, t, els, count) {
      const s = DB.SKILLS[id];
      if (sh.effects.lg_gungnir == null || !["boomerang", "drill"].includes(s.type)) return null;
      const tms = els.map((e) => targetMults(sh, t, e, { tag: "gungnir" }));
      const tm = tms[0];
      let kind = (sh.skillBase + K.INT_SKILL_DMG * Math.max(sh.stats.str, sh.stats.int)) * sh.skillAmp;
      if (sh.b.riding) kind *= K.MOUNT_LANCE; // main.gd:6866
      if (sh.b.gear && sh.b.gear.weapon && weaponKind(sh.b.gear.weapon.id) === "spear") kind *= K.SPEAR_LANCE; // main.gd:6869
      const hit = skillValue(id, "damage", level) * K.GUNGNIR_MULT * tms.reduce((a, x) => a + x.m * x.el, 0) / tms.length
        * jobMult(sh, "gungnir", "skill", t).m * sh.dmgMult * kind * tm.after * critAvg(sh, tm);
      return { hit, kind, per: s.type === "boomerang" ? count : 1 }; // one strike per spear / per drill
    }

    // marginal value: % more expected damage on `skill` per +step of each key
    function marginal(b, skillId, keys) {
      const lv = (b.skills || {})[skillId];
      if (!lv) return {};
      const base = skillHit(sheet(b), skillId, lv, b.target).expected;
      const out = {};
      for (const [k, step] of keys) {
        let b2;
        if (STATS.includes(k)) { b2 = JSON.parse(JSON.stringify(b)); b2.stats[k].run = num(b2.stats[k].run) + step; }
        else b2 = Object.assign({}, b, { extra: Object.assign({}, b.extra, { [k]: num((b.extra || {})[k]) + step }) });
        out[k] = skillHit(sheet(b2), skillId, lv, b.target).expected / base - 1;
      }
      return out;
    }

    // ---------- shared target multipliers (damage_enemy, main.gd:6600-6775) ----------
    // what each target debuff is worth with THIS build (0 = the build has no source for it)
    // Roguemaster's Bow (lg_strip_arrow): every Double Strafe hit, own or autocast, strips like Full Strip, bosses too (main.gd:12981,
    // thief_arts.gd:564), at your Full Strip level or Lv MAX_SKILL_LEVEL if you don't have it
    function arrowStrip(sh, fs) {
      if (sh.effects.lg_strip_arrow == null) return 0;
      const sk = sh.b.skills || {}, ds = sk.double_strafe || sk.double_strafe_x || sh.procList.some((p) => p.skill === "double_strafe");
      if (!ds) return 0;
      return fs ? skillValue(fs, "strip_taken", sk[fs]) : skillValue("full_strip", "strip_taken", K.MAX_SKILL_LEVEL);
    }
    function debuffValues(sh, t) {
      const sk = sh.b.skills || {}, fx = sh.effects;
      const own = (id) => { if (sk[id + "_x"]) return id + "_x"; return sk[id] ? id : ""; };
      const at = (id, f) => (id ? skillValue(id, f, sk[id]) : 0);
      const dm = (id) => 1 + (id && sh.graceOn && sh.graceOn(id) ? num(fx.grace_debuff) : 0); // player.gd:2853 debuff_mult
      const fs = own("full_strip"), sg = own("signum_crucis"), pv = own("provoke"), lx = own("lex_aeterna"), es = own("eswoo");
      const acid = Math.max(num(fx.melt), ...["acid_terror", "acid_demonstration", "quagmire"].map((id) => at(own(id), "acid")));
      const bossFrail = sg && t.boss ? num(DB.SKILLS[sg].boss_frail) || 1 : 1;
      const frailK = sg && sh.buffMultFor ? sh.buffMultFor("frail", sg) : 1;
      const signum = sg ? at(sg, "frail") * frailK * dm(sg) * bossFrail : 0;
      const night = t.boss ? K.U_GLOOM_BOSS : K.U_GLOOM_FRAIL;
      return {
        strip: Math.max(fs && (!t.boss || DB.SKILLS[fs].strip_boss) ? at(fs, "strip_taken") : 0, arrowStrip(sh, fs)), // thief_arts.gd:524 full_strip, :564 arrow_strip
        prey: sh.job.id === "sniper" && sk.steel_crow ? Math.min(K.PREY_MAX, num(t.prey)) * K.PREY_DMG : 0, // main.gd:13444 falcon_prey
        hunter: sh.cls.ammo === "arrows" ? K.HUNTER_MARK_DMG : 0, // main.gd:6721, arrows only
        acid, // main.gd:6725 acid_frail: Acid Terror / Demonstration / Quagmire / melt
        fear: Math.max(num(fx.intimidate), at(own("intimidate"), "intimidate")), // main.gd:9964, skills only
        signum, // main.gd:6732, ×SIGNUM_UNDEAD on undead/shadow
        night: fx.u_gloom == null ? 0 : night, // uniques.gd:1363
        provoke: pv ? at(pv, "vuln") * dm(pv) : 0, // skills.gd:486 v("vuln") × debuff_mult
        mark: es ? num(DB.SKILLS[es].mark) + num(fx.eswoo_vuln) : 0, // main.gd:10416
        lex: lx ? 1 + (at(lx, "mult") - 1) * dm(lx) : 0, // skills.gd:441 1 + (mult − 1) × debuff_mult; main.gd:6923, next skill hit only
      };
    }
    // again = the multipliers the game divides out before passing the hit to DoTs / reactions (main.gd:6804)
    // ---------- the target chain of one hit (main.gd:6576-6815), group by group in the game's order ----------
    function tmBoss(c) {
      const { t, opts, fx, mul } = c;
      if (opts.bossDmg && t.boss) mul("skill boss_dmg", opts.bossDmg, false);
      if (!(t.boss && t.status === "stun")) return; // main.gd:6656 Broken boss (stagger.gd BROKEN_DMG + wing_broken)
      mul("Broken boss (stunned)", 1 + EN.stagger.BROKEN_DMG + num(fx.wing_broken), false);
      if (opts.tag && DB.PUNISH_SKILLS[opts.tag]) mul("punish skill on Broken boss", 1 + K.PUNISH_DMG, true);
    }
    function tmPacts(c) {
      const { sh, t, mul, g } = c, pacts = sh.b.pacts || [];
      if (pacts.includes("vengeance") && num(g.hits_taken ?? 2) > 0) {
        const v = DB.PACTS.vengeance.vengeance, set = g.vengeance != null && g.vengeance !== "";
        const n = set ? Math.min(v.max, num(g.vengeance)) : v.max;
        mul("Vengeance ×" + n, 1 + v.per * n, true);
      }
      if (pacts.includes("agony")) mul("Agony (" + ailments(t) + " ailments)", 1 + DB.PACTS.agony.per_ill * ailments(t), true);
    }
    function tmUniques(c) { // Uniques.damage_mult / tiger_mult, Legends.damage_mult (not on DoT ticks)
      const { sh, fx, mul, g } = c, tg = (c.opts.tag || "").replace(/^proc:/, "");
      const orc = fx.u_orc == null ? 0 : Math.min(K.U_ORC_MAX, num(g.orc_near ?? 99) * num(fx.u_orc));
      const souls = fx.u_reaper == null ? 0 : Math.min(num(fx.u_reaper), num(g.souls ?? fx.u_reaper));
      if (orc + souls > 0) mul("unique stacks (Orc Hero " + orc.toFixed(2) + ", souls " + souls + ")", 1 + orc + K.U_SOUL_DMG * souls, false);
      const tiger = Math.min(K.U_TIGER_FURY_MAX, num(g.tiger));
      if (fx.u_tiger != null && (sh.b.powers || []).includes("tiger_rush") && num(g.tiger) > 0) mul("Tiger Footskin fury ×" + tiger, 1 + K.U_TIGER_FURY_DMG * tiger, false);
      if (fx.lg_track != null && (g.lg_mark ?? true)) mul("Crimson Bolt mark (lg_track)", 1 + num(fx.lg_track), false);
      const kills = num(g.bash_kills ?? K.LG_BASH_AT);
      if (fx.lg_bash != null && tg.startsWith("bash")) mul("Mysteltainn: " + kills + " Bash kills", 1 + Math.pow(Math.max(0, kills) / K.LG_BASH_AT, K.LG_BASH_POW), false);
      const fury = Math.min(K.LG_FURY_MAX, num(g.lg_fury ?? K.LG_FURY_MAX));
      if (fx.lg_berserk != null && (DB.LG_FURY_TAGS || []).includes(tg)) mul("Berserk Knuckle fury ×" + fury, 1 + K.LG_FURY_STEP * fury, false);
    }
    function tmKick(c) { // player.gd:4071 kick_mult, main.gd:6655
      const { sh, t, fx, mul, g } = c, kt = DB.SKILLS[(c.opts.tag || "").replace(/^proc:/, "")] || {};
      const kicking = sh.b.class === "taekwon" || kt.type === "kick" || kt.type === "flying_kick";
      if (c.tickSrc || !(num(fx.kick_fury) > 0) || !kicking) return;
      const fists = sh.job.id === "soul_linker" ? K.KICK_CAP_FISTS : 0;
      const cap = K.KICK_FURY_MAX + Math.floor(num(fx.kick_cap)) + fists; // kick_cap (player.gd:4055)
      const n = g.kick_streak != null && g.kick_streak !== "" ? Math.min(cap, num(g.kick_streak)) : cap;
      const bossK = t.boss ? K.KICK_FURY_BOSS : 1;
      mul("Kick fury ×" + n + (t.boss ? " (×" + K.KICK_FURY_BOSS + " vs boss)" : ""), 1 + num(fx.kick_fury) * n * bossK, false);
    }
    function tmTargetKind(c) {
      const { sh, t, fx, mul } = c, up = sh.b.upgrades || {}, upOff = sh.b.upgrades_off || [];
      if (t.boss || t.elite) mul("vs boss/elite", 1 + num(fx.vs_boss), true);
      if ((t.boss || t.elite) && up.doom > 0 && !upOff.includes("doom")) mul("Death Sentence curse", 1 + K.DOOM_BOSS_DMG, true);
      if (t.mvp) mul("vs MVP", 1 + num(sh.mods.vs_mvp), true);
      if (t.poison_stacks > 0) mul("poison corrosion", 1 + K.POISON_CORRODE * t.poison_stacks * (1 + num(fx.poison_amp)), true);
      if (t.trapped && num(fx.trap_vuln) > 0) mul("trapped (trap_vuln)", 1 + fx.trap_vuln, true);
    }
    function tmDebuffs(c) {
      const { t, mul, d, src, tag } = c;
      if (t.strip && d.strip > 0) mul("Full Strip", 1 + d.strip, true);
      if (d.prey > 0) mul("falcon Prey ×" + t.prey, 1 + d.prey, true);
      if (t.hunter && d.hunter > 0 && (tag === "basic" || (DB.SKILLS[tag] || {}).uses_arrows)) mul("Hunter's mark (arrows)", 1 + d.hunter, true);
      if (t.acid && d.acid > 0) mul("acid / melt", 1 + d.acid, true);
      if (t.fear && d.fear > 0 && src === "skill") mul("Intimidate (fear)", 1 + d.fear, true);
      tmDebuffs2(c);
    }
    function tmDebuffs2(c) {
      const { t, fx, mul, d, tEl, hard } = c;
      const undeadK = ["undead", "shadow"].includes(tEl) ? K.SIGNUM_UNDEAD : 1;
      if (t.signum && d.signum > 0) mul("Signum Crucis", 1 + d.signum * undeadK, true);
      if (t.night && d.night > 0) mul("Gloom night", 1 + d.night, true);
      if (hard && num(fx.status_vuln) > 0) mul("status_vuln", 1 + fx.status_vuln, true);
      else if (t.boss && t.drowsy && num(fx.dream_vuln) > 0) mul("drowsy boss (dream_vuln)", 1 + fx.dream_vuln, true);
    }
    function poisonWeapon(c, element) { // main.gd:6597 Enchant Poison / EDP: neutral basic / skill hits turn poison when it is better
      const { sh, opts, tEl, src } = c, sk = sh.b.skills || {};
      if (element !== "neutral" || !(src === "basic" || src === "skill") || opts.proc || !(sk.enchant_poison || sk.edp)) return element;
      if (!(elementMult("poison", tEl) > elementMult("neutral", tEl))) return element;
      c.steps.push(["Enchant Poison: neutral → poison", 1]);
      return "poison";
    }
    function tmEnsemble(c) { // encore.gd:572 hit_mult
      const party = c.sh.b.party_buffs || {};
      if (num((party.ens_eternal_chaos || {}).level) > 0) c.mul("Eternal Chaos (ensemble)", 1 + K.ENS_CHAOS_DMG, false);
      if (num((party.ens_nibelungen || {}).level) > 0 && c.src === "skill") c.mul("Ring of Nibelungen (ensemble)", K.ENS_NIBEL_SKILL, false);
    }
    function tmElement(c, element0) {
      const { t, fx, mul, tEl, hard, bossMark } = c, element = poisonWeapon(c, element0);
      let el = elementMult(element, tEl);
      if (num(((c.sh.b.party_buffs || {}).ens_eternal_chaos || {}).level) > 0) el = Math.max(el, 1); // main.gd:6753 inside Eternal Chaos
      if (["freeze", "stone"].includes(hard)) el = Math.max(el, K.STATUS_SHATTER);
      const bossCombo = bossMark && DB.STATUS_COMBO[bossMark] === element; // main.gd:6769
      if (bossCombo) el = Math.max(el, elementMult(element, DB.STATUS_ELEMENT[bossMark]));
      if (num(fx.weak_bonus) > 0 && (elementMult(element, tEl) > 1.01 || bossCombo)) mul("weak_bonus", 1 + fx.weak_bonus, false);
      if (DB.WEB_ELEMENTS.includes(element) && t.web && el > 0) el *= K.WEB_FIRE;
      if (element === "holy" && t.judgment > 0) mul("Judgment ×" + t.judgment, 1 + K.JUDGMENT_PER * t.judgment, false);
      return { element, el, bossCombo };
    }
    function comboShareOf(c, e) { // main.gd:6775: the share of a hit owed to the status / boss mark goes to its own meter row, status_combo
      if (c.tickSrc || !(e.bossCombo || DB.STATUS_COMBO[c.hard] === e.element)) return 0;
      const own = Math.max(0, elementMult(e.element, c.t.element || "neutral"));
      return e.el > own + 0.01 ? 1 - own / e.el : 0;
    }
    // a tempered weapon (forge.gd:48 temper after a forge break, the temper_<el> power): neutral basic / skill hits, not autocasts, take
    // that element (main.gd:6603, player.gd:2956 tempered)
    function temperedWeapon(x, weaponEl) { // player.gd:3356 basic_element: a non-neutral weapon takes the tempered element
      const on = (EN.FORGE_JOBS || []).includes(x.job.id) && (x.b.powers || []).find((p) => p.startsWith("temper_"));
      return weaponEl !== "neutral" && on ? on.slice(7) : weaponEl;
    }
    function temperOf(sh, element, opts) {
      const src = opts.source || "skill";
      if (element !== "neutral" || opts.proc || !(src === "basic" || src === "skill") || !(EN.FORGE_JOBS || []).includes(sh.job.id)) return element;
      const on = (sh.b.powers || []).find((p) => p.startsWith("temper_"));
      return on ? on.slice(7) : element;
    }
    function targetMults(sh, t, element0, opts0) {
      const opts = opts0 || {}, steps = [], element = temperOf(sh, element0, opts);
      let m = 1, again = 1;
      const mul = (label, f, inAgain) => { if (f !== 1) { m *= f; if (inAgain) again *= f; steps.push([label, f]); } };
      // bosses never take a status (main.gd:9592 apply_status): freeze/stone become a boss mark, stun = Broken
      const bossMark = t.boss && DB.STATUS_COMBO[t.status] ? t.status : "";
      const hard = bossMark ? "" : t.status;
      const src = opts.source || "skill";
      const c = { sh, t, opts, fx: sh.effects, mul, steps, g: sh.b.engine || {}, bossMark, hard, src, tickSrc: src === "poison",
        tEl: DB.STATUS_ELEMENT[hard] || t.element || "neutral", tag: opts.tag || (src === "basic" ? "basic" : "") }; // enemy.gd:501 element(): frozen = water, stone = earth
      tmBoss(c);
      if (!c.tickSrc && ["undead", "shadow"].includes(c.tEl)) mul("vs undead/shadow", 1 + num(c.fx.vs_undead), true); // main.gd:6627-6628 (in again since 0.2.15)
      tmPacts(c);
      if (!c.tickSrc) tmUniques(c);
      tmKick(c); tmTargetKind(c);
      c.d = debuffValues(sh, t);
      tmDebuffs(c);
      const e = tmElement(c, element);
      c.pre = m;
      tmAfterCrit(c);
      if (sh.gallop > 0 && c.g.moving) mul("Gallop (moving)", 1 + sh.gallop, false);
      tmEnsemble(c);
      if ((sh.b.powers || []).includes("kafra_emperium")) mul("Emperium's Blessing (Kafra)", num((DB.KAFRA_WALK || {}).emp_mult) || 1, false);
      const thor = thorStacks(sh);
      if (thor > 0) mul("Megingjard Thor stacks ×" + thor.toFixed(1) + " (kills)", 1 + K.THOR_STACK * thor, false);
      const after = !t.tower && t.danger ? 1 + num(DB.EARLY_DANGER_DMG[t.danger]) : 1;
      const asleep = hard === "sleep" && !c.tickSrc; // main.gd:6818 asleep = sure crit
      return { m, pre: c.pre, again, el: e.el, after, steps, crit: asleep ? 1 : sh.crit, asleep, comboShare: comboShareOf(c, e) };
    }
    // ---------- job engines (core/job_engines.gd mult; per-run state from b.engine) ----------
    const EN = DB.ENGINES || {};
    const JOB_RULES = {
      soul_linker: (c) => { if (EN.soul_linker.SPIRIT_TAGS.includes(c.tag)) c.mul("Soul Linker spirit ×" + c.J.SL_POWER + ", resonance " + num(c.g.resonance), c.J.SL_POWER * (1 + c.J.SL_RES_STEP * Math.min(c.J.SL_RES_MAX, num(c.g.resonance)))); else return false; return true; },
      forge: (c) => {
        const { J, base, sh, t, source, mul } = c;
        if ((J.SMITH_CART || []).includes(base)) mul("Forge heat " + sh.forgeTemp + " temp levels", 1 + J.SMITH_HEAT * sh.forgeTemp);
        if (t.boss && t.status === "stun") mul("Smith vs broken boss", J.SMITH_BROKEN);
        if (source === "skill" || source === "basic") mul("Smith power", J.SMITH_POWER);
      },
      paladin: (c) => { // paladin.gd:119 _mult_v2
        const PA = EN.paladin || {}, { base, sh, g, fx, mul, tag } = c, martyr = tag === "basic" && (sh.b.powers || []).includes("martyr");
        if ((PA.SKILLS || []).includes(base) || (PA.V2_SKILLS || []).includes(base) || martyr) mul("Paladin: +" + PA.ARMOR_PCT * 100 + "% per Def", 1 + PA.ARMOR_PCT * Math.max(0, sh.armor));
        if (martyr || base === "martyrs_reckoning") mul("Martyr's Reckoning ×" + PA.V2_MARTYR_DMG, PA.V2_MARTYR_DMG);
        if (g.provoked) mul("Provoked target", 1 + PA.PROVOKED_DMG);
        const mark = Math.max(num(fx.lg_cross_mark), (sh.b.skills || {}).holy_cross_x ? PA.V2_HC_MARK : 0); // Holy Cross EX leaves the Holy Cross
        if (mark > 0 && g.cross_mark && ["grand_cross", "shield_chain", "shield_boomerang"].includes(base)) mul("Holy Cross mark (Grand Cross, shield skills)", 1 + mark);
      },
      lord_knight: (c) => {
        const LK = EN.lord_knight || {}, { g, base, mul } = c, n = Math.min(LK.IMP_MAX, num(g.impulse));
        mul("Lord Knight edge ×" + num(g.edge), 1 + LK.EDGE_DMG * Math.min(edgeCap(c.fx), num(g.edge)));
        if (n > 0) mul("Impulse stacks ×" + n, 1 + LK.IMP_DMG * n);
        if (n > 0 && base === "charge_attack") mul("Charge per impulse", 1 + LK.CHARGE_PER * n);
      },
      stalker: (c) => {
        const { g, fx, base, mul } = c;
        mul("Stalker loot ×" + num(g.loot), 1 + EN.thief_arts.LOOT_DMG * num(g.loot));
        if (fx.lg_strip_arrow && base.replace(/^proc:/, "") === "double_strafe") mul("lg_strip_arrow: Double Strafe per loot", 1 + EN.thief_arts.LG_STRIP_DS * num(g.loot));
      },
      performer: (c) => {
        const { J, g, base, source, mul } = c, EC = EN.encore || {}, notes = Math.min(EC.NOTE_MAX, num(g.notes));
        if (g.bis) mul("Bard/Dancer Bis", J.BARD_BIS);
        if (base === "arrow_vulcan") mul("Arrow Vulcan per song", 1 + J.BARD_VULCAN * num(g.songs_n));
        if (source === "skill" || source === "basic") mul("Bard/Dancer power", J.BARD_POWER); // job_engines.gd BARD_POWER
        if (source === "skill" && base === "musical_strike") mul("Encore: Musical Strike per song", 1 + EC.SONG_STRIKE * num(g.songs_n));
        if (source === "skill" && (EC.NOTE_SKILLS || []).includes(base) && num(g.notes) > 0) mul("Encore notes ×" + notes, 1 + EC.NOTE_DMG * notes);
      },
    };
    function allJobs(c) { // the head of job_engines.gd mult, for every job: Berserk frenzy, spear stacks, Aura Blade on skills
      const { sh, source, fx, mul } = c;
      if (source === "basic" && num(fx.berserk_dmg) > 0 && frenzyOn(sh)) mul("Berserk frenzy", 1 + fx.berserk_dmg); // berserk_k = 1 in frenzy
      if (source === "skill" && num(fx.spear_stack) > 0) spearMult(c);
      if (source === "skill" && num(fx.aura_blade) > 0) auraSkill(c);
    }
    function spearMult(c) { // lord_knight.gd:645 spear_mult: concentration on own skills, stacks on lance skills (n ≤ SPEAR_STACK_MAX)
      const { tag, g, fx, mul } = c, n = Math.min(K.SPEAR_STACK_MAX, num(g.spear)), sk = DB.SKILLS[tag.replace(/^proc:/, "").split("@")[0]];
      if (n <= 0 || !sk) return;
      if (!tag.startsWith("proc:")) mul("Spear concentration ×" + n, 1 + num(fx.spear_conc) * n);
      if (sk.lance) mul("Spear stacks ×" + n, 1 + num(fx.spear_stack) * n);
    }
    function auraSkill(c) { // lord_knight.gd:660 aura_skill_mult: own attack skills that are not lance skills get AURA_SKILL_SHARE of Aura Blade
      const { tag, fx, mul } = c, sk = DB.SKILLS[tag.split("@")[0]];
      if (tag.startsWith("proc:") || !sk || sk.lance || ["passive", "buff"].includes(sk.type)) return;
      mul("Aura Blade on skills (× " + K.AURA_SKILL_SHARE + ")", 1 + num(fx.aura_blade) * K.AURA_SKILL_SHARE);
    }
    function jobRuleOf(sh, job) { // the same if / else-if chain as job_engines.gd:49-72
      if (job === "soul_linker") return "soul_linker";
      if ((EN.FORGE_JOBS || []).includes(job)) return "forge";
      if (JOB_RULES[job] && job !== "performer") return job;
      return sh.cls && (sh.job.skills || []).some((x) => DB.SKILLS[x] && DB.SKILLS[x].song) ? "performer" : "";
    }
    function jobMult(sh, tag, source, t) {
      const g = sh.b.engine || {}, fx = sh.effects, steps = [];
      let m = 1;
      const mul = (label, f) => { if (f !== 1 && isFinite(f)) { m *= f; steps.push([label, f]); } };
      const c = { sh, tag, source, t, g, fx, mul, base: tag.replace(/_x$/, ""), J: EN.job_engines || {} };
      allJobs(c); // job_engines.gd:42-47
      const job = sh.job.id || "";
      // Book of Chained Souls (soul_linker.gd:416): spirits ×(1 + lg_soul_chain) on a target bound by Eswoo (weak_mult, set with the Eswoo mark, main.gd:10430)
      if (fx.lg_soul_chain != null && t && t.mark && EN.soul_linker.SPIRIT_TAGS.includes(tag)) mul("Chained Souls: bound by Eswoo", 1 + num(fx.lg_soul_chain));
      const rule = jobRuleOf(sh, job);
      if (rule === "soul_linker") { if (!JOB_RULES.soul_linker(c)) { const r2 = jobRuleAfterSL(sh, job); if (r2) JOB_RULES[r2](c); } }
      else if (rule) JOB_RULES[rule](c);
      if (job === "sniper" && EN.sniper.TRAPS.includes(tag)) mul("Sniper trap stacks ×" + num(g.trap), 1 + EN.sniper.STACK_DMG * Math.min(EN.sniper.STACK_MAX, num(g.trap)));
      return { m, steps };
    }
    function jobRuleAfterSL(sh, job) { // a Soul Linker hit that is not a spirit falls through the else-if chain
      if ((EN.FORGE_JOBS || []).includes(job)) return "forge";
      return sh.cls && (sh.job.skills || []).some((x) => DB.SKILLS[x] && DB.SKILLS[x].song) ? "performer" : "";
    }
    const MILD = ["earth", "wind", "water", "fire", "ghost", "shadow", "holy"];
    const bestMild = (t) => { const def = DB.STATUS_ELEMENT[t.boss ? "" : t.status] || t.element || "neutral"; let best = MILD[0]; for (const e of MILD) if (elementMult(e, def) > elementMult(best, def) + 0.001) best = e; return best; };
    const critAvg = (sh, tm) => 1 + (tm && tm.crit != null ? tm.crit : sh.crit) * (sh.critDmg * (sh.ultra ? K.ULTRA_CRIT_BONUS : 1) - 1);

    // ---------- basic attack per second (player.gd:3369) ----------
    function metaMods(b) { // GameData.meta_mods: upgrade mods × level, switched-off ones excluded (Save.upgrade_active)
      const out = {};
      for (const [id, lv] of Object.entries(b.upgrades || {})) if (lv > 0 && DB.UPGRADES[id] && !(b.upgrades_off || []).includes(id)) for (const [k, v] of Object.entries(DB.UPGRADES[id].mods || {})) out[k] = num(out[k]) + v * lv;
      return out;
    }
    function martyrBase(sh) { // skills.gd:509 martyr_pct = (hp_dmg + armor × tank_def_pct) × buff_boost_dmg; main.gd:7097 × scaling_hp
      const id = ownedBase(sh.b, "martyrs_reckoning");
      if (!id || !(sh.b.powers || []).includes("martyr")) return 0;
      return sh.maxHp * (skillValue(id, "hp_dmg", sh.b.skills[id]) + sh.armor * num(DB.SKILLS[id].tank_def_pct)) * buffBoostDmg(sh.effects);
    }
    function basicAttack(sh, t) {
      t = t || {};
      const ranged = !!(sh.cls.basic && sh.cls.basic.ranged);
      const h = sh.swing;
      const power = h > K.MAX_SWING_HITS ? h / K.MAX_SWING_HITS : 1;
      const mainHits = Math.min(h, K.MAX_SWING_HITS);
      // extra blows (player.gd:1870 extra_count = int(mods.count)): ranged / bullets fire them all (alone, at the target, :3556);
      // melee swings meta melee_hits + max(0, extra_count − meta count) (player.gd:3487), meta = active upgrades (game_data.gd:13603)
      const ex = Math.floor(num(sh.mods.count)), meta = metaMods(sh.b);
      const extra = ranged ? ex : num(meta.melee_hits) + Math.max(0, ex - Math.floor(num(meta.count)));
      const dbl = doubleHits(sh.effects);
      const basicEl = sh.mild ? bestMild(t) : sh.basicEl;
      const tm = targetMults(sh, t, basicEl, { source: "basic" });
      const jm = jobMult(sh, "basic", "basic", t);
      const per = Math.max(sh.basicAtk * (ranged ? sh.arrowBonus : 1), martyrBase(sh)) * tm.m * jm.m * sh.dmgMult * sh.basicMult * tm.el * tm.after * comaBoss(sh, t);
      const perSwing = per * (mainHits * power + extra * K.BASIC_EXTRA_DMG * power + dbl + (ranged ? 0 : sh.offhand));
      const cleaveN = ranged ? 0 : Math.floor(sh.agiSpecial / K.AGI_CLEAVE_EVERY) + Math.floor(num(sh.effects.cleave_extra)) + sh.lone;
      const cleaveShare = K.AGI_CLEAVE_DMG + num(sh.effects.cleave_dmg);
      const swingsPerSec = 1 / sh.attackDelay;
      return { atk: sh.basicAtk, element: basicEl, per, crit: critAvg(sh, tm), hits: mainHits, power, extra, dbl, perSwing, swingsPerSec,
        dps: perSwing * critAvg(sh, tm) * swingsPerSec, cleaveN, cleaveShare, cleavePer: per * cleaveShare * power * critAvg(sh, tm), ranged, steps: [...tm.steps, ...jm.steps],
        procChecksPerSec: swingsPerSec * (Math.ceil(mainHits) + extra + dbl), hitPower: power, comboShare: tm.comboShare || 0 };
    }

    // ---------- unique / legendary attacks of their own (uniques.gd, player.gd); one target, expected crits ----------
    // one damage_enemy hit (main.gd:6828): base × target chain × job mult × dmg_mult × kind × element × early danger × crit
    // Lich's Bone Wand on a boss (uniques.gd:3843, main.gd:6931): an own magic skill hit (chance u_coma) puts it in Coma for
    // U_COMA_BOSS_TIME s, every hit ×U_COMA_BOSS_MULT meanwhile, then U_COMA_BOSS_CD s before the next; expected uptime
    function comaBoss(sh, t) {
      if (!t || !t.boss || !(num(sh.effects.u_coma) > 0)) return 1;
      if (sh._coma != null) return sh._coma;
      let rate = 0;
      for (const [id, lv] of Object.entries(sh.b.skills || {})) {
        const s = DB.SKILLS[id];
        if (!s || !s.magic || s.damage == null || s.cooldown == null || !lv) continue;
        const dc = sh.doubleCast(id);
        rate += (1 + Math.min(dc.chance, dc.maxCasts)) * (s.count != null ? skillValue(id, "count", lv) + num(sh.mods.count) : 1) / (skillValue(id, "cooldown", lv) * sh.cdFor(id));
      }
      const wait = rate > 0 ? 1 / (rate * Math.min(1, sh.effects.u_coma)) : Infinity;
      sh._coma = 1 + (K.U_COMA_BOSS_MULT - 1) * K.U_COMA_BOSS_TIME / (K.U_COMA_BOSS_TIME + K.U_COMA_BOSS_CD + wait);
      return sh._coma;
    }
    const critChance = (sh, t) => Math.min(1, targetMults(sh, t || {}, sh.basicEl, { source: "basic" }).crit);
    function hitOf(c, base, tag, element, source, kind) {
      const tm = targetMults(c.sh, c.t, element, { source, tag });
      return base * tm.m * jobMult(c.sh, tag, source, c.t).m * c.sh.dmgMult * kind * tm.el * tm.after * critAvg(c.sh, tm) * comaBoss(c.sh, c.t);
    }
    const scytheBurst = (souls) => K.U_BASE * K.U_SCYTHE_DMG * (1 + K.U_SCYTHE_SOUL_DMG * souls);
    // hits per second on the target from the build's own skills and basic attack (for on-hit uniques); water hits apart
    function buildHits(c) {
      if (c._hits) return c._hits;
      let all = c.ba.procChecksPerSec, water = 0;
      for (const [id, lv] of Object.entries(c.sh.b.skills || {})) {
        const s = DB.SKILLS[id];
        if (!s || s.damage == null || s.cooldown == null || !lv) continue;
        const h = skillHit(c.sh, id, lv, c.t);
        if (!h.cd) continue;
        const n = h.casts / h.cd * h.count;
        all += n;
        if (h.element === "water") water += n;
      }
      c._hits = { all, water };
      return c._hits;
    }
    const plainKind = (sh) => (sh.skillBase + K.INT_SKILL_DMG * Math.max(sh.stats.str, sh.stats.int)) * sh.skillAmp; // skill_mult for a non-skill tag (player.gd:2264, 1934)
    const intKind = (sh) => (sh.skillBase + K.INT_SKILL_DMG * sh.stats.int) * sh.skillAmp; // MAGIC_TAGS: skill_mult_int (player.gd:1961)
    const magicAuto = (sh) => (sh.procMult + K.STR_DMG * Math.max(0, sh.stats.int - sh.stats.str)) * procLevelMult(sh.b.level); // AUTOCAST_MAGIC (main.gd:6848)
    const UNIQUE_ATTACKS = {
      u_flies(c) { // uniques.gd:1384: every U_FLY_EVERY s each fly stings a monster within U_FLY_REACH, U_BASE × U_FLY_DMG wind; kind proc_kind_mult(false) (main.gd:6844)
        const base = num(c.fx.u_flies), brood = Math.min(K.U_FLY_MAX - base, killsPerSec(c.sh) * K.U_FLY_BROOD_TIME), flies = Math.min(K.U_FLY_MAX, base + Math.max(0, brood));
        const hit = hitOf(c, K.U_BASE * K.U_FLY_DMG, "u_flies", "wind", "skill", c.sh.procKind(""));
        return { name: "Beelzebub's Wing: Hunter Fly stings ×" + flies.toFixed(1), hit, every: K.U_FLY_EVERY, dps: hit * flies / K.U_FLY_EVERY,
          note: "all flies sting a lone target; each infested kill adds a fly for " + K.U_FLY_BROOD_TIME + " s (Kills per second input), the plague bursts hit other monsters" };
      },
      u_volcano(c) { // uniques.gd:1079 heat per skill cast (gap U_VOLCANO_GAP); at u_volcano: eruption U_BASE × U_VOLCANO_DMG + lava U_VOLCANO_TICKS × U_BASE × U_VOLCANO_LAVA_DMG, fire, skill_mult_int (MAGIC_TAGS)
        const rate = volcanoRate(c.sh), every = rate > 0 ? num(c.fx.u_volcano) / Math.min(rate, 1 / K.U_VOLCANO_GAP) : Infinity;
        const hit = hitOf(c, K.U_BASE * (K.U_VOLCANO_DMG + K.U_VOLCANO_TICKS * K.U_VOLCANO_LAVA_DMG), "u_volcano", "fire", "skill", intKind(c.sh));
        return { name: "Ifrit Mask: eruption + lava", hit, every, dps: isFinite(every) ? hit / every : 0,
          note: num(c.fx.u_volcano) + " skill casts (one per " + K.U_VOLCANO_GAP + " s), radius " + K.U_VOLCANO_RADIUS + "; lava " + K.U_VOLCANO_TICKS + " ticks on a target that stays; plus a burn (not in DPS); then " + K.U_VOLCANO_FURY_TIME + " s of +" + K.U_VOLCANO_HASTE * 100 + "% cooldown speed (in the skill table)" };
      },
      u_shatter(c) { // uniques.gd:1263: a hit freezes (water U_SHATTER_WATER, else U_SHATTER_FREEZE, gap U_SHATTER_GAP); the next hit shatters a frozen one; a boss shatters on the freeze (CD U_SHATTER_BOSS_CD)
        const h = buildHits(c), tries = Math.min(h.all, 1 / K.U_SHATTER_GAP), chance = h.all > 0 ? (h.water * K.U_SHATTER_WATER + (h.all - h.water) * K.U_SHATTER_FREEZE) / h.all : 0;
        const freezes = tries * chance, rate = c.t.boss ? Math.min(1 / K.U_SHATTER_BOSS_CD, freezes) : freezes / (1 + freezes / Math.max(h.all, 1e-9));
        const hit = hitOf(c, K.U_BASE * K.U_SHATTER_DMG, "u_shatter", "neutral", "skill", plainKind(c.sh)); // HYBRID_TAGS: max(skill_mult, skill_mult_int)
        return { name: "Glacial Heart: shatter", hit, every: rate > 0 ? 1 / rate : Infinity, dps: hit * rate,
          note: h.all.toFixed(1) + " hits/s (" + h.water.toFixed(1) + " water) → " + rate.toFixed(2) + " shatters/s; shards freeze " + K.U_SHATTER_CHAIN * 100 + "% of the monsters around, which chain" };
      },
      u_blood(c) { // uniques.gd:3855 a crit (CD U_BLOOD_CD) brings the spear U_BASE × U_SPEAR_DMG and a pool U_BLOOD_TICKS × U_BASE × U_BLOOD_DMG, shadow
        const crits = buildHits(c).all * critChance(c.sh, c.t), rate = Math.min(1 / K.U_BLOOD_CD, crits);
        const hit = hitOf(c, K.U_BASE * (K.U_SPEAR_DMG + K.U_BLOOD_TICKS * K.U_BLOOD_DMG), "u_blood", "shadow", "skill", plainKind(c.sh));
        return { name: "Corrupted Spear Shard: spear + blood pool", hit, every: rate > 0 ? 1 / rate : Infinity, dps: hit * rate,
          note: crits.toFixed(2) + " crits/s, at most one per " + K.U_BLOOD_CD + " s; the pool heals " + K.U_BLOOD_HEAL * 100 + "% max HP per monster per tick" };
      },
      u_queen(c) { // uniques.gd:3891: 1 charge per U_QUEEN_STEP s moving + 1 per wind hit (gap U_QUEEN_WIND_GAP); at U_QUEEN_CHARGE a U_QUEEN_STORM s storm, one strike per U_QUEEN_TICK s, U_BASE × U_QUEEN_DMG wind
        const windy = c.ba.element === "wind" ? 1 / K.U_QUEEN_WIND_GAP : 0, perSec = 1 / K.U_QUEEN_STEP + windy;
        const strikes = Math.round(K.U_QUEEN_STORM / K.U_QUEEN_TICK), every = K.U_QUEEN_CHARGE / perSec + K.U_QUEEN_STORM;
        const hit = strikes * hitOf(c, K.U_BASE * K.U_QUEEN_DMG, "u_queen", "wind", "skill", magicAuto(c.sh));
        return { name: "Wings of the Queen: Queen's Storm", hit, every, dps: hit / every,
          note: "assumes you keep moving (" + 1 / K.U_QUEEN_STEP + " charges/s" + (windy ? " + wind basic hits" : "") + "); " + strikes + " strikes on up to " + K.U_QUEEN_HITS + " monsters within " + K.U_QUEEN_RADIUS + " m" };
      },
      u_aegis(c) { // uniques.gd:555: a hit taken is blocked with chance u_aegis (CD U_AEGIS_CD) and holy columns hit around, U_BASE × U_AEGIS_DMG
        const rate = Math.min(1 / K.U_AEGIS_CD, num(c.g.hits_taken ?? 2) * Math.min(1, num(c.fx.u_aegis)));
        const hit = hitOf(c, K.U_BASE * K.U_AEGIS_DMG, "u_aegis", "holy", "skill", plainKind(c.sh));
        return { name: "Aegis of Reginleif: holy columns", hit, every: rate > 0 ? 1 / rate : Infinity, dps: hit * rate, note: pctOf(num(c.fx.u_aegis)) + " of hits taken are blocked, radius " + K.U_AEGIS_RADIUS + " × √area" };
      },
      u_goldbug(c) { // uniques.gd:565: keeps u_goldbug of projectile/spell/mechanic damage taken and throws it back ×U_GOLDBUG_REFLECT; a golden wave U_BASE × U_GOLDBUG_WAVE (CD U_GOLDBUG_CD)
        const rate = Math.min(1 / K.U_GOLDBUG_CD, num(c.g.hits_taken ?? 2));
        const hit = hitOf(c, K.U_BASE * K.U_GOLDBUG_WAVE, "u_goldbug", "neutral", "skill", plainKind(c.sh));
        return { name: "Golden Thief Bug Shell: golden wave", hit, every: rate > 0 ? 1 / rate : Infinity, dps: hit * rate,
          note: "assumes the hits taken are projectiles or spells; also stops " + pctOf(num(c.fx.u_goldbug)) + " of them and reflects ×" + K.U_GOLDBUG_REFLECT + " (depends on the damage you take, not in DPS)" };
      },
      u_gift(c) { // uniques.gd:1027: every U_GIFT_EVERY s and on Support casts (CD U_GIFT_CD), u_gift gifts burst for U_BASE × U_GIFT_DMG × support_mult, holy
        const sup = Object.entries(c.sh.b.skills || {}).filter(([id, lv]) => lv && (DB.SUPPORT_TYPES || []).includes((DB.SKILLS[id] || {}).type) && DB.SKILLS[id].cooldown != null)
          .reduce((a, [id, lv]) => a + 1 / (skillValue(id, "cooldown", lv) * c.sh.cdFor(id)), 0);
        const rate = Math.min(1 / K.U_GIFT_CD, 1 / K.U_GIFT_EVERY + sup), n = num(c.fx.u_gift);
        const hit = n * hitOf(c, K.U_BASE * K.U_GIFT_DMG * c.sh.supportMult, "u_gift", "holy", "skill", plainKind(c.sh));
        return { name: "Santa's Hat: " + n + " gifts", hit, every: 1 / rate, dps: hit * rate, note: "every " + K.U_GIFT_EVERY + " s plus your Support casts (at most one per " + K.U_GIFT_CD + " s); each heals you " + K.U_GIFT_HEAL * 100 + "%" };
      },
      u_ankh(c) { // uniques.gd:703: on death, revive with full HP; U_BASE × U_ANKH_DMG holy burst + U_ANKH_INVULN / U_ANKH_AURA_EVERY judgement ticks; recharge U_ANKH_RECHARGE s
        const ticks = Math.round(K.U_ANKH_INVULN / K.U_ANKH_AURA_EVERY);
        const hit = hitOf(c, K.U_BASE * (K.U_ANKH_DMG + ticks * K.U_ANKH_AURA_DMG), "u_ankh", "holy", "skill", plainKind(c.sh));
        return { name: "Ankh of Osiris: revive + judgement", hit, every: K.U_ANKH_RECHARGE, dps: 0, note: "per death, at most every " + K.U_ANKH_RECHARGE + " s: " + K.U_ANKH_INVULN + " s invulnerable; not in DPS" };
      },
      u_bulwark(c) { // uniques.gd:1917 charge (idle 1 per U_BW_IDLE s, hits 1, guard/lucky/evade 3; gap U_BW_GAP); R: U_BASE × U_BW_MULT[stage], ×U_BW_CORE_MULT within U_BW_CORE m
        const steps = DB.U_BW_STAGE_STEPS, stage = steps.length, need = steps.reduce((x, y) => x + y, 0);
        const perSec = 1 / K.U_BW_IDLE + Math.min(num(c.g.hits_taken ?? 2), 1 / K.U_BW_GAP), every = need / perSec;
        const hit = hitOf(c, K.U_BASE * DB.U_BW_MULT[stage] * K.U_BW_CORE_MULT, "u_bulwark", "neutral", "skill", plainKind(c.sh));
        return { name: "Imperial Guard: Bulwark release at stage " + stage + " (R)", hit, every, dps: hit / every,
          note: need + " charge to stage " + stage + " (" + perSec.toFixed(2) + "/s from idle + hits taken; blocks and dodges give 3); core hit on a close target; fills boss Poise" };
      },
      u_clones(c) { // uniques.gd:823: every u_clones s a clone casts the next skill of U_CLONE_SKILLS at Lv5, again U_CLONE_AGAIN s later; after all six, the Final Experiment casts all six once (uniques.gd:880)
        // Skills.cast(..., "u_clones") (uniques.gd:841): every hit carries tag u_clones, so kind = skill_mult_for("u_clones") (no skill: skill_mult)
        // × U_CLONE_DMG (main.gd:6879) and the job engine sees u_clones, not the skill id
        const kind = c.sh.skillMultFor("u_clones") * K.U_CLONE_DMG;
        let cycle = 0;
        const parts = {};
        for (const sid of DB.U_CLONE_SKILLS) {
          if (DB.SKILLS[sid].damage == null) continue;
          parts[sid] = 3 * skillHit(c.sh, sid, 5, c.t, { kind, held: 1, tag: "u_clones" }).perCast; // twice from its clone + once in the Final Experiment
          cycle += parts[sid];
        }
        const period = DB.U_CLONE_SKILLS.length * num(c.fx.u_clones);
        return { name: "Clone Blade: lab clones + Final Experiment", hit: cycle, every: period, dps: cycle / period, parts,
          note: `${DB.U_CLONE_SKILLS.length} clones, one every ${num(c.fx.u_clones)} s, each casts its skill Lv5 twice; then all six at once; ×${K.U_CLONE_DMG} on your plain skill multiplier; per-cycle total` };
      },
      u_cosmos(c) { // skills.gd:220 Union lasts ×U_COSMOS_DURATION, player.gd:2071 no HP drain, player.gd:6208 cooldown ×U_COSMOS_COOLDOWN from its end
        const lv = num((c.sh.b.skills || {}).union);
        if (!lv) return null;
        const d = skillValue("union", "duration", lv) * Math.min(1 + K.DURATION_MAX, 1 + c.sh.durationRaw), /* duration_mult player.gd:1876 */ cd = skillValue("union", "cooldown", lv) * c.sh.cdFor("union");
        const plain = d / Math.max(cd, d), star = d * K.U_COSMOS_DURATION / (d * K.U_COSMOS_DURATION + cd * K.U_COSMOS_COOLDOWN);
        return { name: "Star of Blessing: Union uptime " + pctOf(star) + " (without: " + pctOf(plain) + ")", hit: 0, every: Infinity, dps: 0,
          note: "Union is the 'union' toggle in Active powers; with this, it costs no HP and is up " + pctOf(star) + " of the time" };
      },
      u_kraken(c) { // uniques.gd:802: every u_kraken s casts kraken_huuma Lv5 (tag u_kraken, AUTOCAST_MAGIC kind main.gd:6848); thrown: ninja mirrors and throw_dmg apply (skills.gd:80, 148)
        const s = DB.SKILLS.kraken_huuma, g = c.g, sk = c.sh.b.skills || {};
        let base = skillValue("kraken_huuma", "damage", 5) * c.sh.arrowMult(s);
        if (c.sh.b.class === "ninja" && sk.mirror_image_x && num(g.mirrors) > 0) base *= 1 + num(g.mirrors) * skillValue("mirror_image_x", "mult", sk.mirror_image_x);
        const kind = (c.sh.procMult + K.STR_DMG * Math.max(0, c.sh.stats.int - c.sh.stats.str)) * procLevelMult(c.sh.b.level);
        const hit = hitOf(c, base, "u_kraken", "water", "skill", kind), every = num(c.fx.u_kraken);
        return { name: "Huuma Kraken: water Huuma", hit, every, dps: hit / every,
          note: `Lv5, water, bounces to ${s.pierce} monsters, ${pctOf(skillValue("kraken_huuma", "status_chance", 5))} freeze; every ${every} s (0.3 s retry with no target)` };
      },
      lg_whip(c) { // encore.gd:164 each Bis arms 1 + dances steps; main.gd:6613 the next basic/skill hits during Bis each release one (encore.gd:174): their raw base, neutral, tag lg_dance_step
        if (!ownsSong(c.sh)) return null;
        const n = 1 + Math.max(0, num(c.g.songs_n)), p = bisPeriod(c.sh);
        // hits on the target during the Bis window: a pooled basic swing is one call (main.gd:7610) with the whole swing's base, each skill hit its own
        const ev = [[c.ba.swingsPerSec, c.sh.basicAtk * c.ba.perSwing / Math.max(c.ba.per, 1e-9)]];
        for (const [id, lv] of Object.entries(c.sh.b.skills || {})) {
          const s = DB.SKILLS[id];
          if (!s || s.damage == null || !lv || s.cooldown == null || isSummonSkill(s)) continue;
          const h = skillHit(c.sh, id, lv, c.t);
          if (h.cd) ev.push([h.count * h.casts / h.cd, h.raw]);
        }
        const rate = ev.reduce((a, [r]) => a + r, 0), base = ev.reduce((a, [r, b]) => a + r * b, 0) / Math.max(rate, 1e-9);
        const steps = Math.min(n, rate * K.BIS_TIME);
        const hit = hitOf(c, base, "lg_dance_step", "neutral", "skill", c.sh.skillMultFor("lg_dance_step"));
        return { name: "Dancer's Whip: dance steps on the Encore", hit, every: p / Math.max(steps, 1e-9), dps: hit * steps / p,
          note: `up to ${n} steps per Bis (every ${p} s), one per hit call during the ${K.BIS_TIME} s Bis (a basic swing is one), each with that hit's raw base; radius ${K.LG_WHIP_AREA} + ${K.LG_WHIP_AREA_PER} × dances, × √area` };
      },
      u_tiger(c) { // uniques.gd:630 after_hurt (CD U_TIGER_CD): every U_TIGER_ROAR_EVERY-th stack roars, U_BASE × U_TIGER_ROAR neutral (AUTOCAST tag)
        const hurt = Math.min(num(c.g.hits_taken ?? 2), 1 / K.U_TIGER_CD), every = K.U_TIGER_ROAR_EVERY / hurt;
        const hit = hitOf(c, K.U_BASE * K.U_TIGER_ROAR, "u_tiger", "neutral", "skill", c.autoKind);
        return { name: "Tiger Footskin: roar", hit, every, dps: hurt > 0 ? hit / every : 0,
          note: `every ${K.U_TIGER_ROAR_EVERY} fury stacks (one per hit taken, at most every ${K.U_TIGER_CD} s), radius ${K.U_TIGER_ROAR_RADIUS} × √area; at ${K.U_TIGER_FURY_MAX} stacks −${K.U_TIGER_ENDURE * 100}% damage taken` };
      },
      u_reaper(c) { // uniques.gd:995 on full souls (u_reaper kills, uniques.gd:463) and CD U_REAPER_CD: U_BASE × U_REAPER_DMG shadow, souls reset
        const hit = hitOf(c, K.U_BASE * K.U_REAPER_DMG, "u_reaper", "shadow", "skill", (c.sh.skillBase + K.INT_SKILL_DMG * Math.max(c.sh.stats.str, c.sh.stats.int)) * c.sh.skillAmp);
        return { name: "Book of the Dead: Judgement of Thanatos", hit, every: K.U_REAPER_CD, dps: 0,
          note: `needs ${num(c.fx.u_reaper)} kills (souls) and then at most every ${K.U_REAPER_CD} s, radius ${K.U_REAPER_RADIUS} × √area; paced by kills, so not in single-target DPS` };
      },
      u_bishop(c) { // uniques.gd:672 on_heal (every heal cast on you, full HP too; CD U_BISHOP_CD): max(min(heal, 20% max HP) × u_bishop, U_BASE × U_BISHOP_MIN), holy, HYBRID tag
        const sh = c.sh, undead = ["undead", "shadow"].includes(c.t.element) ? 1.35 : 1;
        const kind = (sh.skillBase + K.INT_SKILL_DMG * Math.max(sh.stats.str, sh.stats.int)) * sh.skillAmp; // HYBRID_TAGS: max(skill_mult, skill_mult_int)
        const burst = (heal) => hitOf(c, Math.max(Math.min(heal, sh.maxHp * K.U_BISHOP_HEAL_CAP) * num(c.fx.u_bishop), K.U_BASE * K.U_BISHOP_MIN) * undead, "u_bishop", "holy", "skill", kind);
        const prayer = burst(sh.maxHp * K.U_BISHOP_PRAYER_HEAL * sh.vitHeal); // uniques.gd:810: the bishop heals 4% every U_BISHOP_PRAYER s (and resets the CD); heal() × vit_heal (player.gd:6220)
        const lv = num((sh.b.skills || {}).heal), healRate = lv ? (1 + Math.min(sh.doubleCast("heal").chance, sh.doubleCast("heal").maxCasts)) / (skillValue("heal", "cooldown", lv) * sh.cdFor("heal")) : 0;
        const healHit = lv ? burst(sh.healCast) : 0;
        const dps = prayer / K.U_BISHOP_PRAYER + healHit * healRate;
        const ownHeal = lv ? "; own Heal every " + (1 / healRate).toFixed(2) + " s → " + fmtN(healHit) : "";
        return { name: "Bible of the Fallen Bishop: holy burst on heals", hit: Math.max(prayer, healHit), every: 1 / (1 / K.U_BISHOP_PRAYER + healRate), dps,
          note: `prayer every ${K.U_BISHOP_PRAYER} s → ${fmtN(prayer)}${ownHeal}; radius ${K.U_BISHOP_RADIUS} × area, ×1.35 vs undead/shadow; other heals (lifesteal, potions, allies) burst too, at most every ${K.U_BISHOP_CD} s` };
      },
      u_quake(c) { // uniques.gd:68 every u_quake basic hits; every U_QUAKE_RAGE-th one is a Great Quake ×U_QUAKE_GREAT_K (uniques.gd:160, 212); fissures mostly reach others
        const n = K.U_QUAKE_RAGE, base = K.U_BASE * K.U_QUAKE_DMG * ((n - 1) + K.U_QUAKE_GREAT_K) / n;
        const hit = hitOf(c, base, "u_quake", "earth", "basic", c.autoKind), every = num(c.fx.u_quake) / c.ba.procChecksPerSec;
        return { name: "Orcish Axe: quake / Great Quake", hit, every, dps: hit / every,
          note: `every ${num(c.fx.u_quake)} basic hits, earth, radius ${K.U_QUAKE_RADIUS} × √area, ${K.U_QUAKE_STUN * 100}% stun; every ${n}th is a Great Quake ×${K.U_QUAKE_GREAT_K} with lava fissures (fire + burn); fissures not in DPS` };
      },
      u_moon(c) { // uniques.gd:76: chance u_moon per basic hit, U_BASE × U_MOON_DMG holy; AUTOCAST_MAGIC tag (main.gd:6848): + STR_DMG × max(0, INT − STR)
        const kind = (c.sh.procMult + K.STR_DMG * Math.max(0, c.sh.stats.int - c.sh.stats.str)) * procLevelMult(c.sh.b.level);
        const hit = hitOf(c, K.U_BASE * K.U_MOON_DMG, "u_moon", "holy", "skill", kind), rate = Math.min(1, num(c.fx.u_moon)) * c.ba.procChecksPerSec;
        return { name: "Moonlight Dagger: moonbeam", hit, every: 1 / rate, dps: hit * rate, note: `${pctOf(Math.min(1, num(c.fx.u_moon)))} per basic hit, holy, bounces 5 times to other monsters` };
      },
      u_sonic(c) { // uniques.gd:3472: each Sonic Blow cast cuts U_SB_PER_CAST; at U_SB_CUTS the mark bursts: U_BASE × U_SB_DMG poison + poison burst
        const id = ["sonic_blow_x", "sonic_blow"].find((k) => (c.sh.b.skills || {})[k]);
        if (!id) return null;
        const h = skillHit(c.sh, id, c.sh.b.skills[id], c.t), every = h.cd ? K.U_SB_CUTS / K.U_SB_PER_CAST * h.cd / h.casts : Infinity;
        const hit = hitOf(c, K.U_BASE * K.U_SB_DMG, "u_sonic", "poison", "skill", (c.sh.skillBase + K.INT_SKILL_DMG * Math.max(c.sh.stats.str, c.sh.stats.int)) * c.sh.skillAmp);
        return { name: "Infiltrator: Sonic Blow seal burst", hit, every, dps: isFinite(every) ? hit / every : 0,
          note: `every ${K.U_SB_CUTS / K.U_SB_PER_CAST} Sonic Blows; also bursts ${K.U_SB_BURST}× the target's remaining poison (up to ${K.U_SB_TICKS_MAX} ticks, not in DPS) and spreads it` };
      },
      lg_molten(c) { // forge.gd:286: when the forge breaks, a pool for MOLTEN_TIME s; each 0.5 s tick ignites the rolling burn with basic_atk × (1 + 0.15 × refine)
        const lv = num(((c.sh.b.gear || {}).weapon || {}).refine) + num(c.g.forge);
        return { name: "Dwarven Hammer: molten metal (per forge break)", hit: c.sh.basicAtk * (K.MOLTEN_IGNITE + K.MOLTEN_PER * lv), every: Infinity, dps: 0,
          note: `per break, not periodic: burn base per tick at +${lv}, radius ${K.MOLTEN_RADIUS} × √area, ${K.MOLTEN_TIME} s; Hammer Fall on the metal fills stagger ×${K.MOLTEN_STAGGER}` };
      },
      lg_heal(c) { // skills.gd:612 Quadrille: every own Heal cast (even at full HP) smites around you, amount × (1 + heal_power) × support × LG_HEAL_DMG, holy, tag heal
        const lv = num((c.sh.b.skills || {}).heal);
        if (!lv) return null;
        const cd = skillValue("heal", "cooldown", lv) * c.sh.cdFor("heal"), casts = 1 + Math.min(c.sh.doubleCast("heal").chance, c.sh.doubleCast("heal").maxCasts);
        const base = skillValue("heal", "amount", lv) * (1 + num(c.fx.heal_power)) * c.sh.supportMult * K.LG_HEAL_DMG;
        const hit = hitOf(c, base, "heal", "holy", "skill", c.sh.skillMultFor("heal"));
        return { name: "Quadrille: Heal smite", hit, every: cd / casts, dps: hit * casts / cd,
          note: `Heal amount ×${K.LG_HEAL_DMG} (no max-HP part), holy, radius ${K.LG_HEAL_RADIUS} × area; cast even at full HP while a monster is near; card Heals smite too (procs table)` };
      },
      u_overload(c) { // uniques.gd:3783 every basic hit banks its damage × u_overload; 1719 one charge per swing (gap U_OV_SWING_GAP); 1791 × U_OV_MULT[stage]; 2292 flat hit
        const steps = DB.U_OV_STAGE_SWINGS, stage = steps.length, swings = steps.reduce((x, y) => x + y, 0);
        const perSec = Math.min(c.ba.swingsPerSec, 1 / K.U_OV_SWING_GAP), charge = swings / perSec;
        const energy = Math.max(c.ba.dps * num(c.fx.u_overload) * charge, c.sh.basicAtk * (c.ba.ranged ? c.sh.arrowBonus : 1) * 4);
        const hit = energy * DB.U_OV_MULT[stage];
        return { name: "Juperos Railgun: Apocalypse Cannon at stage " + stage + " (R)", hit, every: charge, dps: hit / charge,
          note: `${swings} basic attacks to stage ${stage} (${perSec.toFixed(2)}/s); power = banked basic damage on this target × ${DB.U_OV_MULT[stage]}, a flat hit on every monster in the beam (no other multipliers); energy has no cap, released at once when full` };
      },
      u_owl(c) { // uniques.gd:3805: a basic crit casts Jupitel Thunder Lv5 (CD U_OWL_CD); crits during the CD add U_OWL_HELD each; alone, 2 more at 75%
        const crits = c.ba.procChecksPerSec * critChance(c.sh, c.t);
        const rate = crits / (1 + crits * K.U_OWL_CD); // dead time after each cast
        const held = 1 + K.U_OWL_HELD * Math.min(K.U_OWL_HELD_MAX, crits * K.U_OWL_CD);
        const hits = Math.floor(skillValue("jupitel_thunder", "hits", 5));
        const kind = c.sh.procKind("jupitel_thunder"); // main.gd:6839 proc_kind_mult(false, "jupitel_thunder")
        const one = hitOf(c, skillValue("jupitel_thunder", "damage", 5) * held, "u_owl", "wind", "skill", kind);
        const hit = one * hits * (1 + K.U_OWL_LONE * K.U_OWL_CHAIN_DMG);
        return { name: "Owl Baron's Storm Bow: Jupitel Thunder on basic crits", hit, every: rate > 0 ? 1 / rate : Infinity, dps: hit * rate,
          note: `${hits} hits × ${one.toFixed(0)}, held ×${held.toFixed(2)}; a lone target takes ${K.U_OWL_LONE} more at ${K.U_OWL_CHAIN_DMG * 100}% (in a crowd they go to ${K.U_OWL_CHAIN} others instead)` };
      },
      u_scythe(c) { // uniques.gd:62 _scythe every u_scythe basic hits; souls → Blood Moon (uniques.gd:118)
        const gain = c.t.boss ? K.U_SCYTHE_BOSS_SOULS : 1, n = Math.ceil(K.U_SCYTHE_SOULS / gain);
        let sum = 3 * scytheBurst(K.U_SCYTHE_SOULS) * K.U_SCYTHE_MOON_K; // three waves at full souls
        for (let k = 0; k < n; k++) sum += scytheBurst(k * gain);
        const hit = hitOf(c, sum / (n + 1), "u_scythe", "shadow", "basic", c.autoKind); // AUTOCAST_TAGS (main.gd:6845)
        const every = num(c.fx.u_scythe) / c.ba.procChecksPerSec;
        return { name: "Crescent Scythe: Baphomet's Scythe / Blood Moon", hit, every, dps: hit / every,
          note: `every ${num(c.fx.u_scythe)} basic hits, shadow, radius ${K.U_SCYTHE_RADIUS} × √area; +${gain} soul per hit on this target, at ${K.U_SCYTHE_SOULS} the next one is a Blood Moon (3 waves ×${K.U_SCYTHE_MOON_K}); per-trigger average over the cycle` };
      },
      lg_masamune(c) { // player.gd:5283 _masamune_iai on every dodge, CD MASA_IAI_CD; calm resets when hurt
        const taken = num(c.g.hits_taken ?? 2), d = Math.min(K.FLEE_CAP, c.sh.dodgeRaw), top = 1 / K.MASA_IAI_CD;
        const rate = d < 1 ? Math.min(top, taken * d / (1 - d)) : top;
        const q = rate > 0 ? Math.exp(-taken / rate) : 0; // no hit between two cuts (Poisson)
        let calm = K.MASA_CALM_STACKS * Math.pow(q, K.MASA_CALM_STACKS);
        for (let k = 0; k < K.MASA_CALM_STACKS; k++) calm += k * (1 - q) * Math.pow(q, k);
        if (c.g.masa_calm != null && c.g.masa_calm !== "") calm = Math.min(K.MASA_CALM_STACKS, num(c.g.masa_calm));
        const hit = hitOf(c, c.sh.basicAtk * K.MASA_IAI * (1 + K.MASA_CALM * calm), "lg_masamune", c.ba.element, "basic", c.sh.basicMult);
        return { name: "Masamune: iai cut on dodge", hit, every: rate > 0 ? 1 / rate : Infinity, dps: hit * rate,
          note: `${pctOf(d)} dodge with ${taken} hits taken/s → ${rate.toFixed(2)} cuts/s (max ${top.toFixed(2)}); calm ${calm.toFixed(2)} stacks (+${K.MASA_CALM * 100}% each, max ${K.MASA_CALM_STACKS}); radius ${K.MASA_IAI_RADIUS} × √area` };
      },
      u_excalibur(c) { // uniques.gd:1732 excal_cast / 3767 peak per skill / 1791 overload_power / 2832 flat hit
        let rate = 0, energyPerSec = 0, barePerSec = 0;
        for (const [id, lv] of Object.entries(c.sh.b.skills || {})) {
          if (!DB.SKILLS[id] || DB.SKILLS[id].damage == null || !lv) continue;
          const h = skillHit(c.sh, id, lv, c.t);
          if (!h.cd) continue;
          rate += h.casts / h.cd;
          const e = h.expected * h.casts / h.cd * num(c.fx.u_excalibur); // the strongest hit of each cast is banked
          energyPerSec += e;
          barePerSec += e / targetMults(c.sh, c.t, h.element, { tag: id }).again; // uniques.gd:3796 pk[2] = hit / hit_again (main.gd:7086)
        }
        const steps = DB.U_EX_STAGE_CASTS, stage = steps.length, casts = steps.reduce((x, y) => x + y, 0);
        const charge = rate > 0 ? casts / Math.min(rate, 1 / K.U_EX_CAST_GAP) : Infinity;
        const floor = c.sh.basicAtk * (c.ba.ranged ? c.sh.arrowBonus : 1) * 4;
        const blast = Math.max(energyPerSec * charge, floor) * DB.U_EX_MULT[stage];
        const bareK = energyPerSec > 0 ? Math.min(1, barePerSec / energyPerSec) : 1, burn = exBurn(c.sh, c.t, blast, bareK), hit = blast + burn;
        return { name: "Excalibur: Excaliblast at stage " + stage + " (R)", hit, every: charge, dps: isFinite(charge) ? hit / charge : 0,
          note: `${casts} skill casts to stage ${stage} (${rate.toFixed(2)} casts/s, one per ${K.U_EX_CAST_GAP} s at most); power = banked peak hits × ${DB.U_EX_MULT[stage]}, a flat hit on every monster in the wave (no other multipliers) ${fmtN(blast)} + a burn ${fmtN(burn)} (power × ${(bareK * 100).toFixed(0)}% bare share × ${K.U_EX_BURN}, uniques.gd:2875); released at once when full` };
      },
    };
    // Excalibur's burn (uniques.gd:2875, 0.2.15): burn_on(power × bare_k × U_EX_BURN / ex_scale), ex_scale = max(1, dmg_mult × skill_mult);
    // the pool (dots.gd:121, no INT share: u_excalibur is no skill tag) ticks as source poison, fire, tag u_excalibur (dots.gd:413)
    function exBurn(sh, t, power, bareK) {
      const fx = sh.effects, kind = sh.skillMultFor("u_excalibur"), exScale = Math.max(1, sh.dmgMult * kind), tt = K.BURN_TIME * (1 + num(fx.burn_time));
      const pool = power * bareK * K.U_EX_BURN / exScale * K.BURN_IGNITE * (1 + num(fx.burn_power)) * tt / K.BURN_TIME;
      const fire = targetMults(sh, t, "fire", { source: "poison", tag: "u_excalibur" });
      const burnCrit = t.boss || t.elite ? 1 : 1 + K.BURN_CRIT * Math.max(0, sh.critDmg - 1) * Math.min(1, sh.crit);
      return pool * fire.m * sh.dmgMult * kind * fire.el * fire.after * burnCrit;
    }
    function volcanoRate(sh) { // own skill casts per second (Ifrit heat, uniques.gd:1015 after_cast)
      return Object.entries(sh.b.skills || {}).filter(([id, lv]) => lv && DB.SKILLS[id] && DB.SKILLS[id].cooldown != null && DB.SKILLS[id].type !== "passive")
        .reduce((a, [id, lv]) => a + (1 + Math.min(sh.doubleCast(id).chance, sh.doubleCast(id).maxCasts)) / (skillValue(id, "cooldown", lv) * sh.cdFor(id)), 0);
    }
    function uniqueAttacks(sh, t) {
      t = t || {};
      const c = { sh, t, fx: sh.effects, g: sh.b.engine || {}, ba: basicAttack(sh, t), autoKind: sh.procMult * procLevelMult(sh.b.level) };
      return Object.keys(UNIQUE_ATTACKS).filter((k) => c.fx[k] != null).map((k) => { const r = UNIQUE_ATTACKS[k](c); return r && { key: k, ...r }; }).filter(Boolean);
    }

    // Quadrille on a card / item Heal, on attack or when hit (skills.gd:634-648): amount ÷ proc_level_mult when the proc kind wins over
    // own_proc_mult, × proc_bake (held, on attack only); hit with tag proc:heal[@hit] → kind_mult = own_proc_mult (main.gd:6836), × Steel Body
    function cardSmite(sh, t, p) {
      const { castId, lv, held, castsPerSec, own, procK, tag } = p, fx = sh.effects;
      const kind = own ? Math.max(procK, sh.skillMultFor(castId, true) * (1 + num(fx.proc_power))) : procK;
      const base = skillValue(castId, "amount", lv) / (kind <= procK ? procLevelMult(sh.b.level) : 1) * (1 + num(fx.heal_power)) * sh.supportMult * K.LG_HEAL_DMG;
      const tm = targetMults(sh, t, "holy", { tag });
      const hit = base * tm.m * sh.dmgMult * kind * steelProc(sh) * tm.el * tm.after * critAvg(sh, tm) * held;
      return { kind, hit, count: 1, dps: hit * castsPerSec, smite: "Quadrille smite" };
    }

    // ---------- procs (player.gd:3846 on_basic_hit, 3975 _proc_cast, 4127 proc_kind_mult) ----------
    const procLevelMult = (lv) => 1 + K.PROC_LEVEL_DMG * (Math.min(lv, K.PROC_LEVEL_SOFT) - 1) + K.PROC_LEVEL_DMG_LATE * Math.max(0, lv - K.PROC_LEVEL_SOFT);
    // when-hit procs (player.gd:4237 proc_kind_mult(true)): chance × hit_proc, cooldown PROC_HIT_CD per skill, no banking
    function steelProc(sh) { // skills.gd:464 steel_proc = proc_power × buff_boost while Steel Body lasts; × on every proc kind (player.gd:4241)
      const sid = ownedBase(sh.b, "steel_body");
      return sid && (sh.b.powers || []).includes("steel_body") ? 1 + skillValue(sid, "proc_power", sh.b.skills[sid]) * (1 + num(sh.effects.buff_power)) : 1;
    }
    function whenHitProc(c, pr, s, castId, lv) {
      const { sh, t, owned } = c, skill = pr.skill, fx = sh.effects;
      const retal = (sh.b.pacts || []).includes("retaliation");
      const pw = sh.b.powers || []; // player.gd:4354: Gospel and Steel Body add to the when-hit chance
      const hitMore = 1 + num(fx.hit_proc) + (retal ? DB.PACTS.retaliation.retaliate.chance : 0) + (pw.includes("gospel") ? K.GOSPEL_HIT_PROC : 0) + (pw.includes("steel_body") ? K.STEEL_HIT_PROC : 0);
      const odds = Math.min(1, pr.chance * hitMore);
      const castsPerSec = Math.min(c.taken * odds, 1 / KP.PROC_HIT_CD);
      const root = retal ? DB.PACTS.retaliation.retaliate.hp_root : K.PROC_HIT_HP_ROOT;
      const hpPart = 1 + Math.sqrt(Math.max(0, sh.maxHp)) * root;
      const strVit = Math.max(sh.stats.str, sh.stats.vit);
      const intPart = "int" in skillStats(skill) ? K.STR_DMG * Math.max(0, sh.stats.int - strVit) : 0;
      const procK = (1 + K.STR_DMG * strVit + num(sh.mods.proc_dmg) + intPart) * procLevelMult(sh.b.level) * K.PROC_DMG * num(DB.PROC_SKILL_DMG[skill] ?? 1) * (1 + num(fx.proc_power)) * hpPart;
      if (smiteOn(sh, skill)) return { ...pr, lv, odds, castsPerSec, held: 1, ...cardSmite(sh, t, { castId, lv, held: 1, castsPerSec, own: owned(skill), procK, tag: "proc:heal@hit" }) };
      if (s.damage == null) return { ...pr, lv, odds, castsPerSec, held: 1, noDamage: true };
      let kind = procK;
      if (owned(skill)) kind = Math.max(kind, sh.skillMultFor(castId, true) * (1 + num(fx.proc_power))); // _own_proc_mult (player.gd:4178) uses skill_mult_plain
      kind *= steelProc(sh);
      const h = skillHit(sh, castId, lv, t, { kind, held: 1, tag: "proc:" + skill + "@hit" });
      return { ...pr, lv, odds, castsPerSec, held: 1, kind, hit: h.expected, count: h.count, perCast: h.perCast, dps: h.perCast * castsPerSec, react: h.react, element: h.element, periodic: false, notes: h.notes };
    }
    // basic-attack procs (player.gd:3846-4120): chance × proc_more × hit power per hit, one cast per gap, banked attempts (1 + saved)^0.75
    function basicProc(c, pr, s, castId, lv) {
      const { sh, t, owned, ba } = c, skill = pr.skill, fx = sh.effects;
      const odds = pr.chance * c.more * ba.hitPower;
      const attempts = odds * ba.procChecksPerSec;
      const groundGap = s.type === "ground" && !s.heal_amount;
      const gap = (groundGap ? K.PROC_GROUND_GAP_MS : K.PROC_GAP_MS) / 1000;
      const perGap = attempts * gap;
      const castsPerSec = perGap >= 1 ? 1 / gap : attempts;
      const held = perGap >= 1 ? Math.pow(perGap, K.PROC_HELD_POW) : 1;
      const intExtra = "int" in skillStats(skill) ? K.STR_DMG * Math.max(0, sh.stats.int - sh.basicStat) : 0; // proc_int_basic uses basic_stat()
      const procK = (sh.basicMult + num(sh.mods.proc_dmg) + intExtra) * procLevelMult(sh.b.level) * K.PROC_DMG * num(DB.PROC_SKILL_DMG[skill] ?? 1) * (1 + num(fx.proc_power));
      if (smiteOn(sh, skill)) return { ...pr, lv, odds, attempts, castsPerSec, held, ...cardSmite(sh, t, { castId, lv, held, castsPerSec, own: owned(skill), procK, tag: "proc:heal" }) };
      if (s.damage == null) return { ...pr, lv, odds, attempts, castsPerSec, held, noDamage: true };
      let kind = procK;
      if (owned(skill)) kind = Math.max(kind, sh.skillMultFor(castId, true) * (1 + num(fx.proc_power))); // _own_proc_mult (player.gd:4178) uses skill_mult_plain
      kind *= steelProc(sh);
      const h = skillHit(sh, castId, lv, t, { kind, held, tag: "proc:" + skill });
      return { ...pr, lv, odds, attempts, castsPerSec, held, kind, hit: h.expected, count: h.count, perCast: h.perCast, dps: h.perCast * castsPerSec, react: h.react, element: h.element, periodic: perGap >= 1, notes: h.notes };
    }
    function procRowOf(c, pr0) {
      const skill = pr0.skill, s = DB.SKILLS[skill];
      if (!s) return null;
      const pr = skill === "investigate" && c.sh.effects.lg_kaiser != null ? { ...pr0, from: pr0.from + " (Kaiser: also blasts the splash area, player.gd:3866)" } : pr0;
      if (pr.card && c.owned(skill)) return { ...pr, skipped: true, note: "You own " + s.name + ": the card does not cast it; it adds " + (pr.chance * K.CARD_OWN_SKILL_DMG * 100).toFixed(0) + "% to its damage multiplier instead." };
      const castId = c.sk[skill + "_x"] ? skill + "_x" : skill;
      const lv = Math.max(pr.level || 1, num(c.sk[castId]));
      return pr.whenHit ? whenHitProc(c, pr, s, castId, lv) : basicProc(c, pr, s, castId, lv);
    }
    function procs(sh, t) {
      t = t || {};
      const sk = sh.b.skills || {};
      // Lyre of Bragi (player.gd:3848): proc chance ×LG_LYRE_PROCS during Bis (BIS_TIME of every Bis period), averaged
      const lyre = sh.effects.lg_lyre != null && ownsSong(sh) ? 1 + (K.LG_LYRE_PROCS - 1) * K.BIS_TIME / bisPeriod(sh) : 1;
      const c = { sh, t, sk, ba: basicAttack(sh, t), more: (1 + num(sh.effects.proc_chance)) * lyre, taken: num((sh.b.engine || {}).hits_taken ?? 2), owned: (x) => sk[x] || sk[x + "_x"] };
      return sh.procList.map((pr) => procRowOf(c, pr)).filter(Boolean);
    }

    // ---------- DoTs per application (dots.gd, main.gd apply_poison/_poison_hit) ----------
    function dotBase(sh, s, id, level, t) { // the hit the DoTs are built from, with the target chain divided out (again)
      const fx = sh.effects;
      if (!s) { const tm = targetMults(sh, t, sh.basicEl, { source: "basic" }); return { base: sh.basicAtk * tm.m / tm.again, kind: sh.basicMult }; }
      const amp = s.magic && num(fx.amp) > 0 ? 1 + fx.amp : 1;
      const tm = targetMults(sh, t, sh.elementOf(s), { bossDmg: s.boss_dmg, tag: id });
      return { base: skillValue(id, "damage", level) * amp * sh.arrowMult(s) * tm.m / tm.again, kind: sh.skillMultFor(id) };
    }
    function burnDot(sh, s, id, t, b) {
      const fx = sh.effects, burnChance = s ? Math.max(num(s.burn_chance), num(fx.skill_burn)) : num(fx.burn_hit);
      if (!(burnChance > 0)) return null;
      const fire = targetMults(sh, t, "fire", { source: "poison" });
      const tt = K.BURN_TIME * (1 + num(fx.burn_time)) * num(s && s.burn_long ? s.burn_long : 1);
      const intShare = s ? num(skillStats(id).int) : 0;
      const pool = b.base * K.BURN_IGNITE * (1 + K.BURN_MAGIC * intShare) * (1 + num(fx.burn_power)) * tt / K.BURN_TIME;
      const burnCrit = t.boss || t.elite ? 1 : 1 + K.BURN_CRIT * Math.max(0, sh.critDmg - 1) * Math.min(1, sh.crit);
      return { kind: "Burn", chance: Math.min(1, burnChance), total: pool * fire.m * sh.dmgMult * b.kind * fire.el * fire.after * burnCrit, over: tt,
        note: `Total over ${tt}s per ignition. +${K.BURN_HEAT * 100}% per heat level (re-ignitions), ×(1 + ${K.BURN_CROWD} × burning foes, max +${K.BURN_CROWD_MAX * 100}%). weak_bonus applies at the hit AND at every tick when fire is strong.` };
    }
    function bleedDot(sh, s, t, b) {
      const fx = sh.effects;
      const spearBleed = s && s.lance ? num(fx.spear_bleed) : 0;
      const bleedChance = s ? Math.min(1, num(s.bleed_chance) + spearBleed) : num(fx.bleed_hit);
      if (!(bleedChance > 0)) return null;
      const stacks = s ? num(s.bleed_stacks || 1) : 1;
      const store = b.base * K.BLEED_STORE * stacks * (1 + num(fx.bleed_power));
      const neutral = targetMults(sh, t, "neutral", { source: "poison" });
      const swingNote = s ? "" : `Basic swings roll it once per swing weighted hits^${K.DOT_SWING_POW} (swing_dot_weight). `;
      return { kind: "Bleed", chance: bleedChance, total: store * K.BLEED_BURST_MULT * (1 + num(fx.bleed_dmg)) * neutral.m * sh.dmgMult * b.kind * neutral.el * neutral.after * critAvg(sh), over: K.BLEED_TIME,
        note: swingNote + `Per application, paid when it bursts (${Math.max(1, K.BLEED_BURST_AT - num(fx.bleed_at))} stacks or ${K.BLEED_TIME}s); can crit; splashes ${K.BLEED_SPLASH * 100}% around.` };
    }
    function poisonDot(sh, t, swingsPerSec) { // basic attack poison_hit (player.gd:3836, main.gd:9827 _poison_hit every 0.5 s)
      const fx = sh.effects;
      if (!(num(fx.poison_hit) > 0)) return null;
      const T = num((sh.b.engine || {}).fight_time) || 30, doses = (1 + Math.floor(num(fx.poison_stack))) * num(swingsPerSec);
      const pois = targetMults(sh, t, "poison", { source: "poison" });
      const dps = sh.basicAtk * fx.poison_hit * Math.pow(sh.swing, K.POISON_SPEED_POW);
      const top = K.POISON_GROW_MAX * (1 + K.POISON_GROW_PER_CAP * num(fx.poison_cap));
      const growth = K.POISON_GROWTH + num(fx.poison_growth);
      const cap = Math.round(K.POISON_MAX_STACKS * (1 + num(fx.poison_cap)));
      const tick = (n) => dps * K.POISON_FLAT * 0.5 * Math.min(top, Math.pow(growth, n - 1)) * (1 + num(fx.poison_dmg)) * pois.m * sh.dmgMult * sh.basicMult * pois.el * pois.after;
      let avg = 0; // the 0.5 s ticks over the fight, stacks = min(cap, doses so far)
      for (let tt = 0.5; tt <= T; tt += 0.5) avg += doses > 0 ? tick(Math.max(1, Math.min(cap, Math.floor(doses * tt)))) : 0;
      avg /= Math.max(1, Math.floor(T / 0.5));
      if (!(doses > 0)) avg = tick(cap);
      return { kind: "Poison", chance: 1, total: avg * 2, over: 1, perSec: true,
        note: `Per second averaged over ${T} s (fight_time) as one dose per swing stacks to ${cap} (at ${cap}: ${Math.round(tick(cap) * 2)}/s, 1 stack: ${Math.round(tick(1) * 2)}/s). Growth ×${growth.toFixed(3)} per stack, capped ×${top}. Poisoned targets take +${K.POISON_CORRODE * 100}% per stack from everything (corrosion).` };
    }
    function ammoDots(sh, s, t, b, out) { // arrows / bullets with a DoT roll
      const ranged = (!s && sh.cls.basic && sh.cls.basic.ranged) || (s && s.uses_arrows);
      const ammoDot = sh.ammoDef.dot && ranged ? sh.ammoDef.dot : "";
      if (!ammoDot) return;
      const a = num(DB.AMMO_DOT[ammoDot]), row = out.find((o) => o.kind.toLowerCase() === ammoDot), name = sh.ammoDef.name;
      if (row) { row.chance = 1 - (1 - row.chance) * (1 - a); row.note += ` Ammo (${name}) adds a ${a * 100}% roll.`; return; }
      if (ammoDot === "poison") { out.push({ kind: "Poison (ammo)", chance: a, total: b.base * K.AMMO_POISON, over: K.POISON_HIT_TIME, note: `${name}: ${a * 100}% per hit to apply poison worth hit × ${K.AMMO_POISON}; it then grows like any poison.` }); return; }
      const key = ammoDot === "burn" ? "burn_hit" : "bleed_hit";
      out.push(...dots({ ...sh, ammoDef: {}, effects: { ...sh.effects, [key]: a } }, null, 0, t).filter((o) => o.kind.toLowerCase() === ammoDot).map((o) => ({ ...o, note: `${name}: ${a * 100}% per shot. ` + o.note })));
    }
    function dots(sh, id, level, t) {
      t = t || {};
      const s = id ? DB.SKILLS[id] : null, b = dotBase(sh, s, id, level, t);
      const out = [burnDot(sh, s, id, t, b), bleedDot(sh, s, t, b), s ? null : poisonDot(sh, t)].filter(Boolean);
      ammoDots(sh, s, t, b, out);
      return out;
    }

    // ---------- elemental reactions (main.gd _wiz_combo / _wiz_react) ----------
    const REACTIONS = [["Vapor (fire+water)", 1.0, "area"], ["Conduct (water+wind)", 0.8, "chain ×" + K.COMBO_CHAIN + ", stun"], ["Blaze (fire+wind)", 0.6, "spread, re-marks fire"],
      ["Lava (earth+fire)", K.COMBO_LAVA, "area"], ["Mud (earth+water)", K.COMBO_SIDE, "area, slow"], ["Sand (earth+wind)", K.COMBO_SIDE, "area, blind"]];
    // the reaction lands as its own hit: damage_enemy(..., "skill", "neutral", "wiz_combo") through the whole chain, INT skill mult
    function comboSecond(sh, t) {
      const tm = targetMults(sh, t, "neutral", { tag: "wiz_combo" });
      return tm.m * sh.dmgMult * sh.skillMultFor("wiz_combo") * tm.el * tm.after * critAvg(sh, tm);
    }
    const comboOnFor = (sh) => DB.COMBO_JOBS.includes(sh.job.id) || (sh.b.pacts || []).includes("elements"); // player.gd:2741
    const COMBO_FACTOR = { vapor: 1, conduct: 0.8, blaze: 0.6, lava: K.COMBO_LAVA, mud: K.COMBO_SIDE, sand: K.COMBO_SIDE }; // main.gd:11243-11332, one hit each on a lone target
    const COMBO_NAME = { vapor: "Vapor", conduct: "Conduct", blaze: "Blaze", lava: "Lava", mud: "Mud", sand: "Sand" };
    // every hit that can mark / react on the one target: owned magic skills of a combo element, any proc of one (TI_MAGIC is true for
    // proc: tags, main.gd:6563), and ghost Soul Strike hits that detonate the mark (main.gd:6808)
    function comboStreams(sh, t) { return [...skillComboStreams(sh, t), ...procComboStreams(sh, t)]; }
    function skillComboStreams(sh, t) {
      const out = [];
      for (const [id, lv] of Object.entries(sh.b.skills || {})) {
        const s = DB.SKILLS[id];
        if (!s || s.damage == null || !lv || isSummonSkill(s) || s.combo_only) continue;
        const h = skillHit(sh, id, lv, t);
        if (!h.cd || String(h.element).includes("/")) continue;
        const mark = s.magic && DB.COMBO_ELEMENTS.includes(h.element), soul = h.element === "ghost" && soulOf(id);
        if (mark || soul) out.push({ name: s.name, el: h.element, soul, possess: baseSkill(id) === "soul_strike" && id.endsWith("_x"), react: h.react, n: Math.max(1, Math.round(h.count)), period: h.cd / h.casts });
      }
      return out;
    }
    function procComboStreams(sh, t) {
      const out = [];
      for (const p of procs(sh, t)) {
        if (p.skipped || p.noDamage || !(p.castsPerSec > 0)) continue;
        const soul = p.element === "ghost" && soulOf(p.skill);
        if (!DB.COMBO_ELEMENTS.includes(p.element) && !soul) continue;
        out.push({ name: p.from, el: p.element, soul, possess: false, react: p.react, n: Math.max(1, Math.round(p.count || 1)), period: p.periodic ? 1 / p.castsPerSec : 0, rate: p.castsPerSec });
      }
      return out;
    }
    // seeded run of the mark state machine over COMBO_SIM_TIME s: skills on their cooldown, procs as random arrivals
    const COMBO_SIM_TIME = 600;
    function comboEvents(streams) {
      const rand = rng(7), ev = [];
      for (const [i, st] of streams.entries()) {
        if (st.period > 0) for (let tt = st.phase ?? rand() * st.period; tt < COMBO_SIM_TIME; tt += st.period) ev.push([tt, i]);
        else for (let tt = -Math.log(1 - rand()) / st.rate; tt < COMBO_SIM_TIME; tt += -Math.log(1 - rand()) / st.rate) ev.push([tt, i]);
      }
      return ev.sort((a, b) => a[0] - b[0]);
    }
    function comboRun(streams) {
      const S = { mark: "", until: 0, soulAt: -99, possess: null, win: -1, count: 0, refire: [] }, got = {};
      const possessK = (tt) => { if (S.possess == null) return 1; const k = S.possess > tt ? 1 + K.SOUL_POSSESS_DMG : 1; S.possess = null; return k; };
      const capped = (tt) => { if (tt - S.win > 0.1) { S.win = tt; S.count = 0; } if (S.count >= K.COMBO_CAP) return true; S.count++; return false; };
      const land = (tt, kind, dmg) => { got[kind] = got[kind] || { n: 0, dmg: 0 }; got[kind].n++; got[kind].dmg += dmg * COMBO_FACTOR[kind]; if (kind === "blaze") S.refire.push(tt + 0.05); };
      const markAt = (tt, el) => { S.mark = el; S.until = tt + K.COMBO_MARK_TIME; };
      const hit = (tt, st) => {
        const live = S.mark !== "" && S.until > tt;
        if (st.soul) { // skills.gd:2117 soul_detonate: consumes any live mark, SOUL_COMBO_GAP per enemy
          if (!live || tt < S.soulAt + K.SOUL_COMBO_GAP || capped(tt)) return;
          S.soulAt = tt;
          const kind = DB.SOUL_COMBO_KIND[S.mark] || "blaze";
          S.mark = "";
          land(tt, kind, st.react * K.SOUL_COMBO_MULT * possessK(tt));
          if (st.possess) S.possess = tt + K.SOUL_POSSESS_TIME;
          return;
        }
        if (!live || S.mark === st.el) { markAt(tt, st.el); return; } // main.gd:11164
        if (capped(tt)) return;
        const kind = comboKind(S.mark, st.el);
        S.mark = "";
        land(tt, kind, st.react * possessK(tt));
      };
      for (const [tt, i] of comboEvents(streams)) {
        while (S.refire.length && S.refire[0] <= tt) markAt(S.refire.shift(), "fire"); // Blaze re-marks fire 0.05 s later (main.gd:11300)
        for (let k = 0; k < streams[i].n; k++) hit(tt, streams[i]);
      }
      return got;
    }
    function elementalCombo(sh, t) { // one meter bar, "Elemental Combo" (tag wiz_combo)
      if (!comboOnFor(sh)) return null;
      const streams = comboStreams(sh, t);
      if (!streams.some((x) => !x.soul)) return null;
      const got = comboRun(streams), k = K.COMBO_MULT * (1 + num(sh.effects.combo_dmg)) * comboSecond(sh, t);
      const kinds = Object.entries(got).sort((a, b) => b[1].dmg - a[1].dmg);
      const n = kinds.reduce((a, [, g]) => a + g.n, 0), total = kinds.reduce((a, [, g]) => a + g.dmg, 0) * k;
      if (!(n > 0)) return { group: "Elemental combo", name: "Elemental Combo", hit: 0, hits: 1, every: null, dps: 0, note: "no two different elements land on the target within " + K.COMBO_MARK_TIME + " s" };
      return { group: "Elemental combo", name: "Elemental Combo", hit: total / n, hits: 1, every: COMBO_SIM_TIME / n, dps: total / COMBO_SIM_TIME,
        note: kinds.map(([kind, g]) => COMBO_NAME[kind] + " " + (g.n / COMBO_SIM_TIME).toFixed(2) + "/s × " + fmtN(g.dmg * k / g.n)).join(", ") + " — from " + [...new Set(streams.map((x) => x.name + " (" + x.el + ")"))].join(", ") };
    }
    function reactions(sh, id, level, t) {
      t = t || {};
      const s = DB.SKILLS[id];
      const base = skillValue(id, "damage", level) * (s.magic && num(sh.effects.amp) > 0 ? 1 + sh.effects.amp : 1);
      const tm = targetMults(sh, t, sh.elementOf(s), { bossDmg: s.boss_dmg, tag: id });
      const react = base * tm.pre / tm.again * K.COMBO_MULT * (1 + num(sh.effects.combo_dmg));
      const k2 = comboSecond(sh, t);
      return REACTIONS.filter(([name]) => name.toLowerCase().includes(s.element || "-"))
        .map(([name, f, shape]) => ({ name, shape, hit: react * f * k2 }));
    }

    // ---------- summons: plants, Doram pets, homunculus (summons.gd, doram.gd, homunculus.gd, main.gd _core_summon) ----------
    function summonPace(sh) { // Doram.aspd_share / summon_hits: summons attack faster with your attack speed
      const bare = Math.max(0.1, (200 - num(sh.cls.basic && sh.cls.basic.aspd)) * 0.02);
      const speed = bare / Math.max(1e-6, sh.attackDelay / Math.max(1, sh.swing));
      const share = Math.min(1, Math.max(K.SUMMON_ASPD_MIN, 1 / speed));
      const over = speed * K.SUMMON_ASPD_MIN;
      return { share, hits: over > 1 ? Math.pow(over, K.SUMMON_HITS_POW) : 1 };
    }
    function summonCore(sh, t) { // _core_summon
      let k = 1;
      if (t.boss || t.elite) k *= 1 + K.SUMMON_BOSS_DMG + num(sh.effects.summon_boss);
      if (sh.swing > 1) k *= Math.pow(sh.swing, K.SUMMON_OVERFLOW_POW);
      return k;
    }
    function plantRow(c, id, lv, s) { // plants (Bio Cannibalize)
      const { sh, pace, power } = c;
      const dmg = skillValue(id, "damage", lv) * (1 + num(sh.effects.homun_power)) * power * K.SUMMON_POWER * pace.hits;
      // skills.gd:681 each cast plants `count` for `duration` s, at most MAX_PLANTS (summons.gd:27): alive on average = count × duration / cooldown
      const dc = sh.doubleCast(id), cd = skillValue(id, "cooldown", lv) * sh.cdFor(id) / (1 + Math.min(dc.chance, dc.maxCasts));
      const n = Math.min(num((EN.Summons || {}).MAX_PLANTS) || Infinity, Math.max(1, Math.floor(skillValue(id, "count", lv))) * skillValue(id, "duration", lv) / cd);
      const every = num(s.tick || 1) * pace.share;
      const hit = c.hitOf(dmg, s.element || "neutral", id);
      return { name: s.name + " ×" + n.toFixed(2), hit, every, dps: hit * n / every, note: `${n.toFixed(2)} alive on average (count × duration / cooldown, max ${(EN.Summons || {}).MAX_PLANTS}); chains to ${K.PLANT_CHAIN} more at ${K.PLANT_CHAIN_SHARE * 100}% (other targets)` };
    }
    function pickyHatch(on) { // Exquisite Foxtail (doram.gd:325 _hatch): each Picky that bursts hatches one more at ×DORAM_PICKY_HATCH damage and time, DORAM_PICKY_GENS times
      let extra = 0, bursts = 1;
      for (let g = 1, k = K.DORAM_PICKY_HATCH; on && g <= K.DORAM_PICKY_GENS; g++, k *= K.DORAM_PICKY_HATCH) { extra += k * k; bursts += k; }
      return { extra, bursts };
    }
    // Doram pets (doram.gd:40 cast, :108 _spawn): each cast brings count + summon_count pets for `duration` s; past MAX_PETS the new one
    // merges its damage into the last (same total), so alive on average = pets × duration / cooldown. A pet bites every tick × aspd_share
    // (summon_hits in its damage); Tarou: every scar-th bite bursts × scar_dmg around the target (summons.gd:117); Picky: bursts × burst fire on expiry
    function doramPetRow(c, id, lv, s) {
      const { sh, pace, power } = c;
      const n = Math.max(1, Math.floor(skillValue(id, "count", lv)) + Math.floor(num(sh.effects.summon_count)));
      const dc = sh.doubleCast(id), cd = skillValue(id, "cooldown", lv) * sh.cdFor(id) / (1 + Math.min(dc.chance, dc.maxCasts));
      const alive = n * skillValue(id, "duration", lv) / cd;
      const dmg = skillValue(id, "damage", lv) * power * K.SUMMON_POWER * pace.hits;
      const every = (s.tick == null ? 0.8 : s.tick) * pace.share; // doram.gd:130 s.tick or 0.8 s
      const hit = c.hitOf(dmg, s.element || "neutral", id);
      const chain = s.doram === "picky" && sh.effects.lg_picky_chain != null, { extra, bursts } = pickyHatch(chain);
      const scar = s.doram === "tarou" && num(s.scar) > 0 ? num(s.scar_dmg) / num(s.scar) : 0;
      const burstHit = num(s.burst) > 0 ? c.hitOf(dmg * s.burst, "fire", id) : 0;
      const dps = hit * alive / every * (1 + scar) * (1 + extra) + burstHit * n / cd * bursts;
      const note = [alive.toFixed(2) + " alive on average (pets × duration / cooldown)", scar ? "every " + s.scar + "th bite bursts ×" + s.scar_dmg + " (in DPS)" : "",
        burstHit ? "each bursts ×" + s.burst + " fire when it leaves (in DPS)" : "", chain ? "hatchlings add ×" + (1 + extra).toFixed(3) + " pet attacks" : ""].filter(Boolean).join("; ");
      return { name: s.name + " pets ×" + alive.toFixed(2) + (chain ? " + hatchlings" : ""), hit, every, dps, note };
    }
    function summonSkillRow(c, id, lv) {
      const s = DB.SKILLS[id];
      if (!s || s.damage == null) return null;
      if (s.type === "summon") return plantRow(c, id, lv, s);
      return s.type === "doram" && ["picky", "tarou"].includes(s.doram) ? doramPetRow(c, id, lv, s) : null;
    }
    // unique summons (uniques.gd:760-800, summons.gd:27 plant: dmg × summon_power × SUMMON_POWER); tags u_maya / u_bone are AUTOCAST + summon tags
    function mayaRow(c) { // one ant every U_MAYA_EVERY s while < u_maya, each lives U_MAYA_TIME s, bites every 0.8 s (MAYA_SK tick), U_BASE × U_MAYA_DMG earth; spawn burst U_BASE × U_MAYA_BURST
      const { sh, pace, power } = c, cap = num(sh.effects.u_maya);
      const ants = Math.min(cap, K.U_MAYA_TIME / K.U_MAYA_EVERY), every = 0.8 * pace.share;
      const hit = c.autoHit(K.U_BASE * K.U_MAYA_DMG * power * K.SUMMON_POWER * pace.hits, "earth"), burst = c.autoHit(K.U_BASE * K.U_MAYA_BURST, "earth");
      return { name: "Crown of Maya: soldier ants ×" + ants.toFixed(1), hit, every, dps: hit * ants / every + burst / K.U_MAYA_EVERY, parts: { bites: hit * ants / every, burst: burst / K.U_MAYA_EVERY }, note: "steady state min(" + cap + ", " + K.U_MAYA_TIME + " s / " + K.U_MAYA_EVERY + " s); + a spawn burst of " + fmtN(burst) + " every " + K.U_MAYA_EVERY + " s (in DPS)" };
    }
    // Megingjard (player.gd:5426 on kill +1 Thor stack up to THOR_MAX, all reset THOR_TIME s after the last kill; main.gd:6888 every hit
    // × (1 + THOR_STACK × stacks)): the average stacks over the fight with seeded random kills
    function thorStacks(sh) {
      const kps = killsPerSec(sh), T = num((sh.b.engine || {}).fight_time) || 30;
      if (sh.effects.thor == null || !(kps > 0)) return 0;
      const rand = rng(17);
      let tt = 0, last = -1e9, n = 0, area = 0;
      while (tt < T) {
        const gap = -Math.log(1 - rand()) / kps, next = Math.min(T, tt + gap);
        const live = Math.min(next, last + K.THOR_TIME) - tt; // stacks hold until THOR_TIME after the last kill
        if (live > 0) area += n * live;
        tt = next;
        if (tt >= T) break;
        if (tt - last > K.THOR_TIME) n = 0;
        n = Math.min(K.THOR_MAX, n + 1); last = tt;
      }
      return area / T;
    }
    function boneRow(c) { // on a boss: a Skeleton General every U_BONE_GENERAL_EVERY s for U_BONE_GENERAL_TIME s, U_BASE × U_BONE_DMG × U_BONE_GENERAL_DMG shadow; kind + U_BONE_HP_DMG × hp_stat (main.gd:6852)
      const { sh, t, pace, power } = c, rise = pctOf(num(sh.effects.u_bone));
      const extra = K.U_BONE_HP_DMG * sh.hpStat * procLevelMult(sh.b.level);
      const skel = Math.min(K.U_BONE_MAX, killsPerSec(sh) * num(sh.effects.u_bone) * K.U_BONE_TIME), skelHit = c.autoHit(K.U_BASE * K.U_BONE_DMG * power * K.SUMMON_POWER * pace.hits, "shadow", extra);
      if (!t.boss) return { name: "Bone Helm: skeletons from kills ×" + skel.toFixed(1), hit: skelHit, every: 0.6 * pace.share, dps: skelHit * skel / (0.6 * pace.share), note: "alive = min(" + K.U_BONE_MAX + ", kills/s × " + rise + " × " + K.U_BONE_TIME + " s); " + rise + " of kills rise (up to " + K.U_BONE_MAX + ", " + K.U_BONE_TIME + " s); paced by kills, not in DPS; pick a boss target for the Skeleton General" };
      const n = K.U_BONE_GENERAL_TIME / K.U_BONE_GENERAL_EVERY, every = 0.8 * pace.share;
      const hit = c.autoHit(K.U_BASE * K.U_BONE_DMG * K.U_BONE_GENERAL_DMG * power * K.SUMMON_POWER * pace.hits, "shadow", extra);
      return { name: "Bone Helm: Skeleton Generals ×" + n.toFixed(1), hit, every, dps: hit * n / every, note: "one per " + K.U_BONE_GENERAL_EVERY + " s near a boss, lasts " + K.U_BONE_GENERAL_TIME + " s; skeletons from kills (" + rise + " of non-boss kills, up to " + K.U_BONE_MAX + ") are not in single-target DPS" };
    }
    // homunculi (homunculus.gd:110-160 attack every `every` × aspd_share, homun_atk × dmg × _power × summon_hits; :178 the mutated special
    // every MUTATION_SPECIAL × cd_for); one row per homunculus: the chosen one and the extra kinds up to homun_cap
    const HOMUN_EL3 = ["fire", "water", "wind"];
    function homunRows(c) {
      const { sh, power, sk } = c;
      const baseHom = num(sk.call_homunculus) || (homunAllowed(sh.b) ? 1 : 0); // embryo_baby = Lv1
      const homLv = num(sk.call_homunculus_x) ? K.MAX_SKILL_LEVEL + num(sk.call_homunculus_x) : baseHom;
      if (!DB.HOMUNCULI[sh.b.homunculus] || !(homLv > 0)) return [];
      const kinds = [sh.b.homunculus, ...(sh.b.homun_extra || []).filter((k, i, a) => DB.HOMUNCULI[k] && k !== sh.b.homunculus && a.indexOf(k) === i)].slice(0, Math.max(1, sh.homunCap));
      const homAtk = (num(sh.cls.basic && sh.cls.basic.atk) + (1 + sh.stats.int * K.RO_STAT_PER_PICK) * K.BASIC_STR_ATK) * sh.feel.dmg; // player.gd:3158
      const mut = homunMutated(sh.b), mutK = mut ? 1 + K.MUTATION_POWER + K.MUTATION_PACK * (kinds.length - 1) : 1; // homunculus.gd:69-77
      const pw = (1 + K.HOMUN_PER_LEVEL * (homLv - 1)) * power * (1 + num(sh.effects.homun_power)) * K.HOMUN_POWER * mutK;
      return kinds.map((kind) => homunKindRow(c, kind, homAtk * pw, homLv, mut));
    }
    function homunKindRow(c, kind, atk, homLv, mut) {
      const { sh, pace } = c, d = DB.HOMUNCULI[kind], vanil = kind === "homun_vanilmirth";
      const hit3 = (base) => (vanil ? HOMUN_EL3.reduce((a, el) => a + c.hitOf(base, el, kind), 0) / 3 : c.hitOf(base, "neutral", kind)); // a random element
      const dmg = atk * num(d.dmg) * pace.hits, hits = Math.max(1, Math.floor(num(d.hits) || 1));
      const puddle = d.puddle ? Math.round(num(d.puddle) / 0.5) * 0.25 : 0; // a 0.5 s zone at dmg × 0.25 under the target
      const hit = hit3(dmg) * hits * (1 + puddle), every = num(d.every) * pace.share;
      let note = puddle ? "+ a puddle of " + puddle + "× under the target" : "";
      if (hits > 1) note = hits + " hits per attack";
      const row = { name: "Homunculus " + kind.replace("homun_", "") + " Lv" + homLv, hit, every, dps: hit / every, note };
      const sp = mut ? HOMUN_SPECIAL[kind] : null;
      if (sp) { // the special has no summon_hits (homunculus.gd:179)
        const spEl = kind === "homun_amistr" ? "earth" : "neutral"; // Vanilmirth: a strike × 1.5 + a 2.5 s puddle × 0.3 (homunculus.gd:224-233)
        const spHit = vanil ? hit3(atk * num(d.dmg) * sp) * (1 + Math.round(2.5 / 0.5) * 0.3 / sp) : c.hitOf(atk * num(d.dmg) * sp, spEl, kind);
        const spEvery = K.MUTATION_SPECIAL * sh.cdFor("call_homunculus");
        row.dps += spHit / spEvery;
        row.note = [row.note, "mutated special ×" + sp + " every " + spEvery.toFixed(1) + " s (" + fmtN(spHit) + ", in DPS)"].filter(Boolean).join("; ");
      }
      return row;
    }
    const HOMUN_SPECIAL = { homun_amistr: 3, homun_filir: 8, homun_vanilmirth: 1.5 }; // homunculus.gd:194-233 (Lif heals)
    // MVP pet skills (main.gd:16522 _pet_skill, :16613 _pet_hit): nova hits all in its radius, strikes hit `count` DIFFERENT monsters (one
    // on a lone target); tag pet:<id> is no skill (skill_mult); a dot rides on each hit: burn_on(dmg × BURN_ONCE), apply_poison(dmg × POISON_DPS,
    // PET_DOT_POISON_TIME), bleed_on(dmg)
    function petRows(c) {
      const { sh, t } = c, out = [];
      const pet = DB.PETS[sh.b.pet], psk = pet && pet.skill;
      for (const ps of psk ? [psk, psk.extra].filter((x) => x && x.dmg) : []) {
        const dmg = ps.dmg * K.MVP_PET_DMG * (1 + K.MVP_PET_LEVEL_DMG * (sh.b.level - 1)), tag = "pet:" + sh.b.pet;
        const tm = targetMults(sh, t, ps.element || "neutral", { tag });
        const kind = sh.skillMultFor(tag), hit = dmg * tm.m * sh.dmgMult * kind * tm.el * tm.after * critAvg(sh, tm);
        const dot = petDot(sh, t, ps, dmg, tag, kind, psk.every), many = ps.kind === "strikes" && num(ps.count) > 1;
        out.push({ name: "Pet " + pet.name + ": " + (ps.name || psk.name), hit, every: psk.every, dps: (hit + dot.total) / psk.every,
          note: [petShape(ps, many),
            ps.splash ? `splash ${ps.splash} m at 60% (other targets)` : "", dot.note, ps.status ? ps.status + " (not bosses)" : ""].filter(Boolean).join(", ") });
      }
      return out;
    }
    function petDot(sh, t, ps, dmg, tag, kind, every) {
      const fx = sh.effects;
      if (ps.dot === "burn") {
        const tt = K.BURN_TIME * (1 + num(fx.burn_time)), fire = targetMults(sh, t, "fire", { source: "poison", tag });
        const pool = dmg * K.BURN_ONCE * K.BURN_IGNITE * (1 + num(fx.burn_power)) * tt / K.BURN_TIME;
        const crit = t.boss || t.elite ? 1 : 1 + K.BURN_CRIT * Math.max(0, sh.critDmg - 1) * Math.min(1, sh.crit);
        return { total: pool * fire.m * sh.dmgMult * kind * fire.el * fire.after * crit, note: "+ a burn of dmg × " + K.BURN_ONCE + " (in DPS)" };
      }
      if (ps.dot === "poison") { // one stack per cast; ticks every 0.5 s while it lasts (within the pet's cooldown)
        const ticks = Math.floor(Math.min(K.PET_DOT_POISON_TIME, every) / 0.5), pois = targetMults(sh, t, "poison", { source: "poison", tag });
        return { total: dmg * K.POISON_DPS * K.POISON_FLAT * 0.5 * ticks * (1 + num(fx.poison_dmg)) * pois.m * sh.dmgMult * kind * pois.el * pois.after, note: "+ " + ticks + " poison ticks (in DPS)" };
      }
      if (ps.dot === "bleed") { // a stack that bursts later (dots.gd:255), can crit
        const neu = targetMults(sh, t, "neutral", { source: "poison", tag });
        return { total: dmg * K.BLEED_STORE * (1 + num(fx.bleed_power)) * K.BLEED_BURST_MULT * (1 + num(fx.bleed_dmg)) * neu.m * sh.dmgMult * kind * neu.el * neu.after * critAvg(sh), note: "+ a bleed stack (in DPS)" };
      }
      return { total: 0, note: ps.mark ? "marks" : "" };
    }
    function summons(sh, t) {
      t = t || {};
      const pace = summonPace(sh), core = summonCore(sh, t), sk = sh.b.skills || {};
      const c = { sh, t, pace, core, sk, power: 1 + num(sh.effects.summon_dmg),
        hitOf: (base, el, kindId) => { const tm = targetMults(sh, t, el); return base * tm.m * sh.dmgMult * sh.skillMultFor(kindId) * tm.el * tm.after * core * critAvg(sh, tm); },
        autoHit: (base, el, extra) => { const tm = targetMults(sh, t, el); return base * tm.m * sh.dmgMult * (sh.procMult * procLevelMult(sh.b.level) + (extra || 0)) * tm.el * tm.after * core * critAvg(sh, tm); } };
      const out = Object.entries(sk).map(([id, lv]) => summonSkillRow(c, id, lv));
      if (sh.effects.u_maya != null) out.push(mayaRow(c));
      if (sh.effects.u_bone != null) out.push(boneRow(c));
      out.push(...homunRows(c), ...petRows(c));
      return out.filter(Boolean);
    }

    // ---------- Gunslinger Dragon Tail (rebel.gd) ----------
    function dragonTail(sh, id, level, t) {
      if (sh.b.class !== "gunslinger" || !(DB.GUN_MARK_SKILLS || []).includes(id.replace(/_x$/, ""))) return null;
      const s = DB.SKILLS[id];
      const blast = skillValue(id, "damage", level) * K.DRAGON_TAIL_MULT;
      const tm = targetMults(sh, t || {}, "fire");
      const mult = (sh.skillBase + K.INT_SKILL_DMG * Math.max(sh.stats.str, sh.stats.int)) * sh.skillAmp; // tag dragon_tail is not a skill: skill_mult
      const hit = blast * tm.m * sh.dmgMult * mult * tm.el * tm.after * critAvg(sh, tm);
      return { perMark: hit, boss: hit * K.DRAGON_TAIL_BOSS_MULT / K.DRAGON_TAIL_MULT * K.CRIMSON_BOSS_STACKS, gap: K.DRAGON_TAIL_GAP, max: K.CRIMSON_MAX, name: s.name };
    }

    // Rebel's Dragon Tail (rebel.gd:38 on_cast, :106): each own gun-skill cast (not an autocast) blows the Crimson marks at most once per
    // DRAGON_TAIL_GAP s with that cast's damage × DRAGON_TAIL_MULT, fire; hits re-mark. A boss stays marked until CRIMSON_BOSS_STACKS casts
    // marked it (one stack per cast, rebel.gd:58), then takes × DRAGON_TAIL_BOSS_MULT × stacks instead
    function dragonTailRow(sh, t) {
      if (sh.b.class !== "gunslinger") return null;
      let rate = 0, dmg = 0;
      for (const [id, lv] of Object.entries(sh.b.skills || {})) {
        const s = DB.SKILLS[id];
        if (!s || !lv || !(DB.GUN_MARK_SKILLS || []).includes(baseSkill(id)) || s.cooldown == null) continue;
        const h = skillHit(sh, id, lv, t), r = h.cd ? h.casts / h.cd : 0;
        rate += r; dmg += r * skillValue(id, "damage", lv) * sh.arrowMult(s);
      }
      if (!(rate > 0)) return null;
      const base = dmg / rate, boss = !!t.boss;
      const blasts = boss ? rate / K.CRIMSON_BOSS_STACKS : Math.min(rate, 1 / K.DRAGON_TAIL_GAP); // the blasting cast marks stack 1 again
      const k = boss ? K.DRAGON_TAIL_BOSS_MULT * K.CRIMSON_BOSS_STACKS : K.DRAGON_TAIL_MULT;
      const hit = ownHit(sh, t, base * k, "fire", "skill", "dragon_tail");
      return { group: "Job", name: "Dragon Tail", tag: "dragon_tail", element: "fire", hit, hits: 1, every: 1 / blasts, dps: hit * blasts,
        note: (boss ? "a boss blows at " + K.CRIMSON_BOSS_STACKS + " stacks (every " + K.CRIMSON_BOSS_STACKS + " gun casts)" : "every gun cast, max one per " + K.DRAGON_TAIL_GAP + " s") + "; " + rate.toFixed(2) + " gun casts/s" };
    }
    // Blacksmith forge (main.gd:11598 forge_heat, :11616 forge_up, :11678 forge_break): forging hits (basic / skill, one per FORGE_HIT_GAP s)
    // heat the weapon; at 1 heat it tries +1 and breaks with FORGE_BREAK × (levels above safe), max 0.9; a break blasts and resets to the
    // safe level; at forge_max it stops. No steady rate: the expected breaks over the fight (fight_time), seeded runs
    function forgeSetup(sh) { // forge_safe / forge_floor / forge_max / forge_break_chance (player.gd:2891-2933)
      const w = sh.b.gear && sh.b.gear.weapon, sk = sh.b.skills || {};
      const r = w ? w.refine || 0 : 0, safe0 = w ? refineSafe(w) : num((DB.REFINE_SAFE || {}).weapon);
      const mpt = (sh.b.powers || []).includes("over_thrust_x") ? K.MPT_BREAK : 1;
      return { lv0: Math.max(safe0, r), breakSafe: sk.oridecon_research ? Math.max(safe0, r) : safe0, top: forgeCap({ b: sh.b, job: sh.job }, r),
        step: (sh.job.id === "whitesmith" ? K.FORGE_BREAK_WS : K.FORGE_BREAK) * mpt };
    }
    function forgeRun(f, R, heat, T, rand, acc) { // one fight: climb, break, reset
      let lv = f.lv0, tt = 0;
      while (lv < f.top) {
        tt += Math.ceil((1 + K.FORGE_HEAT_GROWTH * lv) / heat - 1e-9) / R;
        if (tt > T) return;
        if (rand() < Math.min(0.9, Math.max(0, f.step * (lv + 1 - f.breakSafe)))) { acc.n++; acc.lvSum += lv; lv = f.lv0; } else lv++;
      }
    }
    function forgeBreaks(sh, rateBasic, rateSkill, T) {
      const R = Math.min(1 / K.FORGE_HIT_GAP, rateBasic + rateSkill);
      if (!(R > 0)) return { n: 0, lvSum: 0 };
      const share = rateBasic / (rateBasic + rateSkill), heat = share * K.FORGE_HEAT_BASIC + (1 - share) * K.FORGE_HEAT_SKILL;
      const f = forgeSetup(sh), rand = rng(11), RUNS = 200, acc = { n: 0, lvSum: 0 };
      for (let run = 0; run < RUNS; run++) forgeRun(f, R, heat, T, rand, acc);
      return { n: acc.n / RUNS, lvSum: acc.lvSum / RUNS };
    }
    function extraBarRows(sh, t) {
      const out = [], sk = sh.b.skills || {}, g = sh.b.engine || {}, fx = sh.effects;
      const row = (name, tag, element, hit, every, note) => out.push({ group: "Job", name, tag, element, hit, hits: 1, every, dps: every ? hit / every : null, note });
      const mirrors = Math.floor(num(g.mirrors));
      if (sk.mirror_image_x && mirrors > 0) { // main.gd:7004 _core_mirror: every basic hit, each shadow strikes base × mult, source basic
        const ba = basicAttack(sh, t), share = skillValue("mirror_image_x", "mult", sk.mirror_image_x);
        const dps = ba.dps * (1 - ba.comboShare) * share * mirrors;
        out.push({ group: "Basic", name: "Mirror Image shadows ×" + mirrors, tag: "mirror_image_x", element: ba.element, hit: ba.per * ba.crit * share * mirrors, hits: 1, every: 1 / ba.swingsPerSec, dps,
          note: "each basic hit: " + mirrors + " shadows × " + share + " of it (own bar in game)" });
      }
      if (num(fx.sea_wave) > 0) out.push(...seaWaveRows(sh, t, sk, fx));
      if (sk.dissonance_x && sh.b.songs && ownsSong(sh)) out.push(tarotRow(sh, t, sk.dissonance_x));
      if (sh.job.id === "paladin" && (sh.b.powers || []).includes("martyr")) row("Martyr's Reckoning wave", "martyrs_reckoning", "holy",
        ownHit(sh, t, sh.basicAtk * EN.paladin.V2_WAVE_MULT, "holy", "skill", "martyrs_reckoning"), null, "hits the monsters around your target, not the target, once per " + EN.paladin.V2_WAVE_GAP + " s (paladin.gd:263)");
      if (sk.pushcart && g.moving) row("Cart ram (Pushcart)", "pushcart", sh.basicEl, ownHit(sh, t, KP.CART_RAM_DMG + KP.CART_RAM_PER * (sk.pushcart - 1), sh.basicEl, "skill", "pushcart"), KP.CART_RAM_EVERY_MS / 1000,
        "while you move and the cart rubs the target (player.gd:3022): once per " + KP.CART_RAM_EVERY_MS + " ms per monster");
      return out;
    }
    // Tarot of Fate (encore.gd:141 on every Bis while Dissonance EX plays, :196 tarot): a weighted card (:266); on a lone target The Tower
    // hits × TAROT_TOWER_DMG, Temperance × 0.5, The Devil × TAROT_DEVIL_DMG as shadow; the Wheel draws two more (no Wheel)
    function tarotRow(sh, t, lv) {
      const C = DB.TAROT_CARDS, w = (k) => num((C[k] || {}).w), all = Object.keys(C).reduce((a, k) => a + w(k), 0), noWheel = all - w("wheel");
      const g = sh.b.engine || {}, chorus = 1 + K.CHORUS_DMG * Math.max(0, num(g.songs_n) - 1); // song_power without the Bis cast (set after the draw, encore.gd:144)
      const base = skillValue("dissonance_x", "damage", lv) * (1 + num(sh.effects.song_dmg)) * chorus, el = sh.elementOf(DB.SKILLS.dissonance_x);
      const one = (w("tower") * ownHit(sh, t, base * K.TAROT_TOWER_DMG, el, "skill", "dissonance_x") + w("temperance") * ownHit(sh, t, base * 0.5, el, "skill", "dissonance_x")
        + w("devil") * ownHit(sh, t, base * K.TAROT_DEVIL_DMG, "shadow", "skill", "dissonance_x")) / noWheel;
      const hit = one * (noWheel / all + 2 * w("wheel") / all), every = bisPeriod(sh);
      return { group: "Job", name: "Tarot of Fate (Dissonance EX)", tag: "dissonance_x", element: el, hit, hits: 1, every, dps: hit / every,
        note: "a card on every Bis (every " + every.toFixed(2) + " s); in Dissonance EX's bar in game. The Devil's +" + K.TAROT_DEVIL_FRAIL * 100 + "% damage taken and The Sun's party buff are not counted" };
    }
    // Spirit of Sea (doram.gd:528 sea_wave): every heal / barrier you cast bursts into amount × sea_wave, water, around the one you covered
    function seaWaveRows(sh, t, sk, fx) {
      const out = [];
      for (const [id, lv] of Object.entries(sk)) {
        const s = DB.SKILLS[id];
        if (!s || !lv || !["heal", "shield"].includes(s.type) || s.cooldown == null) continue;
        const grace = (key) => (sh.graceOn(id) ? num(fx[key]) : 0);
        const amount = s.type === "heal" // skills.gd:660 heal, :576 shield
          ? (skillValue(id, "amount", lv) * (1 + sh.maxHp * K.HEAL_HP_PCT)) * (1 + num(fx.heal_power) + grace("grace_heal")) * sh.supportMult
          : (skillValue(id, "amount", lv) + sh.maxHp * num(s.amount_hp)) * sh.supportMult * (1 + grace("grace_shield")) * (1 + K.VIT_SHIELD * sh.stats.vit);
        const every = skillValue(id, "cooldown", lv) * sh.cdFor(id);
        const hit = ownHit(sh, t, amount * fx.sea_wave, "water", "skill", "spirit_of_sea");
        out.push({ group: "Job", name: "Sea wave after " + s.name, tag: "spirit_of_sea", element: "water", hit, hits: 1, every, dps: hit / every,
          note: "each cast on cooldown (a barrier recasts only below half, skills.gd:587); the target must be near you" });
      }
      return out;
    }
    function skillHitsPerSec(sh, t) { // own skill hits on the target per second
      let n = 0;
      for (const [id, lv] of Object.entries(sh.b.skills || {})) {
        const s = DB.SKILLS[id];
        if (!s || s.damage == null || !lv || s.cooldown == null) continue;
        const h = skillHit(sh, id, lv, t);
        if (h.cd) n += h.count * h.casts / h.cd;
      }
      return n;
    }
    function forgeBreakRows(sh, t) {
      if (!(EN.FORGE_JOBS || []).includes(sh.job.id)) return [];
      const ba = basicAttack(sh, t), T = num((sh.b.engine || {}).fight_time) || 30;
      const fb = forgeBreaks(sh, ba.swingsPerSec * ba.hits, skillHitsPerSec(sh, t), T);
      if (!(fb.n > 0)) return [{ group: "Job", name: "Forge Blast", tag: "forge_blast", element: sh.basicEl, hit: 0, hits: 1, every: null, dps: 0, note: "no forge break within " + T + " s (fight_time)" }];
      const lv = fb.lvSum / fb.n, out = [];
      const blast = ownHit(sh, t, sh.basicAtk * (K.FORGE_BLAST + K.FORGE_BLAST_PER * lv), sh.basicEl, "skill", "forge_blast");
      out.push({ group: "Job", name: "Forge Blast", tag: "forge_blast", element: sh.basicEl, hit: blast, hits: 1, every: T / fb.n, dps: blast * fb.n / T,
        note: fb.n.toFixed(2) + " breaks in " + T + " s (fight_time) at +" + lv.toFixed(1) + " on average; each resets the forge to the safe level" });
      if (sh.effects.lg_molten != null) out.push(moltenRow(sh, t, lv, fb.n / T));
      return out;
    }
    function moltenRow(sh, t, lv, rate) { // forge.gd:286: a molten pool for MOLTEN_TIME s, every 0.5 s tick feeds the burn (dots.gd:111 burn_on)
        const ticks = Math.round(K.MOLTEN_TIME / num(DB.SKILLS.molten_metal.tick || 0.5));
        const fire = targetMults(sh, t, "fire", { source: "poison" }), tt = K.BURN_TIME * (1 + num(sh.effects.burn_time));
        const pool = sh.basicAtk * (K.MOLTEN_IGNITE + K.MOLTEN_PER * lv) * K.BURN_IGNITE * (1 + num(sh.effects.burn_power)) * tt / K.BURN_TIME;
        const burnCrit = t.boss || t.elite ? 1 : 1 + K.BURN_CRIT * Math.max(0, sh.critDmg - 1) * Math.min(1, sh.crit);
        const hit = ticks * pool * fire.m * sh.dmgMult * sh.skillMultFor("molten_metal") * fire.el * fire.after * burnCrit;
        return { group: "Job", name: "Molten metal (Dwarven Hammer)", tag: "molten_metal", element: "fire", hit, hits: 1, every: 1 / rate, dps: hit * rate,
          note: "per break: a pool of " + ticks + " burn ignitions on a target standing in it (burn heat not counted)" };
    }
    // Poise on a boss (stagger.gd:305 add): statuses that land (main.gd:9590 apply_status -> add(duration), try_status :9691) and
    // stagger_hit per hit (stagger.gd:85 on_hit), each tag at most once per SKILL_GAP s; fill = min(d, STATUS_MAX_TIME) × (1 + status_time)
    // × (1 + wing_fill). Full -> break: stun, LOCK + stun s without fill, the bar × grow
    function poiseFill(sh, t) {
      const fx = sh.effects, S = EN.stagger, per = num(fx.stagger_hit), k = (1 + num(fx.status_time)) * (1 + num(fx.wing_fill));
      const one = (d) => Math.min(d, K.STATUS_MAX_TIME) * k;
      const ba = basicAttack(sh, t), dm = Math.min(1 + K.DURATION_MAX, 1 + sh.durationRaw);
      let fill = per > 0 ? perSec(ba.swingsPerSec, S.SKILL_GAP) * one(per) : 0;
      for (const [id, lv] of Object.entries(sh.b.skills || {})) fill += skillPoise(sh, t, id, lv, (hits, chance, d) => (per > 0 ? perSec(hits, S.SKILL_GAP) * one(per) : 0) + (chance > 0 ? perSec(hits * chance, S.SKILL_GAP) * one(d * dm) : 0));
      const deb = num(fx.stagger_debuff); // stagger.gd:424 Signum Crucis / Lex Aeterna / Provoke fill stagger_debuff s, once per DEBUFF_GAP s each
      if (deb > 0) for (const [id, lv] of Object.entries(sh.b.skills || {})) {
        if (!["signum_crucis", "lex_aeterna", "provoke"].includes(baseSkill(id)) || !lv || DB.SKILLS[id].cooldown == null) continue;
        fill += Math.min(1 / (skillValue(id, "cooldown", lv) * sh.cdFor(id)), 1 / S.DEBUFF_GAP) * one(deb);
      }
      return fill;
    }
    function skillPoise(sh, t, id, lv, f) { // one skill's hits/s, status chance and status time (try_status, main.gd:9691)
      const s = DB.SKILLS[id];
      if (!s || s.damage == null || !lv || s.cooldown == null) return 0;
      const h = skillHit(sh, id, lv, t);
      if (!h.cd) return 0;
      const chance = s.status ? Math.min(1, skillValue(id, "status_chance", lv) + num(sh.effects.status_chance)) : 0;
      return f(h.count * h.casts / h.cd, chance, num(s.status_time || 2));
    }
    function poiseBreaks(sh, t, T) { // break times over the fight
      const S = EN.stagger, fx = sh.effects, F = poiseFill(sh, t), out = [];
      if (!(F > 0)) return out;
      const smith = (EN.FORGE_JOBS || []).includes(sh.job.id), longer = 1 + num(fx.status_time);
      const stun = Math.min(S.STUN * longer, S.STUN_MAX) + num(fx.wing_stun) + (smith ? S.SMITH_STUN : 0);
      const grow0 = Math.max(S.GROW_MIN, S.GROW - num(fx.stagger_grow)), grow = smith ? Math.min(grow0, S.SMITH_GROW) : grow0;
      let max = S.SIZE, tt = 0;
      while (out.length < 100) {
        tt += max / F;
        if (tt > T) break;
        out.push(tt);
        tt += stun + S.LOCK; max *= grow;
      }
      return out;
    }
    // Wrath of Thor (stagger.gd:110 _thor): each break of a boss strikes it for your DPS on it × thor_bolt s × min(THOR_STORM_MAX, 1 + thor_storm × n),
    // source poison (no crit), tag thor_bolt; the chain and the storm hit other monsters
    function thorRow(sh, t, rows) {
      const fx = sh.effects;
      if (!(num(fx.thor_bolt) > 0) || !t.boss) return null;
      const T = num((sh.b.engine || {}).fight_time) || 30, br = poiseBreaks(sh, t, T);
      const dps = rows.reduce((a, r) => a + num(r.dps), 0), S = EN.stagger;
      if (!br.length) return { group: "Set", name: "Wrath of Thor", tag: "thor_bolt", element: "neutral", hit: 0, hits: 1, every: null, dps: 0, note: "no Poise break within " + T + " s (fight_time)" };
      const tm = targetMults(sh, t, "neutral", { source: "poison", tag: "thor_bolt" });
      const chain = tm.m * sh.dmgMult * sh.skillMultFor("thor_bolt") * tm.el * tm.after * comaBoss(sh, t);
      const total = br.reduce((a, _, n) => a + dps * fx.thor_bolt * Math.min(S.THOR_STORM_MAX, 1 + num(fx.thor_storm) * n) * chain, 0);
      return { group: "Set", name: "Wrath of Thor", tag: "thor_bolt", element: "neutral", hit: total / br.length, hits: 1, every: T / br.length, dps: total / T,
        note: br.length + " Poise breaks in " + T + " s (fill " + poiseFill(sh, t).toFixed(2) + "/s); each strikes " + fx.thor_bolt + " s of your " + fmtN(dps) + " DPS (source poison, × dmg_mult and skill_mult again as in the game)" };
    }
    // ---------- the damage table: every damage source of the build against the target, single hit + theoretical DPS ----------
    // rows { group, name, hit (one expected hit, crits averaged), hits (per cast / swing), every (s between casts), dps (null = no steady rate), note }
    function skillRows(sh, t, id, lv) {
      const s = DB.SKILLS[id], h = skillHit(sh, id, lv, t), rows = [];
      const every = h.cd ? h.cd / h.casts : null;
      if (!h.cd) rows.push({ group: "Skill", id, name: s.name + " Lv" + lv, element: h.element, hit: h.expected, hits: h.count, every, dps: null, note: "no cooldown: cast by other means" });
      for (const [i, p] of h.parts.entries()) {
        if (!h.cd) break;
        rows.push(i === 0
          ? { group: "Skill", id, name: s.name + " Lv" + lv, element: h.element, hit: p.hit, hits: h.count, every, dps: p.dps, note: (h.notes || []).map((n) => n[0]).join("; ") }
          : { group: "Item effect", name: p.name, hit: p.hit, hits: p.hits, every, dps: p.dps, note: p.meter });
      }
      rows.push(...dotRowsOf(s.name, dots(sh, id, lv, t), h.cd ? h.casts / h.cd * h.count : 0, burnKFor(sh)));
      return rows;
    }
    function procRow(p) {
      const name = p.from + " → " + (p.smite ? p.smite + " on " : "") + ((DB.SKILLS[p.skill] || {}).name || p.skill) + " Lv" + p.lv;
      const banked = p.held > 1 ? ", banked ×" + p.held.toFixed(2) : "";
      const per = p.whenHit ? "hit taken" : "hit";
      const note = p.noDamage ? "no damage" : pctOf(p.odds) + " per " + per + banked;
      return { group: p.whenHit ? "Proc (when hit)" : "Proc (on hit)", name, hit: p.noDamage ? 0 : p.hit, hits: p.count || 1, every: p.castsPerSec > 0 ? 1 / p.castsPerSec : null, dps: p.noDamage ? 0 : p.dps, note };
    }
    // Monk combo (player.gd:3798 trigger on a basic swing; main.gd:8297 monk_combo, 8256 _combo_hits, 8128 _combo_finish):
    // 3 Trifecta hits ×1, 4 Quadruple hits ×chain_combo, Raging Thrust ×combo_finish, all basic_atk × (1 + COMBO_CHARGE_DMG × charges)
    // × swing_hits^COMBO_SWING_POW, source basic; with ≥ COMBO_CRUSH_AT charges Chain Crush (combo_only) fires ×(1 + COMBO_CRUSH_PER × charges)
    const chargeK = (c) => 1 + K.COMBO_CHARGE_DMG * Math.min(K.COMBO_CHARGE_MAX, c);
    // seeded run of the combos over the fight: one roll per basic swing (player.gd:3798), each combo hit adds a charge (main.gd:8372) and is
    // worth (1 + COMBO_CHARGE_DMG × charges) (main.gd:8405); charges reset COMBO_CHARGE_KEEP s after the last one (:8365); a full combo with
    // ≥ COMBO_CRUSH_AT charges ends in Chain Crush × (1 + COMBO_CRUSH_PER × charges) and empties them (:8149-8164)
    function monkComboRun(swingEvery, chance, chain, finish, crush, T) {
      const rand = rng(23), w = { tri: 0, chain: 0, finish: 0, combos: 0, crushes: 0, crushK: 0 }, at = chargeK;
      let charge = 0, last = -1e9;
      const full = chain > 0 && finish > 0;
      const hits = (n, k, key) => { for (let i = 0; i < n; i++) w[key] += k * at(charge++); };
      for (let tt = 0; tt < T; tt += swingEvery) {
        if (rand() >= chance) continue;
        if (tt - last > K.COMBO_CHARGE_KEEP) charge = 0;
        w.combos++;
        hits(3, 1, "tri");
        if (chain > 0) hits(4, chain, "chain");
        if (full) hits(1, finish, "finish");
        charge = Math.min(K.COMBO_CHARGE_MAX, charge); last = tt;
        if (crush && full && charge >= K.COMBO_CRUSH_AT) { w.crushes++; w.crushK += 1 + K.COMBO_CRUSH_PER * charge; charge = 0; }
      }
      return w;
    }
    function monkCombo(sh, t) {
      const fx = sh.effects, tri = num(fx.triple);
      if (!(tri > 0)) return [];
      const ba = basicAttack(sh, t), swingK = Math.pow(Math.max(1, sh.swing), K.COMBO_SWING_POW);
      const aspd = num(sh.mods.aspd) + (num(sh.mods.spheres) > 0 ? K.SPHERE_ASPD * num(sh.spheres) : 0);
      const chance = Math.min(1, tri * (fx.lg_berserk != null ? K.LG_FURY_START : 1) * (1 + K.COMBO_ASPD_START * Math.max(0, aspd)));
      const chain = num(fx.chain_combo), finish = num(fx.combo_finish);
      const rate = ba.swingsPerSec * chance, gap = rate > 0 ? 1 / rate : Infinity, T = num((sh.b.engine || {}).fight_time) || 30;
      const crushId = ["chain_crush_x", "chain_crush"].find((k) => (sh.b.skills || {})[k]);
      const w = monkComboRun(1 / ba.swingsPerSec, chance, chain, finish, !!crushId, Math.max(T, 60));
      const span = Math.max(T, 60), one = ba.per * ba.crit * swingK, per = (x) => (w.combos ? one * x / w.combos : 0); // per combo, averaged over the run
      const rows = [{ group: "Combo", name: "Raging Trifecta Blow (3 hits)", hit: per(w.tri) / 3, hits: 3, every: gap, dps: one * w.tri / span,
        note: pctOf(chance) + " per basic swing (+" + K.COMBO_ASPD_START * 100 + "% per ASPD bonus); charges +" + K.COMBO_CHARGE_DMG * 100 + "% each, lost " + K.COMBO_CHARGE_KEEP + " s after the last combo" }];
      if (chain > 0) rows.push({ group: "Combo", name: "Raging Quadruple Blow (4 hits ×" + chain + ")", hit: per(w.chain) / 4, hits: 4, every: gap, dps: one * w.chain / span, note: "" });
      if (finish > 0 && chain > 0) rows.push({ group: "Combo", name: "Raging Thrust ×" + finish, hit: per(w.finish), hits: 1, every: gap, dps: one * w.finish / span, note: "also hits a line behind at " + K.RAGING_LINE_SHARE * 100 + "% (other targets)" });
      if (crushId && w.crushes > 0) {
        const h = skillHit(sh, crushId, sh.b.skills[crushId], t), k = w.crushK / w.crushes;
        const hit = h.expected * h.count * k * swingK;
        rows.push({ group: "Combo", name: DB.SKILLS[crushId].name + " ×" + ((k - 1) / K.COMBO_CRUSH_PER).toFixed(1) + " charges", hit, hits: 1, every: span / w.crushes, dps: hit * w.crushes / span,
          note: w.crushes + " in " + span + " s: after a full combo with ≥ " + K.COMBO_CRUSH_AT + " charges, not on its cooldown" });
      }
      return rows;
    }
    // the game keeps every Coma extra in one meter row, u_coma (main.gd:7164 _core_meter); on a boss it lifts every hit, so the
    // basic attack, procs, summons and unique attacks give their Coma part to that row too
    function meterComa(sh, t, rows) {
      const cf = comaBoss(sh, t), out = [], coma = { group: "Item effect", name: "Coma (Lich's Bone Wand)", hit: 0, hits: 1, every: null, dps: 0, note: "own bar in game (u_coma): the extra of every comatose hit" };
      for (const r of rows) {
        if (r.name.startsWith("Coma (")) { coma.dps += r.dps || 0; coma.hit = Math.max(coma.hit, r.hit); continue; }
        if (cf > 1 && ["Basic", "Proc (on hit)", "Proc (when hit)", "Summon", "Unique / legendary", "Combo"].includes(r.group) && r.dps) {
          const extra = r.dps * (1 - 1 / cf);
          coma.dps += extra;
          out.push({ ...r, dps: r.dps - extra, hit: r.hit / cf });
          continue;
        }
        out.push(r);
      }
      if (coma.dps > 0) out.push(coma);
      return out;
    }
    // Lex Aeterna (skills.gd:434, main.gd:6923): a cast marks the target; its NEXT skill hit takes ×mult and spends it, the extra on
    // its own meter row (lex_aeterna). Rate = Lex casts/s (never above skill hits/s); the next hit = average skill hit by hit rate
    function lexRow(sh, t, rows) {
      const id = ["lex_aeterna_x", "lex_aeterna"].find((k) => (sh.b.skills || {})[k]);
      const mult = debuffValues(sh, t).lex;
      if (!id || !(mult > 1) || DB.SKILLS[id].cooldown == null) return null;
      const lv = sh.b.skills[id], dc = sh.doubleCast(id), casts = (1 + Math.min(dc.chance, dc.maxCasts)) / (skillValue(id, "cooldown", lv) * sh.cdFor(id));
      const skills = rows.filter((r) => r.group === "Skill" && r.dps > 0 && r.hit > 0), hitsPerSec = skills.reduce((a, r) => a + r.dps / r.hit, 0);
      if (!(hitsPerSec > 0)) return null;
      const avg = skills.reduce((a, r) => a + r.dps, 0) / hitsPerSec, rate = Math.min(casts, hitsPerSec);
      return { group: "Item effect", name: "Lex Aeterna ×" + mult.toFixed(2) + " on the next skill hit", hit: avg * (mult - 1), hits: 1, every: 1 / rate, dps: avg * (mult - 1) * rate,
        note: "own bar in game (lex_aeterna); the target's Lex checkbox is ignored here, the table uses your cast rate" };
    }
    // burn heat (dots.gd:111-150): a re-ignition after heat_gap = BURN_HEAT_EVERY + BURN_HEAT_EVERY_PER × heat adds +1 heat; earlier ones
    // pull the next step in by BURN_HEAT_PUSH × gap (not before gap / BURN_HEAT_HASTE); each tick × (1 + BURN_HEAT × heat). Simulated over the
    // fight (engine input fight_time, default 30 s) and averaged; one burning monster: crowd × (1 + BURN_CROWD) (dots.gd:371)
    function burnHeatAvg(rate, T) {
      if (!(rate > 0)) return 1;
      const dt = 1 / rate;
      let heat = 0, at = K.BURN_HEAT_EVERY, from = 0, sum = 0, n = 0;
      for (let time = dt; time <= T + 1e-9; time += dt) {
        const gap = K.BURN_HEAT_EVERY + K.BURN_HEAT_EVERY_PER * heat;
        if (time >= at) { heat++; from = time; at = time + K.BURN_HEAT_EVERY + K.BURN_HEAT_EVERY_PER * heat; }
        else at = Math.max(from + gap / K.BURN_HEAT_HASTE, at - gap * K.BURN_HEAT_PUSH);
        sum += 1 + K.BURN_HEAT * heat; n++;
      }
      return n ? sum / n : 1;
    }
    function burnKFor(sh) {
      const T = num((sh.b.engine || {}).fight_time) || 30, crowd = 1 + Math.min(K.BURN_CROWD_MAX, K.BURN_CROWD);
      const k = (rate) => { const hot = burnHeatAvg(rate, T); k.heatPct = Math.round((hot - 1) * 100); return hot * crowd; };
      return k;
    }
    // every source in the order of the meter's groups; a source returns a row, rows or null
    const TABLE_SOURCES = [
      (sh, t) => Object.entries(sh.b.skills || {}).flatMap(([id, lv]) => { const s = DB.SKILLS[id]; return s && s.damage != null && lv && !isSummonSkill(s) && !s.combo_only ? skillRows(sh, t, id, lv) : []; }), // combo_only fire inside the combo
      monkCombo, basicRows,
      (sh, t) => procs(sh, t).filter((p) => !p.skipped).map(procRow),
      elementalCombo, autoCounterRow, defenceRows, foodRows, runRows, jobBarRows, dragonTailRow, forgeBreakRows, extraBarRows,
      (sh, t) => summons(sh, t).map(asRow("Summon")),
      (sh, t) => uniqueAttacks(sh, t).map(asRow("Unique / legendary")),
    ];
    // every modifier the relations measure: a stat / effect key at the largest value any item, card, pact, food, pet, set or
    // title gives (1 when nothing does), every pact and every power; with dishes too when asked (the builder's own build)
    let bigValues = null;
    function largestValues() {
      if (bigValues) return bigValues;
      bigValues = {};
      const bump = (o) => { for (const [k, v] of Object.entries(o || {})) if (typeof v === "number") bigValues[k] = Math.max(bigValues[k] || 0, Math.abs(v)); };
      for (const tb of ["ITEMS", "CARDS", "PACTS", "RECIPES", "PETS", "SETS", "TITLES"]) for (const d of Object.values(DB[tb] || {})) ["mods", "effects", "refine", "full_mods", "full_effects"].forEach((fl) => bump(d[fl]));
      return bigValues;
    }
    function modifierSet(withDishes) {
      const big = largestValues();
      const out = Object.keys(DB.STAT_INFO).map((k) => ({ id: "key:" + k, apply: (b) => ({ ...b, extra: { ...b.extra, [k]: Math.max(num((b.extra || {})[k]), big[k] || 1) } }) }));
      for (const id of Object.keys(DB.PACTS)) out.push({ id: "pact:" + id, apply: (b) => ({ ...b, pacts: [...new Set([...(b.pacts || []), id])] }) });
      const powers = new Set([...["SKILL_POWERS", "LEGEND_POWERS", "PET_POWERS", "POWER_DROPS"].flatMap((tb) => Object.keys(DB[tb] || {})), ...MODELLED_POWERS]);
      for (const id of powers) out.push({ id: "power:" + id, apply: (b) => ({ ...b, powers: [...new Set([...(b.powers || []), id])] }) });
      if (withDishes) for (const id of Object.keys(DB.RECIPES)) out.push({ id: "dish:" + id, apply: (b) => ({ ...b, dishes: [...new Set([...(b.dishes || []), id])] }) });
      return out;
    }
    // what each modifier does to one row of THIS build (hit and DPS ratios), the measure of the relations on the open build;
    // a pact or dish already taken changes nothing; a new one is added on top (its slot limits are the builder's warning)
    function whatIf(b, t, rowName) {
      const want = stripNumbers(rowName), find = (bb) => { try { const sh = sheet(bb); return [...damageTable(sh, t), ...defenceMeasures(sh, t)].find((r) => stripNumbers(r.name) === want); } catch { return null; } };
      const base = find(b);
      if (!base) return [];
      const out = [];
      for (const m of modifierSet(true)) {
        const r = find(m.apply(b)), hit = r ? num(r.hit) : 0, dps = r ? num(r.dps) : 0;
        const rh = num(base.hit) > 0 ? hit / base.hit : 1, rd = num(base.dps) > 0 ? dps / base.dps : 1;
        if (Math.abs(rh - 1) > 1e-6 || Math.abs(rd - 1) > 1e-6) out.push({ id: m.id, hit: rh, dps: rd });
      }
      return out.sort((x, y) => y.dps - x.dps || y.hit - x.hit);
    }
    function damageTable(sh, t) {
      t = { ...(t || {}), lex: false }; // Lex is spent per hit: its own row below
      const out = TABLE_SOURCES.flatMap((f) => [].concat(f(sh, t) || []));
      for (const f of [lexRow, thorRow]) { const r = f(sh, t, out); if (r) out.push(r); } // built from the rows above
      return crowdRows(sh, meterComa(sh, t, out));
    }
    // ---------- horde mode (manual crowd, like the run state): engine.crowd_n monsters per group, crowd_r group radius (default
    // packed bodies: r √(n / 0.9), r = 0.5 m, the median monster radius), crowd_at "inside" (default) or "edge" of the group.
    // Each row gets crowd = monster-hits per cast with the crowd ÷ with one monster, from the targeting code of its skill type.
    // A type with no rule keeps ×1 and rule null (a test fails then).
    function crowdGeo(c) { // the geometry helpers for one crowd
      const others = c.n - 1, G = c.r, dMe = c.edge ? G : 0;
      return {
        n: c.n,
        at: (R) => 1 + others * lensShare(R, G, 0), // an area centred on a monster of the group
        me: (R) => Math.max(1, c.n * lensShare(R, G, dMe)), // an area centred on you
        arc: (R, deg) => Math.max(1, c.n * lensShare(R, G, dMe) * (c.edge ? Math.min(1, deg / 180) : deg / 360)),
        line: (w, L) => others * Math.min(1, (w * Math.min(L, c.edge ? 2 * G : G)) / (Math.PI * G * G)), // other monsters along a line
        bounce: (k) => Math.min(Math.max(0, k), others),
        pick: (k) => Math.min(Math.max(1, k), c.n), // distinct targets
      };
    }
    const ROW_SKILL = [[/^Encyclopedia echo after (.+)$/, null], [/^Ghost Asura/, "asura_strike"], [/^Huuma Kraken/, "kraken_huuma"],
      [/^Chain Crush Combo EX/, "chain_crush_x"], [/^Chain Crush Combo/, "chain_crush"], [/^(Bio Cannibalize(?: EX)?)$/, null], [/^(.+?) pets /, null]];
    function crowdSkillOf(r) {
      if (r.id) return r.id;
      for (const [re, id] of ROW_SKILL) { const m = re.exec(r.name); if (m) return id || Object.keys(DB.SKILLS).find((k) => DB.SKILLS[k].name === m[1].trim()) || ""; }
      return skillByRowName(r.name);
    }
    function skillByRowName(name) { // "Album: X → [Quadrille smite on] Fire Bolt Lv5", "Burn from Fire Bolt"
      const m = /→ (?:.* on )?(.+?)(?: Lv\d+)?$/.exec(name) || /^(?:Burn|Bleed|Poison) from (.+)$/.exec(name);
      return m ? Object.keys(DB.SKILLS).find((id) => DB.SKILLS[id].name === m[1].trim()) || "" : "";
    }
    // monster-hits of one cast of skill id at level lv in crowd geometry q (n = 1: the lone target the single numbers use)
    const CROWD_RULES = {
      aoe_self: (q, v) => [q.me(v("range") * v.am), "skills.gd:1104 radius range × area_mult around you"],
      melee_arc: (q, v, sk) => [q.arc(v("range") * v.am + 0.8, sk.arc), "skills.gd:690 arc of " + sk.arc + "° and range × area_mult + 0.8"],
      aoe_target: (q, v, sk) => [aoeCount(q, v("count"), q.at(v("area") * v.am), sk.magic), "skills.gd:1581 count areas of area × area_mult on distinct monsters (magic: spread apart, :1625)"],
      ground: (q, v, sk) => [aoeCount(q, v("count"), q.at(v("area") * v.am), sk.magic), "skills.gd:1817 count zones of area × area_mult (magic: spread, :1625)"],
      acid_terror: (q, v) => [q.pick(v("count")) * q.at(v("area") * v.am), "skills.gd:1708 count monsters, each an area × area_mult"],
      soul_breaker: (q, v) => [q.pick(v("count")) * q.at(v("area") * v.am), "thief_arts.gd soul_breaker: count strongest, each an area × area_mult"],
      falcon_assault: (q, v) => [q.pick(v("count")) * q.at(v("area") * v.rt), "skills.gd:543 count dives of area × √area_mult"],
      cart_cannon: (q, v) => [q.pick(v("count")) * q.at(v("area") * v.rt), "skills.gd:406 count shells of area × √area_mult"],
      backstab: (q, v) => [q.pick(v("count")) * q.at(v("area") * v.rt), "skills.gd:258 blink_chain: count stabs, each area × √area_mult"],
      huuma_storm: (q, v, sk) => [v("count") * dropShare(q, v("area") * v.rt, num(sk.hit_area) * v.rt), "skills.gd:1453 count drops of hit_area × √area_mult inside area × √area_mult"],
      petal_rain: (q, v, sk) => [v("count") * dropShare(q, v("area") * v.am, num(sk.hit_area) * v.rt), "skills.gd:1490 count petals of hit_area × √area_mult inside area × area_mult"],
      kick: (q, v) => [q.at(v("area") * v.rt), "skills.gd:2333 the target + area × √area_mult around it"],
      flying_kick: (q, v) => [1 + q.line(v("area") * v.rt, v("range") * v.rt) + fkickRebounds(q, v), "skills.gd:2432 a dash of width area × √area_mult; Sky Leap Boots: + LG_FKICK_BOUNCES rebounds × LG_FKICK_GROW^k to others (main.gd:8182)"],
      leap: (q, v) => [q.me(v("area") * v.rt), "skills.gd:2496 landing area × √area_mult"],
      charge: (q, v, sk) => [1 + num(sk.path_share ?? 0.4) * q.line(v("width") * v.rt, v("range")), "main.gd:10974 the target + path_share of the damage along a path of width × √area_mult"],
      boomerang: (q, v) => [1 + q.line(v("width") * v.rt, v("range")), "skills.gd:347 a spear of width × √area_mult out and back"],
      line: (q, v, sk) => [v("count") * (1 + q.line(num(sk.width) * v.am, v("length") || v("range"))) + falkenSides(q, v, sk), "skills.gd:1307 count lines of width × area_mult; Falken Blitz: + 2 side lines × LG_FALKEN_SIDE (skills.gd:1323)"],
      projectile: (q, v, sk) => [v("count") * shotHits(q, v, sk), sk.hitscan ? "skills.gd:1238 hitscan: pierce = bounces to other monsters (main.gd:12895)" : "skills.gd:1247 shots: pierce = bounces (:_shot), splash " + num(sk.splash) + " m at 60%"],
      finger: (q, v, sk) => [v("count") * shotHits(q, v, sk), "skills.gd:1405 shots as a projectile skill"],
      radial: (q, v, sk) => [(1 + (v("count") - 1) * rayHit(q)) * shotHits(q, v, sk), "skills.gd:1340 count shots in a ring, the first at the target; the others hit when a monster is on their way"],
      jupitel: (q, v) => [q.pick(v("count")) * v("hits"), "skills.gd:428 count monsters, hits each"],
      ice_trail: (q, v) => [q.pick(v("count")), "skills.gd:2214 the count nearest"],
      passive: (q, v) => [q.pick(v("count")), "skills.gd:2241 the count nearest"],
      bolt: (q, v, sk) => [v("count") * (sk.area != null ? q.at(v("area") * v.am) : 1), "skills.gd:1922 count bolts on the target" + (sk.area != null ? ", each an area × area_mult" : "")],
      soul_strike: (q, v) => [v("count"), "skills.gd:1962 count bolts on the strongest"],
      drill: (q, v, sk) => [v("hits") + (sk.pierce_line ? q.line(1.2 * 2, num(sk.pierce_line)) : 0), "main.gd:11877 hits on one monster; the last pierces a line of " + num(sk.pierce_line) + " m"],
      axe_tornado: (q, v, sk) => [v("hits") * q.me(v("range") * v.am), "skills.gd:394 hits rounds of range × area_mult around you"],
      sightrasher: (q, v) => [q.me(v("range") * v.am), "skills.gd:354 range × area_mult around you"],
      issen: (q, v) => [q.me(v("range")), "skills.gd:2259 the monsters within range"],
      asura: (q, v) => [q.me(v("range") * v.rt), "skills.gd:295 range × √area_mult around you"],
      kaihou: (q, v) => [q.me(v("range") * v.am), "skills.gd:388 range × area_mult around you"],
      warmth: (q, v) => [q.me(v("range") * v.am), "skills.gd:207 an aura of range × area_mult"],
      gospel: (q, v) => [q.me(v("range") * v.am), "skills.gd:498 range × area_mult around you"],
      orbit: (q, v) => [q.me(v("range") * v.am), "skills.gd:526 orbs at range × area_mult around you"],
      meteor: (q, v) => [q.at(v("range") * v.am), "skills.gd:942 range × area_mult around the impact"],
      gravity: (q, v) => [q.at(v("area") * v.rt), "skills.gd:372 area × √area_mult on the densest spot"],
      kunai_boom: (q, v, sk) => [q.at(num(sk.splash) * v.rt), "skills.gd:382 each stuck kunai bursts splash × √area_mult"],
      shield_chain: (q, v) => [chainHits(q, v("count")), "paladin.gd:315 hops to the strongest others; ramp only on a monster hit again (:375)"],
      steal: () => [1, "skills.gd:2226 the nearest only"],
      full_strip: () => [1, "thief_arts.gd full_strip: one target"],
      summon: (q) => [1 + q.bounce(K.PLANT_CHAIN) * K.PLANT_CHAIN_SHARE, "summons.gd:181 each plant shot jumps PLANT_CHAIN times to others within PLANT_CHAIN_RANGE × PLANT_CHAIN_SHARE"],
      doram: () => [1, "doram.gd:187 each Doram pet hits its nearest monster"],
    };
    function shotHits(q, v, sk) {
      if (sk.pierce_line) return 1 + q.line(num(sk.line_width ?? 1.3), v("range") + 2);
      if (sk.boomerang) return 1 + Math.min(v("pierce"), q.line(num(sk.size) * 2 * v.rt, v("range")));
      return 1 + q.bounce(v("pierce")) + (num(sk.splash) > 0 ? 0.6 * (q.n - 1) * lensShare(num(sk.splash), q.R, 0) : 0); // main.gd:15060 splash × 0.6
    }
    function chainHits(q, hops) { const n = Math.max(1, Math.floor(hops)); if (q.n >= n) return n; const ramp = EN.paladin.V2_CHAIN_RAMP; return n + ramp * Math.max(0, n - q.n) * (n - q.n + 1) / 2; }
    function fkickRebounds(q, v) { // each rebound to a monster not yet kicked, ×LG_FKICK_GROW more each (main.gd:8182)
      if (v.fx.lg_fkick == null) return 0;
      let sum = 0;
      for (let k = 1; k <= Math.min(K.LG_FKICK_BOUNCES, q.n - 1); k++) sum += Math.pow(K.LG_FKICK_GROW, k);
      return sum;
    }
    function falkenSides(q, v, sk) { // two side lines at ±LG_FALKEN_ANGLE, ×LG_FALKEN_SIDE: they hit the others along them (none on a lone target)
      return v.fx.lg_falken == null ? 0 : 2 * K.LG_FALKEN_SIDE * q.line(num(sk.width) * v.am, v("length") || v("range"));
    }
    function crowdHits(sh, id, lv, c) {
      const sk = DB.SKILLS[id], rule = sk && CROWD_RULES[sk.type];
      if (!rule) return null;
      const v = (field) => num(skillValue(id, field, lv));
      v.am = sh.areaMult; v.rt = Math.sqrt(sh.areaMult); v.fx = sh.effects;
      const q = { ...crowdGeo(c), R: c.r, edge: c.edge };
      return rule(q, v, sk);
    }
    // rows that are not a skill cast: [name pattern, (q, am) → [hits, rule]], q.at = centred on a monster, q.me = on you
    const ROW_CROWD = [
      [/^Raging (Trifecta|Quadruple)/, (q, am) => [q.at(K.COMBO_AREA * Math.sqrt(am)), "main.gd:11237 COMBO_AREA × √area_mult"]],
      [/^Raging Thrust/, (q, am) => [1 + q.line(K.RAGING_LINE_WIDTH, K.RAGING_LINE * Math.sqrt(am)), "main.gd:8415 a line RAGING_LINE × √area_mult"]],
      [/^Aspersio burst/, (q, am) => [q.at(K.ASP_RADIUS * Math.sqrt(am)), "main.gd:7821 ASP_RADIUS × √area_mult"]],
      [/^(Molten metal|Dwarven Hammer: molten)/, (q, am) => [q.at(K.MOLTEN_RADIUS * Math.sqrt(am)), "forge.gd:292 MOLTEN_RADIUS × √area_mult"]],
      [/^Dragon Tail/, (q, am) => [q.at(K.DRAGON_TAIL_RADIUS * Math.sqrt(am)), "rebel.gd:116 DRAGON_TAIL_RADIUS × √area_mult"]],
      [/^Forge Blast/, (q, am) => [q.me(K.FORGE_BLAST_AREA * Math.sqrt(am)), "main.gd:11680 (FORGE_BLAST_AREA + 0.12 lv) × √area_mult"]],
      [/^Sea wave/, (q, am) => [q.me(K.SEA_WAVE_RADIUS * Math.sqrt(am)), "doram.gd:529 SEA_WAVE_RADIUS × √area_mult around the healed (you)"]],
      [/^Kaite wave/, (q, am) => [q.me(EN.soul_linker.KAITE_WAVE_RADIUS * am), "soul_linker.gd:392 KAITE_WAVE_RADIUS × area_mult"]],
      [/^Lex Aeterna/, () => [1, "skills.gd:441 one marked monster, its next skill hit"]],
      [/^Catnip powder|^Spear Catnip Meteor/, (q, am) => [q.at(num(DB.SKILLS.catnip_meteor.area) * am), "skills.gd:1608 the Catnip Meteor area × area_mult"]],
      [/^Destroyer grenade/, (q, am) => [q.at(K.DESTROYER_GRENADE_RADIUS * Math.sqrt(am)), "main.gd:8685 DESTROYER_GRENADE_RADIUS × √area_mult per grenade"]],
      [/^Judgement of Odin/, (q, am) => [q.at(K.GUNGNIR_RADIUS * Math.sqrt(am)), "main.gd:11120 GUNGNIR_RADIUS × √area_mult"]],
      [/^Coma \(/, () => [1, "uniques.gd:3843 a state on one boss"]],
      [/^Aegis of Reginleif/, (q, am) => [q.me(K.U_AEGIS_RADIUS * Math.sqrt(am)), "uniques.gd:589 U_AEGIS_RADIUS × √area_mult"]],
      [/^Ankh of Osiris/, (q, am) => [q.me(K.U_ANKH_RADIUS * Math.sqrt(am)), "uniques.gd:720 U_ANKH_RADIUS × √area_mult"]],
      [/^Bible of the Fallen Bishop/, (q, am) => [q.me(K.U_BISHOP_RADIUS * am), "skills.gd:628 U_BISHOP_RADIUS × area_mult"]],
      [/^Book of the Dead/, (q, am) => [q.me(K.U_REAPER_RADIUS * Math.sqrt(am)), "uniques.gd:999 U_REAPER_RADIUS × √area_mult"]],
      [/^Corrupted Spear Shard/, (q, am) => [q.at(K.U_SPEAR_RADIUS * Math.sqrt(am)), "uniques.gd:606 U_SPEAR_RADIUS × √area_mult (the pool: U_BLOOD_RADIUS)"]],
      [/^Crescent Scythe/, (q, am) => [q.me(K.U_SCYTHE_RADIUS * Math.sqrt(am)), "uniques.gd:99 U_SCYTHE_RADIUS × √area_mult"]],
      [/^Glacial Heart/, (q, am) => [q.at(K.U_SHATTER_RADIUS * Math.sqrt(am)), "uniques.gd:1284 U_SHATTER_RADIUS × √area_mult"]],
      [/^Golden Thief Bug Shell/, (q, am) => [q.me(K.U_GOLDBUG_RADIUS * Math.sqrt(am)), "uniques.gd:570 U_GOLDBUG_RADIUS × √area_mult"]],
      [/^Ifrit Mask/, (q, am) => [q.me(K.U_VOLCANO_RADIUS * Math.sqrt(am)), "uniques.gd:1093 U_VOLCANO_RADIUS × √area_mult"]],
      [/^Imperial Guard/, (q, am) => [q.me((K.U_BW_RADIUS + K.U_BW_RADIUS_STAGE * 3) * Math.sqrt(am)), "uniques.gd:1990 (U_BW_RADIUS + stage) × √area_mult (stage 3)"]],
      [/^Infiltrator/, (q, am) => [q.at(K.U_SB_RADIUS * Math.sqrt(am)), "uniques.gd:3641 U_SB_RADIUS × √area_mult"]],
      [/^Juperos Railgun/, (q) => [1 + q.line(K.U_OV_WIDTH, K.U_OV_RANGE), "uniques.gd:1834 a beam U_OV_WIDTH wide, U_OV_RANGE long"]],
      [/^Masamune/, (q, am) => [q.me(K.MASA_IAI_RADIUS * Math.sqrt(am)), "player.gd:5291 MASA_IAI_RADIUS × √area_mult"]],
      [/^Orcish Axe/, (q, am) => [q.me(K.U_QUAKE_RADIUS * Math.sqrt(am)), "uniques.gd:173 U_QUAKE_RADIUS × √area_mult"]],
      [/^Owl Baron/, (q) => [1 + q.bounce(K.U_OWL_CHAIN) * K.U_OWL_CHAIN_DMG, "uniques.gd:3823 the target + U_OWL_CHAIN others × U_OWL_CHAIN_DMG"]],
      [/(^Quadrille: Heal smite)|(→ Quadrille smite)/, (q, am) => [q.me(K.LG_HEAL_RADIUS * am), "skills.gd:2472 _holy_burst LG_HEAL_RADIUS × area_mult around you"]],
      [/^Santa's Hat/, (q, am) => [q.at(K.U_GIFT_RADIUS * Math.sqrt(am)), "uniques.gd:1063 U_GIFT_RADIUS × √area_mult"]],
      [/^Dancer's Whip/, (q, am) => [q.at(K.LG_WHIP_AREA * Math.sqrt(am)), "encore.gd:179 LG_WHIP_AREA × √area_mult"]],
      [/^Tiger Footskin/, (q, am) => [q.me(K.U_TIGER_ROAR_RADIUS * Math.sqrt(am)), "uniques.gd:652 U_TIGER_ROAR_RADIUS × √area_mult"]],
      [/^Wings of the Queen/, (q, am) => [q.me(K.U_QUEEN_RADIUS * Math.sqrt(am)), "uniques.gd:3896 U_QUEEN_RADIUS × √area_mult"]],
      [/^Reflect Shield/, () => [1, "player.gd:4610 back to the monster that hit you"]],
      [/^Auto Counter/, () => [1, "main.gd:8051 back to the monster that hit you"]],
      [/^Judgment \(Paladin\)/, (q, am) => [q.me(EN.paladin.JUDGE_RADIUS * Math.sqrt(am)), "paladin.gd:229 JUDGE_RADIUS × √area_mult"]],
      [/^Riposte/, (q, am) => [q.me(EN.lord_knight.RIPOSTE_AREA * Math.sqrt(am)), "lord_knight.gd:430 RIPOSTE_AREA × √area_mult"]],
      [/^Muramasa: crimson cut/, (q, am) => [1 + q.line(EN.lord_knight.MURA_LINE_WIDTH * 2, EN.lord_knight.MURA_LINE * Math.sqrt(am)), "lord_knight.gd:465 a line MURA_LINE × √area_mult, half-width MURA_LINE_WIDTH"]],
      [/^Aegis burst/, (q, am) => [q.me(K.AEGIS_RADIUS * Math.sqrt(am)), "main.gd:16166 AEGIS_RADIUS × √area_mult"]],
      [/^Two-Hand Mastery swing/, () => [1, "lord_knight.gd:547 the nearest monster only"]],
      [/^Beelzebub's Wing/, () => [1, "uniques.gd:1384 each fly stings one monster: the same stings, spread over the crowd"]],
      [/^Cart ram/, (q) => [q.at(KP.CART_RAM_RADIUS), "player.gd:3030 CART_RAM_RADIUS around the cart"]],
      [/^Ka-Kaite/, (q, am) => [q.at(EN.soul_linker.KA_KAITE_RADIUS * am), "soul_linker.gd:313 KA_KAITE_RADIUS × area_mult"]],
      [/^Kaizel burst/, (q) => [q.me(5), "player.gd:5144 5 m around you"]],
      [/^Yggdrasil revive burst/, (q) => [q.me(6), "player.gd:4918 6 m around you"]],
      [/^Elemental Combo/, (q, am) => [q.at(K.COMBO_AREA * Math.sqrt(am)), "main.gd:11237 the reaction hits COMBO_AREA × √area_mult around the target"]],
      [/^Excalibur: Excaliblast/, (q, am) => [1 + q.line(2 * Math.min(K.U_EX_HALF + K.U_EX_FLARE * q.R, K.U_EX_HALF_MAX) * (0.75 + 0.05 * DB.U_EX_STAGE_CASTS.length) * am, K.U_EX_AIM_RANGE),
        "uniques.gd:2700 a wave whose half-width is min(U_EX_HALF + U_EX_FLARE d, U_EX_HALF_MAX) × (0.75 + 0.05 stage) × area_mult"]],
      [/^Moonlight Dagger/, (q) => [1 + q.bounce(5), "uniques.gd:79 a hitscan with 5 bounces to other monsters"]],
      [/^Soul chain/, (q, am) => [q.at(num(skillValue("esma", "area", 5)) * 0.7 * am), "soul_linker.gd:470 an Esma area × 0.7 × area_mult on the bound monster"]],
      [/^Wrath of Thor/, (q) => [q.at(EN.stagger.THOR_STORM_RADIUS), "stagger.gd:176 the storm hits every monster within THOR_STORM_RADIUS of the broken boss"]],
      [/^Mirror Image shadows/, () => [1, "main.gd:7650 shadow throws pool on the monster you hit"]],
      [/^Clone Blade/, (q, am, r, x) => { const p = r.parts || {}, tot = Object.values(p).reduce((a, v) => a + v, 0);
        return [tot > 0 ? Object.entries(p).reduce((a, [sid, v]) => a + v * x.skillFactor(sid), 0) / tot : 1, "uniques.gd:841 the clones cast their skills (each skill's own crowd rule), weighted by damage"]; }],
      [/^Bone Helm: Skeleton Generals/, (q, am) => [q.at(K.U_BONE_BLAST_RADIUS * Math.sqrt(am)), "uniques.gd:527 a general's blast U_BONE_BLAST_RADIUS × √area_mult"]],
      [/^Martyr's Reckoning wave/, (q, am) => [Math.max(0, q.at(EN.paladin.WAVE_RADIUS * Math.sqrt(am)) - 1), "paladin.gd:263 WAVE_RADIUS × √area_mult around the target, the target itself excluded"]],
      [/^Crown of Maya/, (q, am, r) => { const p = r.parts || { bites: 1, burst: 0 }, bites = 1 + q.bounce(K.PLANT_CHAIN) * K.PLANT_CHAIN_SHARE, burst = q.at(K.U_MAYA_BURST_RADIUS);
        return [(p.bites * bites + p.burst * burst) / Math.max(1e-9, p.bites + p.burst), "uniques.gd:797 ants are plants (summons.gd:181 their shots jump PLANT_CHAIN × PLANT_CHAIN_SHARE) + a burst of U_MAYA_BURST_RADIUS, weighted by DPS"]; }],
      [/^Bone Helm: skeletons/, () => [1, "summons.gd:124 each skeleton shot hits its target"]],
      [/^Power of Level 99 (Kafra)/, (q) => [q.me(1.35), "kafra_walk.gd:286 every monster your body touches (radii + 0.35) while the star lasts"]],
      [/^Aegis wave/, (q, am) => [q.me(K.AEGIS_WAVE_RADIUS * Math.sqrt(am)), "main.gd:16186 AEGIS_WAVE_RADIUS × √area_mult"]],
    ];
    function rowCrowd(r, q, am, x) {
      const hit = ROW_CROWD.find(([re]) => re.test(r.name));
      return hit ? hit[1](q, am, r, x) : null;
    }
    function rowFactor(sh, r, c) { // [crowd factor, rule]: the row rule first (a card smite hits like the smite), then the skill rule
      const geo = (n) => ({ ...crowdGeo({ ...c, n }), R: c.r, edge: c.edge });
      if (r.group === "Basic" && r.name === "Basic attack") return [basicCrowd(sh, c), "the target + the cleave targets within the sweep (player.gd:3536 _cleave)"];
      if (/^(Poison|Bleed|Burn) from basic attack/.test(r.name)) return [1, "on_basic_hit applies it to the target only; cleave hits are pool_basic (player.gd:3466, 3566)"];
      const skillFactor = (sid) => { const a = crowdHits(sh, sid, 5, c), b = crowdHits(sh, sid, 5, { ...c, n: 1 }); return a && b ? a[0] / Math.max(1e-9, b[0]) : 1; };
      const r1 = rowCrowd(r, geo(1), sh.areaMult, { skillFactor: () => 1 }), rn = rowCrowd(r, geo(c.n), sh.areaMult, { skillFactor });
      if (r1 && rn) return [rn[0] / Math.max(1e-9, r1[0]), rn[1]];
      const id = crowdSkillOf(r), lv = id ? num((sh.b.skills || {})[id]) || 5 : 0;
      const one = id && crowdHits(sh, id, lv, { ...c, n: 1 }), many = id && crowdHits(sh, id, lv, c);
      return one && many ? [many[0] / Math.max(1e-9, one[0]), many[1]] : [1, null];
    }
    function crowdRows(sh, rows) {
      const c = crowdOf(sh);
      if (c.n <= 1) return rows;
      for (const r of rows) {
        [r.crowd, r.crowdRule] = rowFactor(sh, r, c);
        r.crowdDps = r.dps == null ? null : r.dps * r.crowd;
      }
      return rows;
    }
    // per swing: the target's hits + the cleave hits on the others within the sweep (player.gd:3536 _cleave: the nearest extra
    // monsters within (reach + AGI_CLEAVE_SWEEP + cleave_reach) × √area_mult + Solitude area × free slots + meta reach × REACH_SWEEP;
    // reach = basic range + weapon reach + 0.6 + meta reach × REACH_MELEE, player.gd:3376). cleavePer has its crit
    function basicCrowd(sh, c) {
      const ba = basicAttack(sh, {}), main = ba.perSwing * ba.crit, scope = num(metaMods(sh.b).reach);
      const reach = num(sh.cls.basic && sh.cls.basic.range) + num(sh.feel.reach) + 0.6 + scope * K.REACH_MELEE;
      const sweep = (reach + K.AGI_CLEAVE_SWEEP + num(sh.effects.cleave_reach)) * Math.sqrt(sh.areaMult) + num(DB.PACTS.solitude.per_free.area) * sh.lone + scope * K.REACH_SWEEP;
      const near = Math.max(0, c.n * lensShare(sweep, c.r, c.edge ? c.r : 0) - 1), extra = Math.min(ba.cleaveN, near);
      // Spear Quicken EX with a spear: each basic hit also strikes a V2_LINE × √area_mult line behind the target (player.gd:3468 → paladin.gd:166)
      const w = sh.b.gear.weapon, line = (sh.b.skills || {}).spear_quicken_x && w && weaponKind(w.id) === "spear"
        ? crowdGeo(c).line(EN.paladin.V2_LINE_WIDTH * 2, EN.paladin.V2_LINE * Math.sqrt(sh.areaMult)) : 0;
      return main > 0 ? (main * (1 + line) + extra * ba.cleavePer) / main : 1;
    }
    // Auto Counter (Pact of the Counter / the passive): a hit taken answers with a sure crit, main.gd:8051 auto_counter; chance
    // ×MVP_BLOCK_MULT vs an MVP, at most one per HIT_ICD s (player.gd:4629, 4276 hit_ready), source basic, the basic element
    function autoCounterRow(sh, t) {
      const ac = num(sh.effects.auto_counter);
      if (!(ac > 0)) return null;
      const taken = num((sh.b.engine || {}).hits_taken ?? 2), chance = Math.min(1, ac * (t.mvp ? K.MVP_BLOCK_MULT : 1));
      const rate = taken * chance / (1 + taken * chance * K.HIT_ICD); // random hits with the HIT_ICD dead time after each counter
      const base = sh.basicAtk * (K.COUNTER_DMG + num(sh.effects.counter_dmg)) * (1 + Math.max(0, ac - 1));
      const tm = targetMults(sh, t, sh.basicEl, { source: "basic", tag: "auto_counter" });
      const hit = base * tm.m * jobMult(sh, "auto_counter", "basic", t).m * sh.dmgMult * sh.basicMult * tm.el * tm.after * sh.critDmg * (sh.ultra ? K.ULTRA_CRIT_BONUS : 1) * comaBoss(sh, t);
      return { group: "Counter", name: "Auto Counter", tag: "auto_counter", element: sh.basicEl, hit, hits: 1, every: rate > 0 ? 1 / rate : null, dps: hit * rate,
        note: pctOf(chance) + " of " + taken + " hits taken/s, max one per " + K.HIT_ICD + " s; sure crit of basic_atk × " + (K.COUNTER_DMG + num(sh.effects.counter_dmg)) + (ac > 1 ? " × " + ac.toFixed(2) + " (chance over 100%)" : "") };
    }
    // one hit taken (not a mechanic): the share of each outcome, in the game's order (player.gd:4538-4601)
    function defenceOdds(sh, t) {
      const fx = sh.effects, w = sh.b.gear && sh.b.gear.weapon;
      const parry = num(fx.parry) > 0 && w && twoHands(w) ? Math.min(EN.lord_knight.PARRY_MAX, fx.parry) : 0; // lord_knight.gd:296 parry_chance
      let rest = 1 - parry;
      const lucky = rest * Math.min(K.PERFECT_DODGE_CAP, sh.pdodgeRaw); rest -= lucky;
      let fleeK = t.boss ? 1 - K.BOSS_FLEE_IGNORE : 1;
      if (t.mvp) fleeK = 1 - K.MVP_FLEE_IGNORE;
      const miss = rest * Math.min(K.FLEE_CAP, sh.dodgeRaw) * fleeK; rest -= miss;
      const block = rest * Math.min(K.BLOCK_MAX, sh.blockRaw) * (t.mvp ? K.MVP_BLOCK_MULT : 1); rest -= block; // block_chance (player.gd:2474)
      return { parry, lucky, miss, block, rest, taken: num((sh.b.engine || {}).hits_taken ?? 2) };
    }
    // a basic-source / skill-source hit of the build on the target with its own tag (main.gd:6826 kind_mult)
    function ownHit(sh, t, base, element, source, tag, sure) {
      const tm = targetMults(sh, t, element, { source, tag });
      const kind = source === "basic" ? sh.basicMult : sh.skillMultFor(tag);
      const critX = sh.critDmg * (sh.ultra ? K.ULTRA_CRIT_BONUS : 1), crit = sure ? critX : critAvg(sh, tm);
      return base * tm.m * jobMult(sh, tag, source, t).m * sh.dmgMult * kind * tm.el * tm.after * crit * comaBoss(sh, t);
    }
    // the size of a hit that gets through: capped at mob_hit_cap(kind) × (1 − hit_resist) × max HP (player.gd:4512, main.gd:9502,
    // game_data.gd:6101 mob_hit_share by danger); hit_over = how many caps the raw hit is (engine input, default 1: right at the cap)
    function hitTaken(sh, t) {
      const g = sh.b.engine || {}, d = Math.max(1, Math.round(num(g.danger_level) || num(t.danger) || K.DANGER_HELL_FROM));
      const hell = Math.max(0, d - K.DANGER_HELL_FROM + 1);
      let share = hell <= 0 ? K.MOB_HIT_FROM + (K.MOB_HIT_MID - K.MOB_HIT_FROM) * Math.min(1, Math.max(0, (d - 1) / (K.DANGER_HELL_FROM - 2)))
        : K.MOB_HIT_MID + (1 - K.MOB_HIT_MID) * Math.min(1, Math.max(0, hell / (K.DANGER_MAX - K.DANGER_HELL_FROM + 1)));
      if (t.boss || t.elite || t.mvp) share *= K.MOB_HIT_TOUGH;
      const cap = Math.min(1, share) + Math.max(0, hell - 10) * K.HELL_HIT_STEP;
      const top = cap * (1 - Math.min(K.HIT_RESIST_MAX, K.HIT_RESIST_VIT * sh.stats.vit)) * sh.maxHp;
      return { danger: d, top, over: Math.max(1, num(g.hit_over) || 1) };
    }
    // a plain monster hit in the game's order (player.gd): capped at the hit cap (:4518), undead_guard vs an undead / shadow attacker
    // (:4522), grade_hit cut (:4526), spear concentration (:4533), then avoided by parry / Perfect Dodge / Flee / block (defenceOdds),
    // then Tiger endure and Turtle Shell (uniques.gd:560-564), Steel Body (:4646), Edge (:4649), Adjust moving (:4657), Def and VIT
    // cut (:4660). Not in the number (rate- or state-limited): Aegis (one hit per cooldown), barriers and Kaite absorbs, ninja shadows.
    function defence(sh, t) {
      const fx = sh.effects, g = sh.b.engine || {}, h = hitTaken(sh, t), d = defenceOdds(sh, t), steps = [];
      let amount = h.top;
      const mul = (label, f) => { if (f !== 1) { amount *= f; steps.push([label, f]); } };
      if (["undead", "shadow"].includes(t.element)) mul("undead_guard (undead / shadow attacker)", 1 - Math.min(0.6, num(fx.undead_guard)));
      mul("grade hit cut", 1 - Math.min(0.5, num(sh.mods.grade_hit)));
      if (num(fx.spear_conc) > 0) mul("Spear concentration ×" + Math.min(K.SPEAR_STACK_MAX, num(g.spear)), 1 + K.SPEAR_CONC_TAKEN * Math.min(K.SPEAR_STACK_MAX, num(g.spear)));
      if (fx.u_tiger != null && (sh.b.powers || []).includes("tiger_rush")) mul("Tiger Footskin endure (full fury)", 1 - K.U_TIGER_ENDURE);
      if (num(fx.u_turtle) > 0) mul("Turtle Shell", 1 - num(fx.u_turtle));
      if ((sh.b.powers || []).includes("steel_body")) mul("Steel Body guard", 1 - Math.min(K.STEEL_GUARD_MAX, steelGuard(sh)));
      if (num(g.edge) > 0 && num(fx.parry) > 0) mul("Edge ×" + Math.min(EN.lord_knight.EDGE_MAX, num(g.edge)), 1 - EN.lord_knight.EDGE_GUARD * Math.min(EN.lord_knight.EDGE_MAX, num(g.edge)));
      if (g.moving && num(fx.adjust) > 0) mul("Adjust (moving)", 1 - Math.min(K.ADJUST_MAX, num(fx.adjust)));
      const armorCut = Math.max(0, sh.armor) / (Math.max(0, sh.armor) + K.DEF_K), vitCut = Math.min(K.VIT_DMG_CUT_MAX, K.VIT_DMG_CUT * sh.stats.vit);
      mul("Def " + Math.round(sh.armor) + " and VIT cut", (1 - armorCut) * (1 - vitCut));
      amount = Math.max(1, amount);
      const perHit = amount * d.rest;
      return { top: h.top, amount, through: d.rest, avoid: d, perHit, hitsToGoDown: perHit > 0 ? sh.maxHp / perHit : Infinity, regen: sh.regen, steps };
    }
    function steelGuard(sh) { // skills.gd:463 steel_guard = guard × buff_mult_for("guard")
      const sid = ownedBase(sh.b, "steel_body");
      return sid ? num(skillValue(sid, "guard", sh.b.skills[sid])) * sh.buffMultFor("guard", sid) : 0;
    }
    // defence as rows the relations can measure like damage rows (group Defence; a lower damage taken is better)
    function defenceMeasures(sh, t) {
      const dd = defence(sh, t);
      return [
        { group: "Defence", name: "Damage taken per monster hit (expected)", hit: dd.perHit, hits: 1, every: null, dps: dd.perHit },
        { group: "Defence", name: "Monster hits to go down", hit: dd.hitsToGoDown, hits: 1, every: null, dps: dd.hitsToGoDown },
        { group: "Defence", name: "Regen per second", hit: dd.regen, hits: 1, every: null, dps: dd.regen },
      ];
    }
    const reflectOver = (over) => { const x = Math.max(0, over - 1); return 1 + x / (1 + x / K.REFLECT_OVER_SOFT); }; // game_data.gd:6087
    function reflectRow(sh, t, d) { // player.gd:4610: a hit that gets through sends back amount × reflect_over × reflect (×2 provoked, Paladin)
      const refl = num(sh.effects.reflect);
      if (!(refl > 0)) return null;
      const h = hitTaken(sh, t), prov = sh.job.id === "paladin" && (sh.b.engine || {}).provoked ? 2 : 1;
      const back = h.top * reflectOver(h.over) * refl * prov, rate = d.taken * d.rest;
      const hit = ownHit(sh, t, back, "neutral", "skill", "reflect_shield");
      return { group: "Counter", name: "Reflect Shield", tag: "reflect_shield", element: "neutral", hit, hits: 1, every: rate > 0 ? 1 / rate : null, dps: hit * rate,
        note: "hits that get through (" + pct(d.rest) + " of " + d.taken + "/s) at the danger " + h.danger + " cap " + fmtN(h.top) + " HP × " + h.over + " (engine inputs danger_level, hit_over)" };
    }
    function blockReflectRow(sh, t, d) { // paladin.gd:145 block_reflect (player.gd:4583): a blocked hit sends back V2_BLOCK_REFLECT of the reflect (×2 provoked, Paladin)
      const refl = num(sh.effects.reflect), rate = d.taken * d.block;
      if (!(refl > 0) || !(rate > 0)) return null;
      const h = hitTaken(sh, t), prov = sh.job.id === "paladin" && (sh.b.engine || {}).provoked ? 2 : 1;
      const hit = ownHit(sh, t, h.top * reflectOver(h.over) * refl * EN.paladin.V2_BLOCK_REFLECT * prov, "neutral", "skill", "reflect_shield");
      return { group: "Counter", name: "Reflect Shield (blocked hits)", tag: "reflect_shield", element: "neutral", hit, hits: 1, every: 1 / rate, dps: hit * rate,
        note: "blocked hits (" + pct(d.block) + " of " + d.taken + "/s) send back " + EN.paladin.V2_BLOCK_REFLECT * 100 + "% of the reflect" };
    }
    function riposteRows(sh, t, d, fx, row) {
      if (!(d.parry > 0)) return; // lord_knight.gd:413 every RIPOSTE_EVERY parries, basic_atk × (1 + riposte) × (1 + RIPOSTE_EDGE × edge)
      const LK = EN.lord_knight, edge = Math.min(edgeCap(fx), num((sh.b.engine || {}).edge)), mura = fx.lg_muramasa != null;
      const every = mura ? LK.MURA_RIPOSTE_EVERY : LK.RIPOSTE_EVERY, base = sh.basicAtk * (1 + num(fx.riposte)) * (1 + LK.RIPOSTE_EDGE * edge);
      row("Riposte (Parrying)", "parrying", sh.basicEl, ownHit(sh, t, base, sh.basicEl, "basic", "parrying"), d.taken * d.parry / every, pct(d.parry) + " parried, a riposte every " + every);
      if (mura) row("Muramasa: crimson cut", "lg_muramasa", sh.basicEl, ownHit(sh, t, base * LK.MURA_LINE_MULT, sh.basicEl, "basic", "lg_muramasa"), d.taken * d.parry / every,
        "with each riposte, a line toward the monster that hit you, × " + LK.MURA_LINE_MULT + " the riposte (lord_knight.gd:459)");
    }
    function defenceRows(sh, t) {
      const d = defenceOdds(sh, t), fx = sh.effects, out = [], row = (name, tag, element, hit, rate, note) => out.push({ group: "Counter", name, tag, element, hit, hits: 1, every: rate > 0 ? 1 / rate : null, dps: hit * rate, note });
      if ((sh.b.dishes || []).includes("fried_grasshopper")) { // player.gd:5206: on a dodge (lucky / miss) or a block, basic_atk × counter
        const r = d.taken * (d.lucky + d.miss + d.block);
        row("Fried Grasshopper counter", "grasshopper", sh.basicEl, ownHit(sh, t, sh.basicAtk * num(DB.RECIPES.fried_grasshopper.counter), sh.basicEl, "basic", "grasshopper"), r,
          pct(d.lucky + d.miss + d.block) + " of " + d.taken + " hits taken/s dodged or blocked");
      }
      let aegisRate = 0;
      if (num(fx.aegis) > 0) { // player.gd:4591: the first hit that gets through once every fx.aegis s, holy burst basic_atk × AEGIS_DMG
        const through = d.taken * d.rest;
        aegisRate = through > 0 ? 1 / (fx.aegis + 1 / through) : 0;
        row("Aegis burst", "aegis", "holy", ownHit(sh, t, sh.basicAtk * K.AEGIS_DMG, "holy", "skill", "aegis"), aegisRate, "the first hit that gets through every " + fx.aegis + " s");
      }
      if (num(fx.aegis_wave) > 0) { // player.gd:5250 aegis_charge: a charge per parry / dodge / block / Aegis (one per AEGIS_WAVE_GAP s), a wave every AEGIS_WAVE_CHARGES
        const charges = perSec(d.taken * (d.parry + d.lucky + d.miss + d.block) + aegisRate, K.AEGIS_WAVE_GAP);
        row("Aegis wave", "aegis", "holy", ownHit(sh, t, sh.basicAtk * K.AEGIS_WAVE_DMG * fx.aegis_wave, "holy", "skill", "aegis"), charges / K.AEGIS_WAVE_CHARGES,
          "every " + K.AEGIS_WAVE_CHARGES + " charges (" + charges.toFixed(2) + "/s, one per " + K.AEGIS_WAVE_GAP + " s)");
      }
      riposteRows(sh, t, d, fx, row);
      const rf = reflectRow(sh, t, d), bf = blockReflectRow(sh, t, d);
      if (rf) out.push(rf);
      if (bf) out.push(bf);
      if (sh.job.id === "paladin") { // paladin.gd:203 charge on a block or a reflect (player.gd:4580, 4563), one per CHARGE_GAP; Judgment every CHARGES
        const P = EN.paladin, ev = d.taken * (d.block + (num(fx.reflect) > 0 ? d.rest : 0)), judge = perSec(ev, P.CHARGE_GAP) / P.CHARGES;
        if (judge > 0) row("Judgment (Paladin)", "grand_cross", "holy", ownHit(sh, t, sh.basicAtk * P.JUDGE_MULT, "holy", "skill", "grand_cross"), judge,
          "every " + P.CHARGES + " charges (a block or a reflect, max one per " + P.CHARGE_GAP + " s); in Grand Cross's bar in game");
      }
      return out;
    }
    // run events: Morroc toys (hell_late.gd:1258-1320), Kafra walk Star (kafra_walk.gd:290), Yggdrasil revive (player.gd:4925), Kaizel (player.gd:5141)
    function runRows(sh, t) {
      const out = [], toys = sh.b.toys || {}, row = (name, tag, element, hit, every, note) => out.push({ group: "Run event", name, tag, element, hit, hits: 1, every, dps: every ? hit / every : null, note });
      const rain = Math.min(3, Math.floor(num(toys.abyss_rain)));
      if (rain > 0) row("Abyss rain (Morroc toy ×" + rain + ")", "toy_abyss_rain", "shadow", ownHit(sh, t, K.U_BASE * K.TOY_RAIN_DMG, "shadow", "skill", "toy_abyss_rain"), K.TOY_RAIN_EVERY,
        "every " + K.TOY_RAIN_EVERY + " s a skull on each of the " + 3 * rain + " nearest monsters (one on a lone target)");
      const rift = Math.min(3, Math.floor(num(toys.rift)));
      if (rift > 0) row("Death rift (Morroc toy ×" + rift + ")", "toy_rift", "shadow", ownHit(sh, t, K.U_BASE * K.TOY_RIFT_DMG * rift, "shadow", "skill", "toy_rift"), null,
        K.TOY_RIFT_CHANCE * 100 + "% of kills, hits the monsters around the dead one (not a lone target; kill-paced)");
      const kw = DB.KAFRA_WALK || {};
      if ((sh.b.powers || []).includes("kafra_star")) {
        const common = !t.boss && !t.elite && !t.mvp;
        row("Power of Level 99 (Kafra)", "kafra_star", sh.basicEl, common ? 0 : ownHit(sh, t, sh.basicAtk * num(kw.star_hit), sh.basicEl, "skill", "kafra_star"), common ? null : num(kw.star_gap),
          common ? "a common monster you touch dies at once" : "each touch hits a boss / elite for basic_atk × " + kw.star_hit + ", once per " + kw.star_gap + " s per monster");
      }
      if (num(sh.mods.lives) + num(sh.mods.revive) > 0) row("Yggdrasil revive burst", "yggdrasil", "neutral", ownHit(sh, t, 60, "neutral", "skill", "yggdrasil"), null, "60 per revive (player.gd:4925)");
      if (num(sh.effects.kaizel) > 0) row("Kaizel burst", "kaizel", "neutral", ownHit(sh, t, 40, "neutral", "skill", "kaizel"), null, "40 each time Kaizel saves you (once per " + sh.effects.kaizel + " s)");
      return out;
    }
    // Soul Linker talisman (soul_linker.gd:266 after_cast): Estin, then Esma, then Eswoo, each within TALISMAN_WINDOW s of the Estin -> Ka-Kaite.
    // Each skill fires on its own cooldown (player.gd:2197 auto-cast); a deterministic run over COMBO_SIM_TIME s counts the Ka-Kaites
    function talismanRate(periods) {
      const SL = EN.soul_linker, ev = [];
      for (const [i, p] of periods.entries()) for (let tt = 0; tt < COMBO_SIM_TIME; tt += p) ev.push([tt, i]);
      ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const st = { step: 0, at: -99, n: 0 };
      const cast = [ // estin, esma, eswoo (soul_linker.gd:273-285)
        (tt, fresh) => { if (st.step !== 2 || !fresh) { st.step = 1; st.at = tt; } },
        (tt, fresh) => { st.step = st.step >= 1 && fresh ? 2 : 0; },
        (tt, fresh) => { if (st.step === 2 && fresh) st.n++; st.step = 0; },
      ];
      for (const [tt, i] of ev) cast[i](tt, tt - st.at <= SL.TALISMAN_WINDOW);
      return st.n / COMBO_SIM_TIME;
    }
    function jobBarRows(sh, t) {
      const out = [], row = (name, tag, element, hit, every, note) => out.push({ group: "Job", name, tag, element, hit, hits: 1, every, dps: every ? hit / every : null, note });
      const c = { sh, t, row, sk: sh.b.skills || {}, g: sh.b.engine || {} };
      c.own = (id) => { if (c.sk[id + "_x"]) return id + "_x"; return c.sk[id] ? id : ""; };
      soulLinkerBars(c); lordKnightBars(c); aspersioBar(c);
      return out;
    }
    function soulLinkerBars(c) {
      const { sh, t, row, sk, own } = c;
      const tali = ["estin", "esma", "eswoo"].map(own);
      if (sh.job.id === "soul_linker" && tali.every(Boolean)) { // Ka-Kaite: the three skills' damage × KA_KAITE_MULT, a spirit tag
        const rate = talismanRate(tali.map((id) => skillValue(id, "cooldown", sk[id]) * sh.cdFor(id)));
        const hit = ownHit(sh, t, tali.reduce((a, id) => a + skillValue(id, "damage", sk[id]), 0) * EN.soul_linker.KA_KAITE_MULT, sh.basicEl, "skill", "ka_kaite");
        row("Ka-Kaite (talisman)", "ka_kaite", sh.basicEl, hit, rate > 0 ? 1 / rate : null, "Estin → Esma → Eswoo within " + EN.soul_linker.TALISMAN_WINDOW + " s of the Estin, on their cooldowns: " + rate.toFixed(3) + "/s");
      }
      const kaite = own("kaite");
      if (kaite) row("Kaite wave", "kaite_wave", sh.basicEl, ownHit(sh, t, skillValue(kaite, "wave", sk[kaite]), sh.basicEl, "skill", "kaite_wave"), null,
        "after " + EN.soul_linker.KAITE_CHARGES + " projectiles / mechanics absorbed by the barrier (soul_linker.gd:356; no projectile rate input)");
      if (sh.effects.lg_soul_chain != null) row("Soul chain (Book of Chained Souls)", "soul_chain", sh.basicEl, ownHit(sh, t, skillValue(own("esma") || "esma", "damage", sk[own("esma")] || 1), sh.basicEl, "skill", "soul_chain"), null,
        "a kill of an Eswoo-bound monster jumps to the next (kill-paced, other targets; soul_linker.gd:440)");
    }
    function lordKnightBars(c) {
      const { sh, t, row, g } = c, LK = EN.lord_knight || {};
      if (sh.job.id === "lord_knight" && Math.min(LK.IMP_MAX, num(g.impulse)) >= LK.IMP_MAX) { // lord_knight.gd:62 at full Impulse: a slash every SLASH_EVERY, every X_EVERY-th an X
        const per = (LK.X_EVERY - 1 + 2 * LK.X_MULT) / LK.X_EVERY; // two lanes ×X_MULT cross on a target in front
        row("Impulse slashes (Lord Knight)", "aura_blade", sh.basicEl, ownHit(sh, t, sh.basicAtk * LK.SLASH_DMG * per, sh.basicEl, "skill", "aura_blade"), LK.SLASH_EVERY,
          "a slash of basic_atk × " + LK.SLASH_DMG + " every " + LK.SLASH_EVERY + " s while moving at " + LK.IMP_MAX + " Impulse; every " + LK.X_EVERY + "th is an X (2 lanes × " + LK.X_MULT + "), shown per slash");
      }
    }
    function aspersioBar(c) {
      const { sh, t, row, sk, own } = c, asp = own("aspersio");
      if (asp) row("Aspersio burst", "aspersio", "holy", ownHit(sh, t, sh.basicAtk * skillValue("aspersio", "asp_burst", sk[asp]), "holy", "basic", "aspersio"), null,
        "when your basic attack kills: a holy burst on the monsters around, bouncing " + Math.floor(skillValue("aspersio", "asp_bounces", sk[asp])) + " times (kill-paced, other targets; main.gd:7813)");
    }
    function foodRows(sh, t) {
      const out = [];
      if ((sh.b.dishes || []).includes("nine_tail_dish")) { // player.gd:5218 _tick_foxfire: every fox_every s, fox_count nearest (one on a lone target), basic_atk × fox_mult, fire
        const r = DB.RECIPES.nine_tail_dish;
        const hit = ownHit(sh, t, sh.basicAtk * num(r.fox_mult), "fire", "basic", "nine_tail");
        out.push({ group: "Food", name: "Nine Tail foxfire", tag: "nine_tail", element: "fire", hit, hits: 1, every: r.fox_every, dps: hit / r.fox_every,
          note: "every " + r.fox_every + " s on up to " + r.fox_count + " monsters" });
        // player.gd:4755 + main.gd:16147: reflect × the damage you really take (after Def and VIT), as fire within the radius; base ÷ (dmg_mult × skill_mult)
        const d = defenceOdds(sh, t), h = hitTaken(sh, t);
        const taken = h.top * (1 - Math.max(0, sh.armor) / (Math.max(0, sh.armor) + K.DEF_K)) * (1 - Math.min(K.VIT_DMG_CUT_MAX, K.VIT_DMG_CUT * sh.stats.vit));
        const tm = targetMults(sh, t, "fire", { tag: "nine_tail" }), rate = d.taken * d.rest;
        const back = taken * num(r.reflect) * tm.m * tm.el * tm.after * critAvg(sh, tm) * comaBoss(sh, t);
        out.push({ group: "Food", name: "Nine Tail reflect", tag: "nine_tail", element: "fire", hit: back, hits: 1, every: rate > 0 ? 1 / rate : null, dps: back * rate,
          note: r.reflect * 100 + "% of " + fmtN(taken) + " taken per hit (danger " + h.danger + " cap after Def / VIT), within " + r.radius + " m" });
      }
      return out;
    }
    // DoTs from the basic attack: a swing's hits on one monster pool into one damage_enemy with hit_weight n (main.gd:7610 pool_basic), so
    // dots.gd:27 on_hit rolls on the whole swing: burn n times on base/n, bleed n cuts weighted n^DOT_SWING_POW / n (player.gd:3871
    // swing_dot_weight), an ammo DoT once at v × n^DOT_SWING_POW (burn at v); poison_hit one dose per swing (player.gd:3836)
    function basicDotRows(sh, t, ba) {
      const n = Math.ceil(ba.hits) + ba.extra + ba.dbl, k = ba.perSwing / Math.max(ba.per, 1e-9), w = Math.pow(n, K.DOT_SWING_POW);
      const b = dotBase(sh, null, null, 0, t), swing = { ...b, base: b.base * k }, burnK = burnKFor(sh), out = [];
      const burn = burnDot(sh, null, null, t, { ...b, base: b.base * k / n });
      if (burn) out.push(...dotRowsOf("basic attack", [{ ...burn, note: burn.note + " Rolled on each of the " + n + " pooled hits of a swing." }], ba.swingsPerSec * n, burnK));
      const bleed = bleedDot(sh, null, t, swing);
      if (bleed) out.push(...dotRowsOf("basic attack", [{ ...bleed, total: bleed.total * w / n }], ba.swingsPerSec, burnK));
      const pois = poisonDot(sh, t, ba.swingsPerSec);
      if (pois) out.push(...dotRowsOf("basic attack", [pois], ba.swingsPerSec, burnK));
      out.push(...ammoSwingRows(sh, t, ba, swing, n));
      return out;
    }
    function ammoSwingRows(sh, t, ba, swing, n) { // an arrow / bullet DoT: one roll per swing on the whole swing (dots.gd:31)
      const dot = sh.ammoDef.dot && ba.ranged ? sh.ammoDef.dot : "", a = num(DB.AMMO_DOT[dot]), w = Math.pow(n, K.DOT_SWING_POW);
      if (!dot) return [];
      const ammo = { ...sh, ammoDef: {}, effects: { ...sh.effects, burn_hit: dot === "burn" ? a : 0, bleed_hit: dot === "bleed" ? a : 0 } };
      let d = dot === "burn" ? burnDot(ammo, null, null, t, swing) : bleedDot(ammo, null, t, swing);
      if (dot === "poison") d = { kind: "Poison", chance: a, total: swing.base * K.AMMO_POISON, over: K.POISON_HIT_TIME };
      if (!d) return [];
      const burn = dot === "burn", name = sh.ammoDef.name || dot;
      return dotRowsOf(name, [{ ...d, kind: d.kind + " (ammo)", chance: burn ? a : Math.min(1, a * w), note: name + ": " + a * 100 + "% per swing" + (burn ? "" : " × " + n + "^" + K.DOT_SWING_POW) }], ba.swingsPerSec, burnKFor(sh));
    }
    function basicRows(sh, t) { // basic attack, its status-combo share, DoTs and Two-Hand Mastery
      const out = [], ba = basicAttack(sh, t);
      if (ba.comboShare > 0) out.push({ group: "Item effect", name: "Status combo from basic attack", hit: ba.per * ba.crit * ba.comboShare, hits: ba.perSwing / Math.max(ba.per, 1e-9), every: 1 / ba.swingsPerSec, dps: ba.dps * ba.comboShare, note: "own bar in game (status_combo)" });
      out.push({ group: "Basic", name: "Basic attack", element: ba.element, hit: ba.per * ba.crit * (1 - ba.comboShare), hits: ba.perSwing / Math.max(ba.per, 1e-9), every: 1 / ba.swingsPerSec, dps: ba.dps * (1 - ba.comboShare),
        note: ba.cleaveN ? ba.cleaveN + " cleave targets × " + fmtN(ba.cleavePer) + " (other targets)" : "" });
      out.push(...basicDotRows(sh, t, ba));
      const th = twoHandRow(sh, ba);
      if (th) out.push(th);
      return out;
    }

    const homunAllowed = (b) => !!((b.skills || {}).call_homunculus || (b.skills || {}).call_homunculus_x) || (b.class === "merchant" && ["", "alchemist", "creator"].includes(jobOf(b).id || "") && Object.values(b.gear || {}).some((it) => it && it.id === "embryo"));
    // An autocast (a card or gear proc) runs the same Skills.cast as your own cast (player.gd:4085 _proc_cast -> Skills.cast with
    // tag "proc:<skill>"), so effects in the cast code apply to it; effects that test the damage tag only do when they drop "proc:".
    const PROC_FX = {
      lg_backstab: [true, "in the Back Stab cast (skills.gd:245)"],
      lg_bash: [true, "_is_bash drops \"proc:\" (legends.gd:21)"],
      lg_chain: [true, "in the Shield Chain cast (paladin.gd:294)"],
      lg_cross_mark: [false, "tests base_skill(tag) in Grand Cross / Shield Chain / Shield Boomerang; an autocast's tag is \"proc:…\" (paladin.gd:134)"],
      lg_ds: [true, "in the cast (skills.gd:1210); an autocast folds its arrows into one shot of damage × arrows and loses the bounce growth (skills.gd:1224)"],
      lg_falken: [true, "in the Sharp Shooting cast (skills.gd:1323)"],
      lg_firewall: [true, "in the Fire Wall cast (skills.gd:1834)"],
      lg_fkick: [true, "in the Flying Kick cast (skills.gd:2434)"],
      lg_grenades: [true, "in the cast of grenade skills (skills.gd:1127)"],
      lg_gungnir: [true, "in the Spear Boomerang / Spiral Pierce cast (skills.gd:316, 418)"],
      lg_heal: [true, "in the Heal cast (skills.gd:612); a card Heal smites with its banked power (skills.gd:637)"],
      lg_mammon: [true, "damage: the cast's zeny multiplier tests the skill name (skills.gd:883); the zeny gain does not (legends.gd:118 tag starts with \"mammonite\")"],
      lg_mirror: [true, "in the cast of thrown skills (skills.gd:1267)"],
      lg_muramasa: [null, "a parry effect (lord_knight.gd:402), not a cast"],
      lg_masamune: [null, "a dodge effect (player.gd:5268 _on_dodge), not a cast"],
      lg_molten: [null, "a forge-break effect (main.gd:11703, forge.gd:268), not a cast"],
      lg_picky_chain: [true, "every Picky that bursts hatches (doram.gd:153 _hatch), a Picky Peck autocast's too"],
      lg_lyre: [true, "during Bis autocasts on your attacks roll × LG_LYRE_PROCS (player.gd:3848, 4283): more of them"],
      lg_whip: [null, "Bis and dance steps (encore.gd:164, player.gd:5749), not a cast"],
      lg_chain_double: [null, "basic attack double hits (player.gd:3526 double_hits), not a cast"],
      lg_berserk: [false, "fury raises only the Monk combo tags (legends.gd:32 LG_FURY_TAGS); an autocast's tag is \"proc:…\""],
      u_scythe: [null, "counts basic hits (uniques.gd:62 on_basic_hit), not a cast"],
      u_moon: [null, "rolls on basic hits (uniques.gd:76 on_basic_hit), not a cast"],
      u_quake: [null, "counts basic hits (uniques.gd:68 on_basic_hit), not a cast"],
      u_goldbug: [null, "on hits taken (uniques.gd:565 hurt), not a cast"],
      u_tiger: [true, "the fury multiplier is on every hit but DoT ticks (main.gd:6674 tiger_mult); its roar comes from hits taken (uniques.gd:630)"],
      u_turtle: [null, "cuts damage taken (uniques.gd:560 hurt), not a cast"],
      u_aegis: [null, "on hits taken (uniques.gd:556 hurt), not a cast"],
      u_ankh: [null, "on death (uniques.gd:746), not a cast"],
      u_maya: [null, "on a timer (uniques.gd:782 tick), not a cast"],
      u_kraken: [null, "casts on a timer (uniques.gd:802 tick), not on a cast"],
      u_clones: [null, "casts on a timer (uniques.gd:823 tick), not on a cast"],
      u_flies: [null, "on a timer and on kills (uniques.gd:1384 _tick_flies), not a cast"],
      u_bulwark: [null, "the R cannon (uniques.gd:1812), not a cast"],
      u_overload: [false, "the cannon charges from basic hits only (uniques.gd:3783 after_damage source == basic)"],
      u_bone: [null, "on kills and hits taken (uniques.gd:458 on_kill, player.gd:4664), not a cast"],
      u_reaper: [true, "souls come from kills (uniques.gd:463); the soul multiplier is on every hit but DoT ticks (main.gd:6672 damage_mult)"],
      u_orc: [true, "the crowd multiplier is on every hit but DoT ticks (main.gd:6672 damage_mult)"],
      u_gloom: [true, "the night (from kills, uniques.gd:460) raises every hit on the target (main.gd:6745)"],
      u_shatter: [true, "any hit but its own can freeze / shatter (uniques.gd:3777 after_damage → _ice :1263)"],
      lg_quake: [true, "skill_of_tag drops \"proc:\" (main.gd:7021, game_data.gd:13846)"],
      lg_rudra: [true, "in the Arrow Shower cast (skills.gd:2170)"],
      lg_spear_meteor: [true, "in the cast of element skills (skills.gd:1605)"],
      lg_catnip_powder: [true, "in the Catnip Meteor cast (skills.gd:1607)"],
      lg_carrot_stun: [true, "in the Lunatic Carrot Beat cast (doram.gd:435)"],
      lg_strip_arrow: [true, "the strip (main.gd:12981) and the Stalker loot bonus (job_engines.gd:71) both drop \"proc:\"; strips at Full Strip Lv" + K.MAX_SKILL_LEVEL + " if not learned (thief_arts.gd:568)"],
      lg_track: [false, "the mark needs tag \"tracking...\" (legends.gd:73), an autocast's is \"proc:tracking\"; the marked-target bonus then counts on every hit"],
      lg_asura_echo: [true, "in the Asura Strike cast (main.gd:17565)"],
      lg_asura_haste: [null, "cooldown only; an autocast has none (player.gd:2370)"],
      lg_kaiser: [true, "only on the Investigate autocast (player.gd:3866)"],
      lg_soul_chain: [false, "Soul Linker spirit tags only (soul_linker.gd:416)"],
      u_sonic: [false, "needs tag sonic_blow / sonic_blow_x (uniques.gd:3780)"],
      u_coma: [false, "coma_hit rejects \"proc:\" tags (uniques.gd:3759)"],
      u_excalibur: [false, "energy banks only own skill hits (uniques.gd:3787 rejects \"proc:\"); stages count own casts (after_cast: player.gd:1345, 2206)"],
      u_volcano: [false, "after_cast runs only after your own casts (uniques.gd:1014; called from player.gd:1345, 2206, not _proc_cast)"],
      u_gift: [false, "after_cast runs only after your own casts (uniques.gd:1014; called from player.gd:1345, 2206, not _proc_cast)"],
      u_cosmos: [true, "in the Union cast (skills.gd:220)"],
      u_bishop: [true, "in the Heal cast on yourself (skills.gd:627)"],
      u_queen: [true, "any wind hit (uniques.gd:3840)"],
      u_blood: [true, "any critical hit (uniques.gd:3799)"],
      u_owl: [false, "basic-attack crits only (uniques.gd:3805)"],
    };
    // damage-meter tags (data/meter_tags.json, main.gd _meter_add) that have their own row in damageTable, besides skill ids and u_ / lg_ effects
    const METER_ROWS = { basic: "Basic attack", poison: "DoT rows", burn: "DoT rows", bleed: "DoT rows", wiz_combo: "Elemental Combo", status_combo: "Status combo rows",
      lex_aeterna: "Lex Aeterna", auto_counter: "Auto Counter", two_hand_mastery: "Two-Hand Mastery swing", combo_finish: "Monk combo rows", gungnir: "Judgement of Odin",
      u_coma: "Coma rows", lg_masamune: "Masamune iai", lg_dance_step: "Dancer's Whip steps", grasshopper: "Fried Grasshopper counter", aegis: "Aegis burst / wave",
      parrying: "Riposte (Parrying)", nine_tail: "Nine Tail foxfire", toy_abyss_rain: "Abyss rain", toy_rift: "Death rift (kill-paced, other targets)",
      kafra_star: "Power of Level 99", yggdrasil: "Yggdrasil revive burst (per revive)", kaizel: "Kaizel burst (per save)", ka_kaite: "Ka-Kaite (talisman)",
      kaite_wave: "Kaite wave (per 5 absorbed)", dragon_tail: "Dragon Tail", forge_blast: "Forge Blast (breaks over fight_time)", molten_metal: "Molten metal (per break)",
      mirror_image_x: "Mirror Image shadows", thor_bolt: "Wrath of Thor (Poise breaks over fight_time)", spirit_of_sea: "Sea wave", martyrs_reckoning: "Martyr's Reckoning wave (other targets)", pushcart: "Cart ram (while moving)", reflect_shield: "Reflect Shield (hits at the danger cap)", soul_chain: "Soul chain (kill-paced)", aura_blade: "Impulse slashes (Lord Knight)", aspersio: "Aspersio burst (kill-paced)" };
    // meter tags with no row on purpose: not a monster, or no source in this version
    const METER_NONE = { homun_combo: "no item has lg_homun_combo in this version (homun_combo.gd:61)", prop: "map props you walk into, not a monster (main.gd:16070)", u_rail: "no item has u_rail in this version (Juperos Railgun uses u_overload)" };
    // EFFECT_SOURCE: the skill or event the code ties an effect to, for effects whose item names no skill (lg_skill), from the reads above
    const EFFECT_SOURCE = {
      lg_kaiser: "investigate", u_bishop: "heal", u_cosmos: "union", u_sonic: "sonic_blow", u_kraken: "kraken_huuma",
      lg_lyre: "@bis", lg_whip: "@bis", lg_masamune: "@dodge", u_owl: "@basic", u_scythe: "@basic", u_moon: "@basic", u_quake: "@basic",
      u_goldbug: "@hit_taken", u_tiger: "@hit_taken", u_turtle: "@hit_taken", u_aegis: "@hit_taken", u_ankh: "@death",
      u_bone: "@kill", u_reaper: "@kill", u_gloom: "@kill", u_flies: "@time", u_maya: "@time", u_clones: "@time", u_orc: "@time",
      u_bulwark: "@cannon", u_overload: "@cannon", u_excalibur: "@own_cast", u_volcano: "@own_cast", u_gift: "@own_cast",
      u_blood: "@crit", u_queen: "@wind_hit", u_shatter: "@any_hit", u_coma: "@magic_hit",
    };
    const MODELLED_FX = { lg_bash: "Bash × kills", lg_muramasa: "riposte every 2 parries + crimson cut, Edge cap 15", lg_strip_arrow: "Double Strafe × loot", lg_mammon: "Mammonite × zeny", lg_track: "marked target", lg_quake: "echo hit", lg_gungnir: "Judgement of Odin strike", lg_chain: "Shield Chain hops", lg_berserk: "fury stacks, combo chance", u_maya: "ant summons", u_bone: "Skeleton General (boss), skeletons", u_flies: "own attack", u_volcano: "own attack, fury cooldowns", u_shatter: "own attack", u_blood: "own attack", u_queen: "own attack", u_aegis: "own attack", u_goldbug: "own attack (reflect not in DPS)", u_gift: "own attack", u_ankh: "per revive", u_bulwark: "own attack", u_turtle: "Magnum Break proc (when hit); −25% damage taken is defence", lg_picky_chain: "Picky hatchlings", lg_spear_meteor: "spear meteors", lg_carrot_stun: "carrot rains", lg_catnip_powder: "catnip powder", u_clones: "own attack", lg_soul_chain: "spirits on bound targets", lg_fkick: "rebounds (other targets)", u_cosmos: "Union uptime", lg_mirror: "shadow throws", u_kraken: "own attack", u_quake: "own attack", u_moon: "own attack", u_sonic: "own attack", lg_molten: "per forge break (no rate)", lg_backstab: "lone-target stabs", lg_chain_double: "double chain", lg_heal: "Heal smite", lg_asura_echo: "ghost Asura", lg_asura_haste: "Asura cooldown", lg_kaiser: "area only (no single-target change)", lg_grenades: "grenade hits", lg_firewall: "fire ring", u_overload: "own attack", lg_rudra: "three rains, holy", lg_ds: "self bounces", lg_lyre: "Bis cooldown cut, procs", u_owl: "own attack", lg_falken: "side shots (other targets)", u_scythe: "own attack", lg_masamune: "own attack", u_excalibur: "own attack", lg_whip: "Bis, dance steps", lg_cross_mark: "Grand Cross mark",
      u_tiger: "fury stacks, roar", u_orc: "nearby monsters", u_reaper: "souls, Thanatos burst", u_coma: "Coma chance, boss Coma uptime", u_gloom: "night debuff", u_bishop: "holy burst on heals" };
    // a real monster as the target (enemy.gd:302 is_boss from def.boss, or an MVP dummy; :510 own_element = MONSTER_ELEMENTS, game_data.gd:13767)
    function monsterTarget(id, t) {
      const d = DB.MONSTERS[id];
      if (!d) return { ...t, monster: "" };
      const boss = d.boss != null || !!(d.dummy && d.mvp);
      return { ...t, monster: id, element: (DB.MONSTER_ELEMENTS || {})[id] || "neutral", boss, mvp: !!d.mvp, elite: !!d.elite && !boss, status: boss && t.status === "sleep" ? "" : t.status };
    }
    return { stripNumbers, modifierSet, whatIf, defence, defenceMeasures, ROW_CROWD, crowdHits, crowdOf, lensShare, CROWD_RULES, EFFECT_SOURCE, snPool, edgeCap, skillStats, twoHanded, monkRun: monkComboRun, binomMinMean, dropHits, poiseBreaks, poiseFill, forgeBreaks, talismanRate, METER_NONE, METER_ROWS, PROC_FX, elementalCombo, comboKind, comboRun, MODELLED_POWERS, MODELLED_FX, performer, damageTable, monsterTarget, weaponAllowed, canWear, soulActive, uniqueAttacks, homunAllowed, cardMerges, powerDef, debuffValues, summons, dragonTail, summonPace, jobMult, basicAttack, procs, dots, reactions, procLevelMult, skillValue, skillDmgAmp, softHaste, elementMult, overlevelSteps, overMult, itemMods, itemEffects, sockets,
      activeSets, setPart, jobOf, sheet, skillHit, marginal, isMvpCard, weaponKind, wingFx, traitFx, potValue, STATS };
  }

  if (typeof module !== "undefined") module.exports = { make };
  else root.Engine = make(root.DB);
})(typeof window !== "undefined" ? window : globalThis);
