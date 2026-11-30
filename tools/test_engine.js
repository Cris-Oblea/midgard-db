// node tools/test_engine.js  — checks the builder engine against hand-computed values from the game code.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const DB = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/db.json"), "utf8"));
const E = require("../builder/engine.js").make(DB);
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${msg}: ${a} != ${b}`);

// every K.* the engine reads must exist
const src = fs.readFileSync(path.join(__dirname, "../builder/engine.js"), "utf8");
for (const k of new Set([...src.matchAll(/(?<![A-Za-z_])K\.([A-Z_]+)/g)].map((m) => m[1]))) assert.ok(k in DB.K, "missing constant " + k);
// and every job-engine constant it reads by name (EN.<module>.<NAME>): a value the pipeline dropped must not read as undefined
for (const [, mod, k] of src.matchAll(/\bEN\.(\w+)\.([A-Z][A-Z_0-9]+)/g)) assert.ok(DB.ENGINES[mod] && k in DB.ENGINES[mod], "missing engine constant " + mod + "." + k);

// skill_value: cold_bolt damage 21.2 + 5.3/lv, cap 5; Lv400 -> over 395 -> steps 137.5 -> x(1 + 0.1*2*137.5)
close(E.skillValue("cold_bolt", "damage", 1), 21.2, "cold bolt lv1");
close(E.skillValue("cold_bolt", "damage", 5), 21.2 + 5.3 * 4, "cold bolt lv5");
close(E.skillValue("cold_bolt", "damage", 400), (21.2 + 5.3 * 4) * (1 + 0.1 * 2 * 137.5), "cold bolt lv400");
// count is in OVERLEVEL_NEVER: frozen at the cap
close(E.skillValue("cold_bolt", "count", 400), 2 + 4, "cold bolt count");
// skill_dmg_amp: 1 + min(sd,1) + (sd-1)*0.5
close(E.skillDmgAmp(0.5), 1.5, "amp .5");
close(E.skillDmgAmp(3), 3, "amp 3");
close(E.skillDmgAmp(-0.95), 0.1, "amp floor");
// item: arc_wand 2 slots (x1.6), +7 -> skill_dmg = .2*1.6*(1+.15*7) + .04*7
const it = { id: "arc_wand", slots: 2, refine: 7, cards: [] };
close(E.itemMods(it).skill_dmg, 0.2 * 1.6 * (1 + 0.15 * 7) + 0.04 * 7, "arc wand skill_dmg");

// full sheet: mage (start INT 2), not reborn, INT run 30 -> eff int = 2 + (10 + 20*0.5) = 22 ; skill mult = 1 + .15*22
const b = { class: "mage", level: 30, reborn: false, stats: { int: { bought: 0, run: 30 } }, skills: { cold_bolt: 5 }, gear: {} };
const sh = E.sheet(b);
close(sh.stats.int, 22, "overstat");
close(sh.skillMultFor("cold_bolt"), 1 + 0.15 * 22, "skill mult");
// reborn adds REBIRTH_STAT_BONUS (2) to the base part of every stat
close(E.sheet({ ...b, reborn: true }).stats.luk, 2, "rebirth bonus");
// Karma altar Hel: dmg goes to risk_dmg (multiplies), normal altar Valkyrie: dmg is additive
const hel = E.sheet({ ...b, altars: { hel: 2 } }), val = E.sheet({ ...b, altars: { valkyrie: 1 } });
close(hel.dmgMult, 1 + 0.1 * 2, "hel risk");
close(val.dmgMult, 1.2, "valkyrie additive");
const hit = E.skillHit(sh, "cold_bolt", 5, { element: "fire" });
close(hit.el, 1.5, "water vs fire");
close(hit.normal, 42.4 * 1 * (1 + 0.15 * 22) * 1.5, "cold bolt hit vs fire");
console.log("engine ok");

// basic attack: swordsman, STR run 20 -> eff 10 + 10*0.5 = 15 (+start) ; atk = (basic.atk + (1 + STR*6) * 0.72)
const sw = { class: "swordsman", level: 50, reborn: false, stats: { str: { bought: 0, run: 20 }, agi: { bought: 0, run: 5 } }, skills: {}, gear: {} };
const ssh = E.sheet(sw);
const cls = DB.CLASSES.swordsman;
close(ssh.basicAtk, (cls.basic.atk + (1 + ssh.stats.str * DB.K.RO_STAT_PER_PICK) * DB.K.BASIC_STR_ATK), "basic atk");
const ba = E.basicAttack(ssh, {});
close(ba.cleaveN, 5, "1 cleave target per AGI point brought");
// procs: a card whose skill you own is skipped (player.gd:3852)
const cardWithProc = Object.keys(DB.CARDS).find((c) => DB.CARDS[c].proc && DB.SKILLS[DB.CARDS[c].proc.skill] && DB.SKILLS[DB.CARDS[c].proc.skill].damage != null);
const ps = DB.CARDS[cardWithProc].proc.skill;
const owned = E.procs(E.sheet({ ...sw, album: [cardWithProc], skills: { [ps]: 5 } }), {});
assert.ok(owned[0].skipped, "owned card proc skipped");
const notOwned = E.procs(E.sheet({ ...sw, album: [cardWithProc] }), {});
assert.ok(!notOwned[0].skipped && notOwned[0].dps > 0, "card proc casts");
close(E.procLevelMult(150), 1 + 0.025 * 99 + 0.0075 * 50, "proc level mult");
console.log("engine ok (basic/procs)");
// job engines: Lord Knight 5 impulse stacks ×1.3; Paladin skills +1.5%/Def
const lk = E.sheet({ class: "swordsman", job: "main", reborn: true, level: 100, stats: {}, skills: { bash: 5 }, gear: {}, engine: { impulse: 5 } });
if (lk.job.id === "lord_knight") close(E.jobMult(lk, "bash", "skill", {}).m, 1.3, "LK impulse");
console.log("engine ok (jobs)");
// slot pacts: Devotion with 1 attack skill on a 5-slot class → 4 free slots → skill_dmg +0.8
const dv = E.sheet({ class: "mage", level: 10, reborn: false, stats: {}, skills: { fire_bolt: 1 }, gear: {}, pacts: ["devotion"] });
close(dv.freeSlots, 4, "devotion free slots"); close(dv.mods.skill_dmg, 0.8, "devotion skill_dmg");
const ob = E.sheet({ class: "mage", level: 10, reborn: false, stats: {}, skills: { fire_bolt: 1 }, gear: {}, pacts: ["obsession"] });
close(ob.effects.double_cast, 0.4, "obsession");
// vengeance at max stacks multiplies skill hits ×1.8
const vb = { class: "mage", level: 10, reborn: false, stats: {}, skills: { fire_bolt: 1 }, gear: {} };
close(E.skillHit(E.sheet({ ...vb, pacts: ["vengeance"] }), "fire_bolt", 1, {}).normal / E.skillHit(E.sheet(vb), "fire_bolt", 1, {}).normal, 1.8, "vengeance");
console.log("engine ok (pacts)");
// target states: frozen = water (fire bolt 0.5 vs water... but shatter floor), Broken boss ×1.3, Wings of Hel ×1.5 except count
const fb = E.sheet(vb), fbHit = (t) => E.skillHit(fb, "fire_bolt", 1, t).normal;
close(fbHit({ element: "fire", status: "freeze" }) / fbHit({ element: "water" }), Math.max(E.elementMult("fire", "water"), DB.K.STATUS_SHATTER) / E.elementMult("fire", "water"), "frozen counts as water");
close(fbHit({ element: "earth", status: "stun", boss: true }) / fbHit({ element: "earth", boss: true }), (1 + DB.ENGINES.stagger.BROKEN_DMG) * (DB.PUNISH_SKILLS.fire_bolt ? 1 + DB.K.PUNISH_DMG : 1), "broken boss (+ punish)");
const sw0 = { id: "sword_wings", refine: 0, cards: [] };
close(E.itemMods({ ...sw0, hel: true }).dmg, E.itemMods(sw0).dmg * DB.K.HEL_WINGS_MULT, "hel wings dmg");
close(E.itemMods({ ...sw0, hel: true }).count, E.itemMods(sw0).count, "hel wings keep count");
console.log("engine ok (target states)");
// bosses: freeze = boss mark (no element change), wind hits it as water; sleeping normal target = sure crit; Signum from the build
const wb = E.sheet({ ...vb, skills: { wind_blade: 1, fire_bolt: 1 } });
const wHit = (t) => E.skillHit(wb, "fire_bolt", 1, t).normal;
close(wHit({ element: "fire", boss: true, status: "freeze" }), wHit({ element: "fire", boss: true }), "boss freeze mark: fire unchanged");
close(E.skillHit(fb, "fire_bolt", 1, { element: "earth", status: "sleep" }).expected / E.skillHit(fb, "fire_bolt", 1, { element: "earth", status: "sleep" }).crit, 1, "asleep = sure crit");
const sc = E.sheet({ ...vb, skills: { fire_bolt: 1, signum_crucis: 1 } });
const scHit = (t) => E.skillHit(sc, "fire_bolt", 1, t).normal;
close(scHit({ element: "undead", signum: true }) / scHit({ element: "undead" }), 1 + DB.SKILLS.signum_crucis.frail * sc.buffMultFor("frail", "signum_crucis") * DB.K.SIGNUM_UNDEAD, "signum vs undead");
console.log("engine ok (debuffs)");
// audit 2026-11-28: melee skills take the weapon element, archers the ammo element/bonus, card procs only merge for damage skills
const swF = E.sheet({ class: "swordsman", level: 10, reborn: false, stats: {}, skills: { bash: 1 }, gear: { weapon: { id: "fire_brand", slots: 0, cards: [] } } });
assert.strictEqual(E.skillHit(swF, "bash", 1, {}).element, "fire", "Bash takes the weapon element (melee_element)");
const arF = E.sheet({ class: "archer", level: 10, reborn: false, stats: {}, skills: { double_strafe: 1 }, gear: {}, ammo: "fire_arrow" });
assert.strictEqual(E.skillHit(arF, "double_strafe", 1, {}).element, "fire", "arrow skills take the ammo element");
assert.strictEqual(arF.basicEl, "fire", "ranged basic attack takes the ammo element");
assert.ok(!E.cardMerges("heal") && E.cardMerges("fire_bolt"), "card_merges: heal casts, fire bolt merges");
// powers: Union +30% dmg (own skill power, no buff_power) → dmg_mult +0.3
const un = E.sheet({ ...vb, powers: ["union"] }), un0 = E.sheet(vb);
close(un.dmgMult - un0.dmgMult, DB.SKILL_POWERS.union.mods.dmg * (1 + DB.K.DEX_SUPPORT * un.stats.dex * DB.K.BUFF_DEX_DMG_SHARE), "union power dmg (x DEX)");
// Bard: every skill hit ×BARD_POWER
const bd = E.sheet({ class: "archer", job: "alt", level: 50, reborn: false, stats: {}, skills: { double_strafe: 1 }, gear: {} });
if (bd.job.id === "bard") close(E.jobMult(bd, "double_strafe", "skill", {}).m, DB.ENGINES.job_engines.BARD_POWER, "bard power");
console.log("engine ok (audit)");
// an emptied socket ("") must not break the sheet (stale UI bug)
const anyCard = Object.keys(DB.CARDS)[0];
E.sheet({ ...vb, gear: { armor: { id: Object.keys(DB.ITEMS).find((k) => DB.ITEMS[k].slot === "armor"), slots: 3, cards: ["", anyCard, ""] } } });
assert.ok(!E.homunAllowed({ class: "mage", skills: {} }), "homunculus needs Call Homunculus");
console.log("engine ok (sockets)");
// forge: skill_dmg +FORGE_SKILL per total refine; Mild Wind: kicks take the best element vs the target
const smWeapon = Object.keys(DB.ITEMS).find((k) => DB.ITEMS[k].slot === "weapon" && DB.ITEMS[k].class === "merchant" && DB.ITEMS[k].refine);
const sm0 = E.sheet({ class: "merchant", job: "main", level: 50, reborn: false, stats: {}, skills: {}, gear: { weapon: { id: smWeapon, refine: 4, slots: 0, cards: [] } }, engine: {} });
assert.ok(DB.ENGINES.FORGE_JOBS.includes(sm0.job.id), "blacksmith forges"); {
  const sm5 = E.sheet({ class: "merchant", job: "main", level: 50, reborn: false, stats: {}, skills: {}, gear: { weapon: { id: smWeapon, refine: 4, slots: 0, cards: [] } }, engine: { forge: 5 } });
  close(sm5.mods.skill_dmg - sm0.mods.skill_dmg, DB.K.FORGE_SKILL * 5, "forge skill_dmg");
}
const tk = E.sheet({ class: "taekwon", level: 10, reborn: false, stats: {}, skills: { mild_wind: 1 }, gear: {} });
assert.strictEqual(E.basicAttack(tk, { element: "water" }).element, "wind", "Mild Wind picks wind vs water");
console.log("engine ok (forge/mild)");
// Rogue with Intimidate: own skills × proc_level_mult (thief_arts.gd:656); MVP pet skill shows as a damage source
const rgB = { class: "thief", job: "alt", reborn: false, level: 200, stats: {}, gear: {} };
const own = DB.ENGINES.thief_arts.ROGUE_OWN.find((id) => DB.SKILLS[id] && DB.SKILLS[id].damage != null);
const rgA = E.sheet({ ...rgB, skills: { [own]: 5, intimidate: 1 } });
const rgN = E.sheet({ ...rgB, skills: { [own]: 5 }, extra: { skill_dmg: rgA.mods.skill_dmg } }); // same skill_dmg, no Intimidate
assert.ok(DB.ROGUE_JOBS.includes(rgA.job.id), "thief alt is a rogue job");
close(rgA.skillMultFor(own) / rgN.skillMultFor(own), E.procLevelMult(200), "rogue own growth");
assert.ok(E.summons(E.sheet({ ...vb, pet: "baphomet" }), {}).some((x) => x.name.startsWith("Pet Baphomet")), "MVP pet skill listed");
console.log("engine ok (rogue/pet)");

// lg_gungnir (main.gd:11116): Judgement of Odin = skill damage × 1.5, plain skill_mult (1 + 0.15 × max(STR, INT)), spear lance ×1.5,
// one strike per spear (Spear Boomerang) and one per Spiral Pierce cast; Lv1 Spear Boomerang damage 68
const gb = { class: "swordsman", level: 10, reborn: false, stats: { str: { bought: 0, run: 10 } }, skills: { spear_boomerang: 1, spiral_pierce: 1 }, gear: { weapon: { id: "gungnir", slots: 0, refine: 0, cards: [] } } };
const gs = E.sheet(gb), gh = E.skillHit(gs, "spear_boomerang", 1, {});
const crit = 1 + gs.crit * (gs.critDmg - 1);
close(gh.odin.hit, 68 * 1.5 * gs.dmgMult * (1 + 0.15 * Math.max(gs.stats.str, gs.stats.int)) * 1.5 * crit, "gungnir strike");
close(gh.odin.per, 1, "one strike per spear (Lv1 throws 1)");
close(gh.count, 2, "spear boomerang hits out and back");
close(gh.dps, (gh.expected * 2 + gh.odin.hit * 1) * gh.casts / gh.cd, "gungnir in dps");
close(E.skillHit(gs, "spiral_pierce", 1, {}).odin.per, 1, "one strike per drill");
assert.equal(E.skillHit(E.sheet({ ...gb, gear: {} }), "spear_boomerang", 1, {}).odin, null, "no strike without Gungnir");
console.log("engine ok (gungnir)");

// lg_chain (paladin.gd:294): Shield Chain Lv1 count 4 + lg_chain 3 = 7 hops; alone every hop is the same target and since
// 0.2.15 (paladin.gd:375) hop k hits ×(1 + 0.15 k): n hops = n + 0.15 × n(n − 1)/2 hit-equivalents; shield_mult (player.gd:2484) with a +10
// legendary shield (rank 4): 1 + 0.1 × 10 + 0.15 × 3 = 2.45
const palB = { class: "swordsman", job: "alt", reborn: true, level: 100, stats: {}, skills: { shield_chain: 1, shield_chain_x: 1 }, gear: { shield: { id: "royal_guard_shield", refine: 10, slots: 0, cards: [] } } };
const palS = E.sheet(palB), palC = E.skillHit(palS, "shield_chain", 1, {});
assert.equal(palS.job.id, "paladin", "alt swordsman is paladin");
const ramp = (n) => n + 0.15 * n * (n - 1) / 2;
close(palC.count, ramp(4 + 3), "shield chain hops with lg_chain (7 + 3.15)");
close(palC.steps.find(([l]) => l.startsWith("shield +")).at(1), 2.45, "shield_mult");
// Shield Chain EX (skills.gd:161): 300 + 0.018 × max HP + 7.5 × Def; hops 6 + 3 + stored (default CHAIN_STORE 5, input 2)
const palX = E.skillHit(palS, "shield_chain_x", 1, {});
close(palX.steps[0][1] * palX.steps[1][1], 300 + 0.018 * palS.maxHp + 7.5 * palS.armor, "tank_hp / tank_def");
close(palX.count, ramp(6 + 3 + 5), "EX hops at max store");
close(E.skillHit(E.sheet({ ...palB, engine: { chain_store: 2 } }), "shield_chain_x", 1, {}).count, ramp(6 + 3 + 2), "EX hops stored 2");
console.log("engine ok (shield chain)");

// unique attacks (uniques.gd, player.gd:5283), neutral non-boss target
const uq = (id, extra) => E.sheet({ class: "swordsman", level: 50, reborn: false, stats: {}, skills: { bash: 1 }, gear: { weapon: { id, slots: 0, refine: 0, cards: [] } }, ...extra });
const ucrit = (s) => 1 + s.crit * (s.critDmg - 1);
// Crescent Scythe: 20 bursts at 0..19 souls (+1 per non-boss), then Blood Moon 3 waves × 2 at 20 souls; base U_BASE 20 × 7
// avg = (140 × (20 + 0.04 × 190) + 3 × 140 × 1.8 × 2) / 21 = 256; kind = proc_mult × proc_level_mult (AUTOCAST tag)
const scS = uq("crescent_scythe"), scA = E.uniqueAttacks(scS, {})[0];
close(scA.hit, 256 * scS.dmgMult * scS.procMult * E.procLevelMult(50) * ucrit(scS), "crescent scythe cycle average");
close(scA.every, 7 / E.basicAttack(scS, {}).procChecksPerSec, "scythe every 7 basic hits");
// Masamune iai: basic_atk × 2.5 × (1 + 0.25 × calm 2), basic_mult; cuts/s = 2 hits/s × d / (1 − d), max 1 / 0.3
const maS = uq("excalibur", { engine: { masa_calm: 2 } }), maA = E.uniqueAttacks(maS, {})[0], d = Math.min(DB.K.FLEE_CAP, maS.dodgeRaw);
close(maA.hit, maS.basicAtk * 2.5 * 1.5 * maS.dmgMult * maS.basicMult * ucrit(maS), "masamune iai");
close(maA.dps, maA.hit * Math.min(1 / 0.3, 2 * d / (1 - d)), "masamune cuts per second");
// Excalibur: 4+5+6+8+10+12+14+16 = 75 casts to stage 8 (×10); energy = 75 × Bash's expected hit (one cast per Bash cooldown)
const exS = uq("sacred_excalibur"), exA = E.uniqueAttacks(exS, {})[0], bash = E.skillHit(exS, "bash", 1, {});
// + the burn (uniques.gd:2875): on a plain target again = 1 so bare_k = 1; ex_scale = dmg_mult × skill_mult (> 1 here) cancels the
// tick's own dmg_mult × skill_mult: burn = blast × U_EX_BURN × BURN_IGNITE × (1 + burn_power) × burn crit (fire on neutral ×1)
const exBlast = 75 * bash.expected * 10, exKind = exS.dmgMult * exS.skillMultFor("u_excalibur");
assert.ok(exKind > 1, "ex_scale > 1 in this build");
const exCrit = 1 + DB.K.BURN_CRIT * Math.max(0, exS.critDmg - 1) * Math.min(1, exS.crit);
close(exA.hit, exBlast + exBlast * DB.K.U_EX_BURN * DB.K.BURN_IGNITE * (1 + (exS.effects.burn_power || 0)) * exCrit, "excaliblast at stage 8 + its burn");
close(exA.every, 75 * bash.cd / bash.casts, "excalibur charge time");
console.log("engine ok (unique attacks)");

// archer legends: Rudra 3 rains + neutral → holy (skills.gd:2170); Ballista 1 + 5 bounces on a lone target, ×1.18 each
// (skills.gd:1210, main.gd:13048): Σ 1.18^k, k = 0..6 = (1.18^7 − 1) / 0.18
const ar = (w, sk, extra) => E.sheet({ class: "archer", level: 50, reborn: false, stats: {}, skills: sk, gear: { weapon: { id: w, slots: 0, refine: 0, cards: [] } }, ...extra });
const ruA = E.skillHit(ar("rudra_bow", { arrow_shower: 1 }), "arrow_shower", 1, {}), ruN = E.skillHit(ar("bow", { arrow_shower: 1 }), "arrow_shower", 1, {});
assert.equal(ruA.element, "holy", "rudra holy");
close(ruA.count, ruN.count * 3, "rudra three rains");
const baA = E.skillHit(ar("ballista", { double_strafe: 1 }), "double_strafe", 1, {}), baN = E.skillHit(ar("bow", { double_strafe: 1 }), "double_strafe", 1, {});
close(baA.count, baN.count * (Math.pow(1.18, 7) - 1) / 0.18, "ballista self bounces");
// Lyre of Bragi (encore.gd:160): Bis every 4 beats × 0.5 s = 2 s, −1 s each → cooldown × max(1 − 0.35, 2 / 3) = 2/3
const lyS = ar("bragi_lyre", { double_strafe: 1, dissonance: 1 }), lyN = ar("bow", { double_strafe: 1, dissonance: 1 });
close(E.skillHit(lyS, "double_strafe", 1, {}).cd / lyS.cdFor("double_strafe"), E.skillHit(lyN, "double_strafe", 1, {}).cd / lyN.cdFor("double_strafe") * 2 / 3, "lyre cooldown cut");
// Owl Baron (uniques.gd:3805): Jupitel Lv5 7 hits × (1 + 2 × 0.75) on a lone target; crits/s c → casts/s c / (1 + 0.2c)
const owS = ar("storm_bow", { double_strafe: 1 }), owA = E.uniqueAttacks(owS, {}).find((x) => x.key === "u_owl");
const owC = E.basicAttack(owS, {}).procChecksPerSec * owS.crit;
close(owA.every, (1 + owC * 0.2) / owC, "owl cast rate");
close(owA.hit, (27.6 + 6.9 * 4) * (1 + 0.1 * owC * 0.2) * owS.dmgMult * owS.procKind("jupitel_thunder") * (1 + owS.crit * (owS.critDmg - 1)) * 7 * 2.5, "owl jupitel");
console.log("engine ok (archer legends)");

// Destroyer (main.gd:8681): a fire grenade ×1.2 per hit monster; vs neutral, fire and neutral bullets are both ×1
const gsS = E.sheet({ class: "gunslinger", level: 50, reborn: false, stats: {}, skills: { desperado: 1 }, gear: { weapon: { id: "destroyer", slots: 0, refine: 0, cards: [] } } });
const gsH = E.skillHit(gsS, "desperado", 1, {});
close(gsH.dps, (gsH.expected * gsH.count + gsH.expected * 1.2) * gsH.casts / gsH.cd, "destroyer grenade");
// Juperos Railgun (uniques.gd:1719/1791): 10+15+20+25+30+40+50+60 = 250 swings, energy = basic damage × 1, ×10 at stage 8
const rgS2 = E.sheet({ class: "gunslinger", level: 50, reborn: false, stats: {}, skills: {}, gear: { weapon: { id: "juperos_railgun", slots: 0, refine: 0, cards: [] } } });
const rgBA = E.basicAttack(rgS2, {}), rgT = 250 / Math.min(rgBA.swingsPerSec, 1 / 0.12);
close(E.uniqueAttacks(rgS2, {})[0].hit, rgBA.dps * rgT * 10, "railgun cannon");
// Mighty Staff (skills.gd:1857): one ring wall on a lone target at ×1.5
const msH = E.skillHit(E.sheet({ class: "mage", level: 50, reborn: false, stats: {}, skills: { fire_wall: 1 }, gear: { weapon: { id: "mighty_staff", slots: 0, refine: 0, cards: [] } } }), "fire_wall", 1, {});
close(msH.count, 1, "fire ring one wall");
close(msH.steps.find(([l]) => l === "Mighty Staff fire ring")[1], 1.5, "fire ring dmg");
console.log("engine ok (gunslinger/mage legends)");

// Quadrille (skills.gd:612): own Heal Lv5 smite = (18 + 10 × 4) × (1 + heal_power) × support × 3, holy, skill_mult_for(heal)
const quS = E.sheet({ class: "acolyte", level: 50, reborn: false, stats: {}, skills: { heal: 5 }, gear: { weapon: { id: "quadrille", slots: 0, refine: 0, cards: [] } } });
const quA = E.uniqueAttacks(quS, {}).find((x) => x.key === "lg_heal");
close(quA.hit, 58 * (1 + (quS.effects.heal_power || 0)) * quS.supportMult * 3 * quS.dmgMult * quS.skillMultFor("heal") * (1 + quS.crit * (quS.critDmg - 1)), "quadrille smite");
// Hurricane Fury (player.gd:2370): Asura cooldown × max(1 / (1 + haste) / (1 + grade haste), 1 s / base); echo ×0.5 at most every 3 s
const hfS = E.sheet({ class: "acolyte", job: "alt", reborn: true, level: 100, stats: {}, skills: { asura_strike: 1 }, gear: { weapon: { id: "hurricane_fury", slots: 0, refine: 0, cards: [] } } });
const hfTop = E.skillValue("asura_strike", "cooldown", 1), hfH = hfS.haste + hfS.agiHaste * 0.5; // Asura weights INT 0.5: AGI haste counts half (player.gd:2367)
close(hfS.cdFor("asura_strike"), Math.max(1 / (1 + hfH) / (1 + (hfS.mods.grade_haste || 0)), 1 / hfTop), "asura full haste");
const hfX = E.skillHit(hfS, "asura_strike", 1, {});
close(hfX.dps, hfX.expected * hfX.count * hfX.casts / hfX.cd + hfX.expected * hfX.count * 0.5 * Math.min(hfX.casts / hfX.cd, 1 / 3), "asura echo");
console.log("engine ok (acolyte legends)");

// thief: Back Stab on a lone target (main.gd:9947): stab i ×(1 + 0.18 i), repeats ×0.6; Ginnungagap: 5 + Lv stabs, repeats ×0.8
const thS = (w, sk, extra) => E.sheet({ class: "thief", job: "alt", reborn: true, level: 100, stats: {}, skills: sk, gear: { weapon: { id: w, slots: 0, refine: 0, cards: [] } }, ...extra });
close(E.skillHit(thS("dagger", { back_stab: 1 }), "back_stab", 1, {}).count, 1 + 0.6 * (2 + 0.18 * 3), "back stab 3 stabs lone");
close(E.skillHit(thS("ginnungagap", { back_stab: 1 }), "back_stab", 1, {}).count, 1 + 0.8 * (5 + 0.18 * 15), "ginnungagap 6 stabs");
// Sucsamad (player.gd:3517): double 0.15, chain 0.35: 0.15 × (1 + Σ_{k=1..8} 0.35^k)
let suc = 1; for (let k = 1; k <= 8; k++) suc += Math.pow(0.35, k);
close(E.basicAttack(thS("sucsamad", {}), {}).dbl, 0.15 * suc, "sucsamad double chain");
// Moonlight Dagger (uniques.gd:76): 0.35 × basic hits/s, 20 × 6 holy, AUTOCAST_MAGIC kind
const moS = thS("moonlight_dagger", {}), moA = E.uniqueAttacks(moS, {}).find((x) => x.key === "u_moon");
close(moA.every, 1 / (0.35 * E.basicAttack(moS, {}).procChecksPerSec), "moon rate");
close(moA.hit, 120 * moS.dmgMult * (moS.procMult + 0.07 * Math.max(0, moS.stats.int - moS.stats.str)) * E.procLevelMult(100) * (1 + moS.crit * (moS.critDmg - 1)), "moon hit");
// Orcish Axe (uniques.gd:160): 4 quakes + 1 Great ×4 → average 20 × 3.5 × (4 + 4) / 5 = 112, every 6 basic hits
const oxS = E.sheet({ class: "merchant", level: 50, reborn: false, stats: {}, skills: {}, gear: { weapon: { id: "orcish_axe", slots: 0, refine: 0, cards: [] } } });
const oxA = E.uniqueAttacks(oxS, {})[0];
close(oxA.hit, 112 * oxS.dmgMult * oxS.procMult * E.procLevelMult(50) * (1 + oxS.crit * (oxS.critDmg - 1)), "orcish quake");
close(oxA.every, 6 / E.basicAttack(oxS, {}).procChecksPerSec, "orcish every 6 hits");
// Infiltrator (uniques.gd:3472): every 4 Sonic Blows, 20 × 15 poison flat
const inS = thS("infiltrator", { sonic_blow: 1 }, { job: "main" }), inH = E.skillHit(inS, "sonic_blow", 1, {});
close(E.uniqueAttacks(inS, {}).find((x) => x.key === "u_sonic").every, 4 * inH.cd / inH.casts, "infiltrator every 4 casts");
console.log("engine ok (merchant/thief)");

// weapon_allowed (game_data.gd:7564): job list first, then class, then the job's weapon kinds
assert.ok(E.weaponAllowed("merchant", "whitesmith", "quadrille"), "quadrille (mace) for a whitesmith");
assert.ok(E.weaponAllowed("super_novice", "", "quadrille"), "quadrille for a super novice");
assert.ok(E.weaponAllowed("acolyte", "monk", "quadrille"), "quadrille for its own class");
assert.ok(!E.weaponAllowed("swordsman", "crusader", "gungnir"), "gungnir is knight-only");
assert.ok(E.weaponAllowed("mage", "sage", "reaper_ledger"), "book of the dead for a sage");
assert.ok(!E.weaponAllowed("taekwon", "star_gladiator", "reaper_ledger"), "book of the dead not for a star gladiator");
console.log("engine ok (weapon_allowed)");

// can_wear (equipment.gd:919-930): non-weapon, non-shield slots take anything; shields by class/job, never with a katar
const cw = (cls, job, gear) => ({ class: cls, job, reborn: true, level: 100, stats: {}, skills: {}, gear: gear || {} });
assert.ok(E.canWear(cw("archer", "main"), "star_blessing"), "any accessory for anyone");
assert.ok(!E.canWear(cw("archer", "main"), "royal_guard_shield"), "archers carry no shield");
assert.ok(E.canWear(cw("archer", "alt"), "guard") === DB.SHIELD_JOBS.includes(E.jobOf(cw("archer", "alt")).id), "bard/clown shield rule");
assert.ok(!E.canWear(cw("thief", "main", { weapon: { id: "infiltrator", slots: 0, refine: 0, cards: [] } }), "guard"), "no shield with a katar");
console.log("engine ok (can_wear)");

// Bible of the Fallen Bishop (uniques.gd:672/810): prayer 4% max HP × vit_heal every 3.5 s → burst max(min(heal, 20% HP) × 3, 120), holy
const bbS = E.sheet({ class: "acolyte", level: 50, reborn: false, stats: {}, skills: {}, gear: { weapon: { id: "bishop_bible", slots: 0, refine: 0, cards: [] } } });
const bbA = E.uniqueAttacks(bbS, {}).find((x) => x.key === "u_bishop");
const bbBase = Math.max(Math.min(bbS.maxHp * 0.04 * bbS.vitHeal, bbS.maxHp * 0.2) * 3, 120);
close(bbA.dps, bbBase * bbS.dmgMult * (1 + 0.15 * Math.max(bbS.stats.str, bbS.stats.int)) * bbS.skillAmp * (1 + bbS.crit * (bbS.critDmg - 1)) / 3.5, "bishop prayer burst");
console.log("engine ok (bishop)");

// soul_active (equipment.gd:466, player.gd:653): open after rebirth or for no_rebirth classes; the source must fit
const sa = (cls, job, reborn, soul) => E.soulActive({ class: cls, job, reborn, level: 50, stats: {}, skills: {}, gear: { soul: { id: soul, slots: 0, refine: 0, cards: [] } } }, { id: soul });
assert.ok(sa("gunslinger", "", false, "soul_orc_hero_helm"), "no_rebirth class: souls open without rebirth");
assert.ok(!sa("swordsman", "", false, "soul_orc_hero_helm"), "swordsman needs rebirth");
assert.ok(sa("swordsman", "", true, "soul_gungnir"), "base swordsman: Gungnir fits the knight line");
assert.ok(E.jobOf({ class: "swordsman", job: "alt", reborn: true, level: 100 }).id !== "knight" ? !sa("swordsman", "alt", true, "soul_gungnir") : true, "crusader line: no Gungnir soul");
assert.ok(sa("swordsman", "main", true, "soul_gungnir"), "knight line: Gungnir soul on");
console.log("engine ok (soul_active)");

// Lich's Bone Wand on a boss (uniques.gd:3843): Coma 4 s ×2, 3 s cooldown, wait = 1 / (magic hits/s × 0.05)
const liS = E.sheet({ class: "mage", level: 50, reborn: false, stats: {}, skills: { cold_bolt: 5 }, gear: { weapon: { id: "lich_wand", slots: 0, refine: 0, cards: [] } } });
const liCd = E.skillValue("cold_bolt", "cooldown", 5) * liS.cdFor("cold_bolt"), liDc = liS.doubleCast("cold_bolt");
const liRate = (1 + Math.min(liDc.chance, liDc.maxCasts)) * (E.skillValue("cold_bolt", "count", 5) + (liS.mods.count || 0)) / liCd;
close(E.skillHit(liS, "cold_bolt", 5, { boss: true }).coma, 1 + 4 / (4 + 3 + 1 / (liRate * 0.05)), "boss coma uptime");
// Tiger Footskin (uniques.gd:630): roar every 5 stacks, 2 hits taken/s → every 2.5 s, 20 × 15 neutral
const tgS = E.sheet({ class: "swordsman", level: 50, reborn: false, stats: {}, skills: {}, gear: { shoes: { id: "tiger_footskin", slots: 0, refine: 0, cards: [] } } });
const tgA = E.uniqueAttacks(tgS, {}).find((x) => x.key === "u_tiger");
close(tgA.every, 2.5, "tiger roar every");
close(tgA.hit, 300 * tgS.dmgMult * tgS.procMult * E.procLevelMult(50) * (1 + tgS.crit * (tgS.critDmg - 1)), "tiger roar hit");
console.log("engine ok (coma/tiger)");

// Dancer's Whip (encore.gd:164/170, main.gd:6613): 1 + 2 dances = 3 steps per 2 s Bis, one per hit call in the 0.5 s window:
// a pooled basic swing is one call (main.gd:7610), each Dissonance hit another
const whS = E.sheet({ class: "archer", job: "alt", reborn: true, level: 100, stats: {}, skills: { dissonance: 1 }, gear: { weapon: { id: "dancer_whip", slots: 0, refine: 0, cards: [] } }, engine: { songs_n: 2 } });
const whH = E.skillHit(whS, "dissonance", 1, {}), whRate = E.basicAttack(whS, {}).swingsPerSec + whH.count * whH.casts / whH.cd;
const whA = E.uniqueAttacks(whS, {}).find((x) => x.key === "lg_whip"), whSteps = Math.min(3, whRate * 0.5);
close(whA.dps, whA.hit * whSteps / 2, "whip dance steps");
console.log("engine ok (whip)");

// Murasame (skills.gd:1267): 3 shadows × 0.6 → ×2.8 hits; Huuma Kraken (uniques.gd:802): Lv5 60 + 15 × 4 water every 1.8 s,
// AUTOCAST_MAGIC kind = proc_mult + STR_DMG 0.07 (game_data.gd:5587) × max(0, INT − STR)
const njS = (w, extra) => E.sheet({ class: "ninja", level: 50, reborn: false, stats: {}, skills: { throw_shuriken: 1 }, gear: { weapon: { id: w, slots: 0, refine: 0, cards: [] } }, ...extra });
const muA = E.skillHit(njS("murasame", { engine: { mirrors: 3 } }), "throw_shuriken", 1, {}), muN = E.skillHit(njS("murasame"), "throw_shuriken", 1, {});
close(muA.count, muN.count * 2.8, "murasame shadow throws");
const krS = njS("huuma_kraken"), krA = E.uniqueAttacks(krS, {}).find((x) => x.key === "u_kraken");
close(krA.hit, 120 * krS.arrowMult(DB.SKILLS.kraken_huuma) * krS.dmgMult * (krS.procMult + 0.07 * Math.max(0, krS.stats.int - krS.stats.str)) * E.procLevelMult(50) * (1 + krS.crit * (krS.critDmg - 1)), "kraken huuma");
console.log("engine ok (ninja)");

// Taekwon: Chained Souls ×1.3 on spirits vs an Eswoo-bound target (soul_linker.gd:416); Star of Blessing Union uptime
// 3d / (3d + 0.5 cd) (skills.gd:220, player.gd:6208)
const slS = E.sheet({ class: "taekwon", job: "alt", reborn: true, level: 100, stats: {}, skills: {}, gear: { weapon: { id: "chained_souls", slots: 0, refine: 0, cards: [] } } });
const spirit = (DB.ENGINES.soul_linker.SPIRIT_TAGS || [])[0];
close(E.jobMult(slS, spirit, "skill", { mark: true }).m / E.jobMult(slS, spirit, "skill", {}).m, 1.3, "chained souls on bound target");
const ssS = E.sheet({ class: "taekwon", job: "main", reborn: true, level: 100, stats: {}, skills: { union: 1 }, gear: { acc1: { id: "star_blessing", slots: 0, refine: 0, cards: [] } } });
const ssD = 9 * Math.min(1 + DB.K.DURATION_MAX, 1 + ssS.durationRaw), ssC = 34 * ssS.cdFor("union");
assert.ok(E.uniqueAttacks(ssS, {}).find((x) => x.key === "u_cosmos").name.includes(((3 * ssD) / (3 * ssD + 0.5 * ssC) * 100).toFixed(0) + "%"), "union uptime");
console.log("engine ok (taekwon)");

// Clone Blade (uniques.gd:823/880): per 6 × 1.5 s cycle each damaging clone skill hits 3 times at plain skill_mult × 1.5
const cbS = E.sheet({ class: "super_novice", level: 50, reborn: false, stats: {}, skills: {}, gear: { weapon: { id: "clone_blade", slots: 0, refine: 0, cards: [] } } });
const cbK = (1 + 0.15 * Math.max(cbS.stats.str, cbS.stats.int)) * cbS.skillAmp * 1.5;
let cbSum = 0; for (const sid of ["bowling_bash", "sonic_blow", "cart_termination", "sharp_shooting", "storm_gust"]) { const h = E.skillHit(cbS, sid, 5, {}); cbSum += 3 * h.expected * h.count * cbK / h.kind; }
close(E.uniqueAttacks(cbS, {})[0].dps, cbSum / 9, "clone blade cycle");
console.log("engine ok (clones)");

// Doram legends (doram.gd): Picky hatchlings 0.6² + 0.36² extra pet attacks; Bunny Charm 5 carrots, stun 0.12 × 2 → rains
// min(4, 5 × 0.24) = 1.2 × 3 carrots; bosses are never stunned; Leaf Talisman powder 6 ticks × 10% earth
const drS = (gear, sk) => E.sheet({ class: "doram", job: "main", reborn: true, level: 100, stats: {}, skills: sk, gear });
const drI = (id, slot) => ({ [slot]: { id, slots: 0, refine: 0, cards: [] } });
const pkA = E.summons(drS(drI("exquisite_foxtail", "weapon"), { picky_peck: 1 }), {}).find((x) => /Picky/.test(x.name));
const pkS = drS(drI("exquisite_foxtail", "weapon"), { picky_peck: 1 }), pkDc = pkS.doubleCast("picky_peck");
const pkCd = E.skillValue("picky_peck", "cooldown", 1) * pkS.cdFor("picky_peck") / (1 + Math.min(pkDc.chance, pkDc.maxCasts)), pkAlive = 2 * 9 / pkCd;
// pets alive = 2 × 9 s / cooldown (doram.gd:108 merge keeps the total); each bursts ×3 fire on expiry, hatchlings 1 + 0.6 + 0.36 bursts
close(pkA.dps, pkA.hit * pkAlive / pkA.every * (1 + 0.36 + 0.1296) + pkA.hit * 3 * 2 / pkCd * 1.96, "picky hatchlings");
const bnS = drS(drI("bunny_charm", "acc1"), { lunatic_carrot_beat: 1 });
// carrots fall uniform in a square of half-side 0.7 × 2.6 × √area (doram.gd:438); hit 1.4 × √area + 0.4 target radius
const bnH = 0.7 * 2.6 * Math.sqrt(bnS.areaMult), bnR = 1.4 * Math.sqrt(bnS.areaMult) + 0.4, bnLand = 5 * Math.min(1, Math.PI * bnR * bnR / (4 * bnH * bnH));
let bnE = 0; for (let k = 0; k <= 5; k++) { const q = bnLand / 5 * 0.24; bnE += Math.min(4, k) * [1, 5, 10, 10, 5, 1][k] * Math.pow(q, k) * Math.pow(1 - q, 5 - k); } // E[min(4, Bin(5, land × 0.24))]
close(E.skillHit(bnS, "lunatic_carrot_beat", 1, {}).count, bnLand + bnE * 3, "bunny charm carrot rains");
close(E.skillHit(bnS, "lunatic_carrot_beat", 1, { boss: true }).count, bnLand, "no rains on bosses");
const lfS = drS(drI("leaf_talisman", "acc1"), { catnip_meteor: 1 }), lfH = E.skillHit(lfS, "catnip_meteor", 1, {});
close(lfH.dps - lfH.expected * lfH.count * lfH.casts / lfH.cd, 70 * 0.1 * 6 * lfS.dmgMult * lfS.skillMultFor("catnip_meteor") * (1 + lfS.crit * (lfS.critDmg - 1)) * lfH.casts / lfH.cd, "catnip powder 6 ticks");
console.log("engine ok (doram)");

// MVP uniques (uniques.gd), mage Lv50, neutral non-boss unless said
const mv = (id, slot, sk) => E.sheet({ class: "mage", level: 50, reborn: false, stats: {}, skills: sk || {}, gear: { [slot]: { id, slots: 0, refine: 0, cards: [] } } });
const mvCrit = (s) => 1 + s.crit * (s.critDmg - 1);
// Beelzebub's Wing: 4 flies × 20 × 4.5 wind every 0.4 s, proc_kind_mult(false)
const flS = mv("beelzebub_wing", "acc1"), flA = E.uniqueAttacks(flS, {})[0];
close(flA.dps, 4 * 90 * flS.dmgMult * flS.procKind("") * mvCrit(flS) / 0.4, "hunter flies");
// Ifrit Mask: 12 casts → 20 × (30 + 16 × 3) fire, skill_mult_int
const ifS = mv("ifrit_mask", "head", { cold_bolt: 5 }), ifA = E.uniqueAttacks(ifS, {})[0];
close(ifA.hit, 20 * 78 * ifS.dmgMult * (1 + 0.15 * ifS.stats.int) * ifS.skillAmp * mvCrit(ifS), "ifrit eruption + lava");
// Imperial Guard: 5+6+7+8+9+10 = 45 charge at 0.5 + 2 per s, stage 6 = 20 × 220 × 1.5 core
const igS = mv("imperial_guard", "shield"), igA = E.uniqueAttacks(igS, {}).find((x) => x.key === "u_bulwark");
close(igA.every, 45 / 2.5, "bulwark charge time");
close(igA.hit, 20 * 220 * 1.5 * igS.dmgMult * (1 + 0.15 * Math.max(igS.stats.str, igS.stats.int)) * igS.skillAmp * mvCrit(igS), "bulwark release");
// Santa's Hat: 3 gifts × 20 × 25 × support every 3 s (no Support skill)
const shS = mv("santa_hat", "head"), shA = E.uniqueAttacks(shS, {})[0];
close(shA.dps, 3 * 500 * shS.supportMult * shS.dmgMult * (1 + 0.15 * Math.max(shS.stats.str, shS.stats.int)) * shS.skillAmp * mvCrit(shS) / 3, "santa gifts");
console.log("engine ok (mvp uniques)");

// Bone Helm vs a boss (uniques.gd:760): 16 / 8 = 2 Skeleton Generals, 20 × 7.2 × 4 × summon power × SUMMON_POWER, kind
// proc_mult × lvl + U_BONE_HP_DMG 0.5 × hp_stat × lvl (main.gd:6852); hp_stat = max HP^0.43 / 2.6 (player.gd:2338)
const bhS = mv("bone_helm", "head"), bhA = E.summons(bhS, { boss: true }).find((x) => /Skeleton Generals/.test(x.name));
const bhHp = Math.pow(bhS.maxHp, 0.43) / 2.6, bhK = (bhS.procMult + 0.5 * bhHp) * E.procLevelMult(50);
assert.ok(Math.abs(bhS.hpStat - bhHp) < 1e-9, "hp_stat exported");
const bhCore = (1 + DB.K.SUMMON_BOSS_DMG + (bhS.effects.summon_boss || 0)) * (bhS.swing > 1 ? Math.pow(bhS.swing, DB.K.SUMMON_OVERFLOW_POW) : 1);
close(bhA.hit, 20 * 7.2 * 4 * (1 + (bhS.effects.summon_dmg || 0)) * DB.K.SUMMON_POWER * E.summonPace(bhS).hits * bhS.dmgMult * bhK * bhCore * mvCrit(bhS), "skeleton general hit");
console.log("engine ok (bone)");

// damage table: each row is its source's own number; a burn row caps at total / duration once re-applied within it
const dtS = E.sheet({ class: "mage", level: 50, reborn: false, stats: {}, skills: { cold_bolt: 5, fire_wall: 3 }, gear: { head: { id: "ifrit_mask", slots: 0, refine: 0, cards: [] } } });
const dtT = E.damageTable(dtS, {}), dtRow = (re) => dtT.find((r) => re.test(r.name));
const cbH = E.skillHit(dtS, "cold_bolt", 5, {});
close(dtRow(/^Cold Bolt/).dps, cbH.dps, "table skill dps");
close(dtRow(/^Cold Bolt/).hit, cbH.expected, "table skill single hit");
close(dtRow(/^Basic attack/).dps, E.basicAttack(dtS, {}).dps, "table basic dps");
const fwH = E.skillHit(dtS, "fire_wall", 3, {}), fwBurn = E.dots(dtS, "fire_wall", 3, {}).find((d) => d.kind === "Burn"), fwRate = fwH.casts / fwH.cd * fwH.count;
// burn pool (dots.gd:111): every ignition is paid in full; heat simulated as dots.gd:136-150 over 30 s; one burning monster ×1.04
const fwR = fwRate * fwBurn.chance;
let fwHeat = 0, fwAt = 0.1, fwFrom = 0, fwSum = 0, fwN = 0;
for (let tm = 1 / fwR; tm <= 30 + 1e-9; tm += 1 / fwR) {
  const gap = 0.1 + 0.01 * fwHeat;
  if (tm >= fwAt) { fwHeat++; fwFrom = tm; fwAt = tm + 0.1 + 0.01 * fwHeat; } else fwAt = Math.max(fwFrom + gap / 3, fwAt - gap * 0.25);
  fwSum += 1 + 0.03 * fwHeat; fwN++;
}
close(dtRow(/^Burn from Fire Wall/).dps, fwBurn.total * fwR * (fwSum / fwN) * 1.04, "table burn dps");
assert.ok(dtRow(/^Ifrit Mask/), "table has unique attacks");
console.log("engine ok (damage table)");

// monster target (enemy.gd:302, :510): element from MONSTER_ELEMENTS, boss from def.boss
const mtB = E.monsterTarget("baphomet", { status: "sleep" });
assert.equal(mtB.element, DB.MONSTER_ELEMENTS.baphomet, "monster element");
assert.ok(mtB.boss && mtB.status === "", "boss monster cannot sleep");
assert.ok(!E.monsterTarget("poring", {}).boss, "poring is not a boss");
console.log("engine ok (monster target)");

// hits on one target by skill type (skills.gd): Jupitel Lv5 = 3 + 4 hits; Jupitel EX count 3 still one target × 10 hits;
// Spiral Pierce 5 drills ×1.5 on bosses (main.gd:11884); radial and aoe_target hit a lone target once
const ltS = E.sheet({ class: "mage", job: "main", reborn: true, level: 100, stats: {}, skills: {}, gear: {} });
close(E.skillHit(ltS, "jupitel_thunder", 5, {}).count, 7, "jupitel hits");
close(E.skillHit(ltS, "jupitel_thunder_x", 1, {}).count, 10, "jupitel ex one target");
const spS = E.sheet({ class: "swordsman", job: "main", reborn: true, level: 100, stats: {}, skills: { spiral_pierce: 1 }, gear: {} });
close(E.skillHit(spS, "spiral_pierce", 1, {}).count, 5, "spiral pierce drills");
close(E.skillHit(spS, "spiral_pierce", 1, { boss: true }).steps.find(([l]) => /boss_mult/.test(l))[1], 1.5, "spiral pierce boss mult");
const radial = Object.keys(DB.SKILLS).find((k) => DB.SKILLS[k].type === "radial" && DB.SKILLS[k].damage != null && DB.SKILLS[k].count > 1);
if (radial) close(E.skillHit(ltS, radial, 1, {}).count, 1, "radial: one shot at a lone target");
console.log("engine ok (one-target hits)");

// Arrow Shower Lv1 (main.gd:12822): 8 arrows, area 2.6 × area_mult, one on the target + 7 on a sunflower; ≤ 2 per rain
const asS = E.sheet({ class: "archer", level: 50, reborn: false, stats: {}, skills: { arrow_shower: 1 }, gear: {} });
let asIn = 1; for (let k = 0; k < 7; k++) if (2.6 * asS.areaMult * Math.sqrt((k + 0.5) / 7) <= 0.9 * Math.sqrt(asS.areaMult) + 0.4) asIn++;
close(E.skillHit(asS, "arrow_shower", 1, {}).count, Math.min(2, asIn), "arrow shower lone target cap");
console.log("engine ok (random drops)");

// Monk combo (main.gd:8293-8374): every combo hit adds a charge worth +4%; charges are lost 2.5 s after the last combo; a full combo
// with ≥ 12 charges ends in Chain Crush and empties them. Chance 1, a swing every 3 s, 9 s: 3 combos, never carried -> Trifecta 3 × 3.12
let mkW = E.monkRun(3, 1, 1, 1, true, 9);
close(mkW.tri, 3 * 3.12, "no carry"); assert.strictEqual(mkW.crushes, 0, "no crush without 12 charges");
// a swing every 1 s, 3 s: combo 1 charges 0-7, combo 2 8-15 -> crush at 16, combo 3 0-7 again
mkW = E.monkRun(1, 1, 1, 1, true, 3);
close(mkW.tri, 3.12 + (3 + 0.04 * 27) + 3.12, "carry and reset"); assert.strictEqual(mkW.crushes, 1, "one crush"); close(mkW.crushK, 1 + DB.K.COMBO_CRUSH_PER * 16, "crush at 16 charges");
const mkS = E.sheet({ class: "acolyte", job: "alt", reborn: true, level: 100, stats: { str: { bought: 0, run: 30 } }, skills: { triple_attack: 5, chain_combo: 5, combo_finish: 5 }, gear: {} });
const mkBa = E.basicAttack(mkS, {}), mkOne = mkBa.per * mkBa.crit * Math.pow(Math.max(1, mkS.swing), 0.7);
const mkCh = Math.min(1, mkS.effects.triple * (1 + 0.5 * Math.max(0, mkS.mods.aspd || 0)));
const mkRun = E.monkRun(1 / mkBa.swingsPerSec, mkCh, mkS.effects.chain_combo, mkS.effects.combo_finish, false, 60);
close(E.damageTable(mkS, {}).find((r) => /Trifecta/.test(r.name)).dps, mkOne * mkRun.tri / 60, "trifecta dps from the run");
console.log("engine ok (monk combo)");

// meter split (main.gd:7164 _core_meter): the table only redistributes DPS — parts and one Coma row add up to the sources
const prS = E.sheet({ class: "mage", job: "alt", reborn: true, level: 100, stats: { int: { bought: 0, run: 40 } }, skills: { earth_spike: 5, heavens_drive: 5 }, gear: { weapon: { id: "encyclopedia", slots: 0, refine: 0, cards: [] }, soul: { id: "soul_lich_wand", slots: 0, refine: 0, cards: [] } } });
const prT = { monster: "baphomet", boss: true, mvp: true, element: "shadow" }, prRows = E.damageTable(prS, prT);
close(prRows.reduce((a, r) => a + (r.dps || 0), 0), E.skillHit(prS, "earth_spike", 5, prT).dps + E.skillHit(prS, "heavens_drive", 5, prT).dps + E.basicAttack(prS, prT).dps, "meter split keeps the total");
assert.equal(prRows.filter((r) => r.name.startsWith("Coma (")).length, 1, "one Coma row like the game's u_coma bar");
const esH = E.skillHit(prS, "earth_spike", 5, prT);
close(prRows.find((r) => r.name === "Encyclopedia echo after Earth Spike").dps, esH.expected * 0.6 * esH.count * esH.casts / esH.cd, "encyclopedia echo row");
// Lex Aeterna (main.gd:6923): one ×mult hit per Lex cast, on the next skill hit
const lxS = E.sheet({ class: "acolyte", job: "main", reborn: true, level: 100, stats: {}, skills: { lex_aeterna: 5, holy_light: 5 }, gear: {} });
const lxRows = E.damageTable(lxS, { lex: true }), lxHL = lxRows.find((r) => r.name.startsWith("Holy Light")), lxM = E.debuffValues(lxS, {}).lex;
const lxCasts = (1 + Math.min(lxS.doubleCast("lex_aeterna").chance, lxS.doubleCast("lex_aeterna").maxCasts)) / (E.skillValue("lex_aeterna", "cooldown", 5) * lxS.cdFor("lex_aeterna"));
close(lxRows.find((r) => r.name.startsWith("Lex Aeterna")).dps, lxHL.hit * (lxM - 1) * Math.min(lxCasts, lxHL.dps / lxHL.hit), "lex row");
close(lxHL.dps, E.skillHit(lxS, "holy_light", 5, {}).dps, "lex checkbox not applied to every hit in the table");
console.log("engine ok (meter rows)");

// skill_weights (player.gd:2390): Reflect Shield as a Paladin scales with STR and HP
const rsS = E.sheet({ class: "swordsman", job: "alt", reborn: true, level: 100, stats: { str: { bought: 0, run: 10 } }, skills: {}, gear: {} });
const rsHp = Math.pow(rsS.maxHp, 0.43) / 2.6;
close(rsS.skillMultFor("reflect_shield"), (rsS.skillBase + 0.15 * rsS.stats.str) * rsS.skillAmp + 0.15 * rsHp * rsS.skillAmp, "reflect shield str + hp");
console.log("engine ok (weights)");

// status combo (main.gd:6775): wind on a frozen earth monster: el = max(wind vs water, STATUS_SHATTER); share = 1 − (wind vs earth) / el
const stcS = E.sheet({ class: "mage", level: 50, reborn: false, stats: {}, skills: { jupitel_thunder: 5 }, gear: {} });
const stcEl = Math.max(E.elementMult("wind", "water"), DB.K.STATUS_SHATTER), stcShare = 1 - E.elementMult("wind", "earth") / stcEl;
const stcRows = E.damageTable(stcS, { element: "earth", status: "freeze" }), stcJ = E.skillHit(stcS, "jupitel_thunder", 5, { element: "earth", status: "freeze" });
assert.ok(stcShare > 0, "frozen earth target gives a status combo to wind");
close(stcRows.find((r) => r.name === "Status combo from Jupitel Thunder").dps, stcJ.dps * stcShare, "status combo row");
console.log("engine ok (status combo)");

// basic extra blows (player.gd:3487): melee = meta melee_hits + max(0, int(count) − meta count); ranged = int(count)
const bxM = E.sheet({ class: "swordsman", level: 50, reborn: false, stats: {}, skills: {}, gear: {}, upgrades: { kafra_blow: 2, kafra_amount: 2 } });
assert.equal(E.basicAttack(bxM, {}).extra, 2 + Math.max(0, Math.floor(bxM.mods.count || 0) - 2), "melee extra blows");
const bxR = E.sheet({ class: "archer", level: 50, reborn: false, stats: {}, skills: {}, gear: {}, upgrades: { kafra_blow: 2, kafra_amount: 2 } });
assert.equal(E.basicAttack(bxR, {}).extra, Math.floor(bxR.mods.count || 0), "ranged extra arrows");
console.log("engine ok (basic extras)");

// Two-Hand Mastery (lord_knight.gd:547): once per melee swing, basic_atk × power × th_share, its own meter row
const thmS = E.sheet({ class: "swordsman", job: "main", reborn: true, level: 100, stats: {}, skills: { two_hand_mastery: 5 }, gear: { weapon: { id: "two_handed_sword", slots: 0, refine: 0, cards: [] } } });
const thmBa = E.basicAttack(thmS, {});
close(E.damageTable(thmS, {}).find((r) => r.name === "Two-Hand Mastery swing").dps, thmBa.per * thmBa.hitPower * thmS.effects.th_share * thmBa.crit * thmBa.swingsPerSec, "two-hand swing");
console.log("engine ok (two-hand)");

// _own_proc_mult (player.gd:4178) compares with skill_mult_plain: no own-as-proc branch (gunslinger mark skills)
const gpS = E.sheet({ class: "gunslinger", level: 50, reborn: false, stats: {}, skills: {}, gear: {} });
const gpId = (DB.GUN_MARK_SKILLS || [])[0];
if (gpId) assert.ok(gpS.skillMultFor(gpId, true) <= gpS.skillMultFor(gpId), "plain skips the own-as-proc max");
console.log("engine ok (own proc plain)");

// job variants (player.gd:943-949, 5551): Oboro = a female Kagerou with skills_f; Dancer = a Bard with the dance book (female default)
const jvb = (cls, job, extra) => ({ class: cls, job, reborn: false, level: 50, stats: {}, skills: {}, gear: {}, ...extra });
assert.ok(E.jobOf(jvb("ninja", "main", { female: true })).skills.includes("moonlight_fantasy"), "Oboro skills");
assert.equal(E.jobOf(jvb("ninja", "main", { female: true })).name, "Oboro", "Oboro name");
assert.ok(!E.jobOf(jvb("ninja", "main")).skills.includes("moonlight_fantasy"), "Kagerou skills");
assert.ok(E.jobOf(jvb("archer", "alt", { female: true })).skills.includes("scream"), "Dancer skills by default for a female hero");
assert.ok(!E.jobOf(jvb("archer", "alt", { female: true, book: "song" })).skills.includes("scream"), "female with the song book keeps Bard skills");
assert.ok(E.canWear(jvb("archer", "alt", { female: true }), "dancer_whip") && !E.canWear(jvb("archer", "alt"), "dancer_whip"), "whip needs the dance book");
console.log("engine ok (job variants)");

// Lex Aeterna with Pact of Grace (skills.gd:441): mult = 1 + (mult − 1) × debuff_mult, debuff_mult = 1 + grace_debuff (player.gd:2853)
const lgS = E.sheet({ class: "acolyte", job: "main", reborn: true, level: 100, stats: {}, skills: { lex_aeterna: 5 }, gear: {}, pacts: ["grace"] });
const lgM = E.skillValue("lex_aeterna", "mult", 5), lgG = lgS.effects.grace_debuff || 0;
assert.ok(lgG > 0, "Pact of Grace gives grace_debuff");
close(E.debuffValues(lgS, {}).lex, 1 + (lgM - 1) * (1 + lgG), "lex with grace");
console.log("engine ok (lex grace)");

// 0.2.14: food buff_power joins the skill-power boost (player.gd:1603-1608 power_boost = gear + cards + dishes; :5612 power_mod_mult)
const twB = { class: "swordsman", level: 50, stats: {}, skills: {}, gear: {}, dishes: ["mastela_wine"] };
const twOn = E.sheet({ ...twB, powers: ["tower_wind"] }).mods.move || 0, twOff = E.sheet(twB).mods.move || 0;
close(twOn - twOff, 0.6 * (1 + 0.25), "tower_wind × (1 + Mastela buff_power)");
console.log("engine ok (food power boost)");
// Items audit (equipment.gd:583-688, potential.gd:63-97, game_data.gd:8637/9372, equipment.gd:300-349/861-871/1144-1196)
// Bow is rank 1 but not the archer's first weapon in ITEMS (Mandolin is) -> weapon level 2 -> w2 safe +6.
// +8, 1 slot (×1.3), Perfect Legendary "dmg" line (vals[3] = 0.10), all positive values ×1.5 (two hands), grade C adds 0.06 after.
const bowIt = { id: "bow", slots: 1, refine: 8, grade: 2, cards: [], pot: { lines: [{ k: "dmg", t: 3, p: true }] } };
close(E.itemMods(bowIt).dmg, (0.08 * 1.3 * (1 + 0.15 * 8) + 0.05 * 8 + 0.05 * (8 - 6) + 0.10) * 1.5, "bow +8 dmg");
close(E.itemMods(bowIt).grade_mult, 0.06, "weapon grade C");
close(E.itemMods({ ...bowIt, pot: { lines: [{ k: "dmg", t: 3 }] } }).dmg - E.itemMods({ ...bowIt, pot: {} }).dmg, 0.08 * 1.5, "Legendary line not perfect = vals[2]");
// Composite Bow rank 2 -> weapon level 3 -> w3 safe +5: +7 over by 2
close(E.itemMods({ id: "composite_bow", slots: 0, refine: 7, cards: [] }).dmg, (0.1 * (1 + 0.15 * 7) + 0.05 * 7 + 0.05 * 2) * 1.5, "composite bow +7");
// armour never takes the over-refine dmg; boss potential fx ×1.5 only on two-handed weapons
assert.ok(!("dmg" in E.itemMods({ id: "cotton_shirt", slots: 0, refine: 10, cards: [] })), "no over-refine dmg on armour");
close(E.itemEffects({ ...bowIt, pot: { lines: [{ k: "boss", t: 1 }] } }, {}).vs_boss, 0.06 * 1.5, "boss line ×1.5 on a bow");
// wings +8: wing_card 0.3 -> positive card mods ×1.3, negatives unchanged; wing_fx keys from refine
const wfx = E.wingFx(8);
assert.deepStrictEqual(wfx, { wing_stat_cap: 4, wing_stun: 1, wing_card: 0.3, wing_ymir: 0.5, wing_break_cd: 0.3, wing_fill: 0.25 }, "wing_fx +8");
close(E.itemMods({ id: "sword_wings", slots: 0, refine: 8, cards: ["poring_card"] }).crit, 0.05 * 1.3, "card ×1.3 on wings +8");
// trait tier = clamp(slots, 1, 3): echo double_cast 0.02 / 0.04 / 0.06
close(E.itemEffects({ id: "cotton_shirt", slots: 2, refine: 0, cards: [], trait: "echo" }, {}).double_cast, 0.04, "trait tier 2");
close(E.itemEffects({ id: "cotton_shirt", slots: 0, refine: 0, cards: [], trait: "echo" }, {}).double_cast, 0.02, "trait tier clamps to 1");
// harmony: 5 graded armour pieces, lowest grade 2 -> share 0.06 of every piece's grade value, on top of the piece's own grade
const hg = (id, g) => ({ id, slots: 0, refine: 0, grade: g, cards: [] });
const hGear = { armor: hg("cotton_shirt", 3), shield: hg("guard", 2), garment: hg("hood", 2), shoes: hg("sandals", 4), head: hg("cap", 5) };
const hS = E.sheet({ class: "swordsman", level: 50, reborn: false, stats: {}, skills: {}, gear: hGear });
assert.strictEqual(hS.harmony, 2, "harmony level = lowest grade");
close(hS.mods.grade_hp, 0.15 * 1.06, "armor grade + harmony");
close(hS.mods.grade_haste, 0.1 * 1.06, "head grade + harmony");
const h4 = { ...hGear }; delete h4.head;
assert.strictEqual(E.sheet({ class: "swordsman", level: 50, reborn: false, stats: {}, skills: {}, gear: h4 }).harmony, 0, "4 pieces: no harmony");
// sets: Diabolus Venom (items + more) at 2 and 4 pieces; Poring Combo needs both cards (socketed or album)
const dvSet = (ids) => Object.fromEntries(ids.map((id) => [DB.ITEMS[id].slot === "acc" ? "acc1" : DB.ITEMS[id].slot, hg(id, 0)]));
assert.deepStrictEqual(E.activeSets(dvSet(["diabolus_manteau"]), []).filter((s) => s.startsWith("diabolus_venom")), [], "1 piece");
assert.deepStrictEqual(E.activeSets(dvSet(["diabolus_manteau", "diabolus_helm"]), []).filter((s) => s.startsWith("diabolus_venom")), ["diabolus_venom"], "2 pieces");
assert.deepStrictEqual(E.activeSets(dvSet(["diabolus_manteau", "diabolus_ring", "diabolus_helm", "diabolus_armor"]), []).filter((s) => s.startsWith("diabolus_venom")), ["diabolus_venom", "diabolus_venom@4"], "4 pieces");
assert.ok(!E.activeSets({}, ["poring_card"]).includes("poring_combo") && E.activeSets({}, ["poring_card", "poporing_card"]).includes("poring_combo"), "card set");
console.log("engine ok (items)");
// Sheet audit (player.gd:1576-2034 recompute + _counters)
const sheS = (o) => E.sheet({ class: "swordsman", level: 50, reborn: false, stats: {}, skills: {}, gear: {}, ...o });
// bonus_for_job gets job_line_id() = "-" with no job: Peco Riding's aspd is Knight-only, so a base Swordsman gets none
close((sheS({ skills: { peco_riding: 1 }, riding: true }).mods.aspd || 0), 0, "job_only aspd needs a job");
close((sheS({ job: "main", skills: { peco_riding: 1 }, riding: true }).mods.aspd || 0) - (sheS({ job: "main", riding: true }).mods.aspd || 0), 0.04, "Knight gets Peco aspd");
// _bow_style: a Thief before the job change (or a Rogue) holding a bow uses BOW_ROGUE_BASIC and arrows
const thBow = E.sheet({ class: "thief", level: 10, reborn: false, stats: {}, skills: {}, gear: { weapon: { id: "bow", slots: 0, refine: 0, cards: [] } } });
assert.ok(thBow.cls.basic.aspd === 142 && thBow.cls.basic.ranged && thBow.cls.ammo === "arrows", "thief bow style");
assert.strictEqual(E.sheet({ class: "thief", level: 50, job: "main", reborn: false, stats: {}, skills: {}, gear: { weapon: { id: "bow", slots: 0, refine: 0, cards: [] } } }).cls.basic.aspd, 152, "Assassin keeps the thief basic");
// coins are capped by the gear/skill coins (gain_coin, player.gd:5318): Coin Flip Lv2 = 4 + 1.5 -> 5 coins
const gsC = E.sheet({ class: "gunslinger", level: 50, reborn: false, stats: {}, skills: { coin_flip: 2 }, gear: {}, coins: 99 });
assert.strictEqual(gsC.coins, 5, "coins cap");
// soul bonds +3% dmg each (max 10); Morroc toys: Broken toy 0.03 × all toys × its count, Child's whim haste 0.06 each
close(sheS({ soul_bonds: 5 }).dmgMult - sheS({}).dmgMult, 0.15, "soul bonds");
close(sheS({ soul_bonds: 12 }).dmgMult - sheS({}).dmgMult, 0.3, "soul bonds cap");
const toyS = sheS({ toys: { broken_toy: 2, whim: 3 } });
close(toyS.dmgMult - sheS({}).dmgMult, 0.03 * 5 * 2, "broken toy");
close(toyS.haste - sheS({}).haste, 0.18, "child's whim");
// Karma route boons: Valhalla +0.2 risk +0.2 HP%, Hel pact +0.5 risk; feathers HP ×1.06^n
close(sheS({ valhalla: 1, hel_pacts: 1 }).dmgMult / sheS({}).dmgMult, 1.7, "route boons risk");
const f0 = sheS({}), f2 = sheS({ feathers: 2 });
close(f2.maxHp, f0.maxHp * 1.06 * 1.06, "feathers hp");
close(f2.regen - f0.regen, f2.maxHp * 0.002 * 2, "feathers regen");
// regen = 0.15 + 0.25 VIT + class regen + regen mods × max(1, HP × 0.0003); Sleipnir regen 2
const sleS = sheS({ gear: { shoes: { id: "sleipnir", slots: 0, refine: 0, cards: [] } } });
close(sleS.regen, 0.15 + 0.25 * sleS.stats.vit + 2 * Math.max(1, sleS.maxHp * 0.0003), "regen");
// gallop = min(0.4, 0.1 × (raw move / speed − 1)), only while moving; Sleipnir move +0.2
close(sleS.gallop, Math.min(0.4, 0.1 * (0.03 * sleS.stats.agi + 0.2)), "gallop");
const glB = { class: "mage", level: 50, reborn: false, stats: {}, skills: { fire_bolt: 1 }, gear: { shoes: { id: "sleipnir", slots: 0, refine: 0, cards: [] } } };
const glS = E.sheet(glB), glM = E.sheet({ ...glB, engine: { moving: true } });
close(E.skillHit(glM, "fire_bolt", 1, {}).normal / E.skillHit(glS, "fire_bolt", 1, {}).normal, 1 + glS.gallop, "gallop on hits while moving");
// Heat Barrel Lv1 at stage 10, standing still: aspd (0.12 + 0.012 × coins) × 2, dmg 0.1 × 2 (no buff_power); moving cools it
const hbB = { class: "gunslinger", job: "main", level: 50, reborn: false, stats: {}, skills: { heat_barrel: 1 }, gear: {} };
const hb0 = E.sheet(hbB), hb10 = E.sheet({ ...hbB, powers: ["heat_barrel"] }), hb5 = E.sheet({ ...hbB, powers: ["heat_barrel"], engine: { heat_stage: 5 } });
close(hb10.mods.aspd - (hb0.mods.aspd || 0), 0.24, "heat aspd"); close(hb10.mods.dmg - (hb0.mods.dmg || 0), 0.2, "heat dmg");
close(hb5.mods.dmg - (hb0.mods.dmg || 0), 0.1, "heat stage 5");
close(E.sheet({ ...hbB, powers: ["heat_barrel"], engine: { moving: true } }).mods.dmg || 0, hb0.mods.dmg || 0, "moving: no heat");
// Critical Explosion Lv2 (monk): +0.1 crit, +0.3 + 0.1 crit damage
const ceB = { class: "acolyte", job: "alt", level: 50, reborn: false, stats: {}, skills: { critical_explosion: 2 }, gear: {} };
const ce0 = E.sheet(ceB), ce1 = E.sheet({ ...ceB, powers: ["critical_explosion"] });
close(ce1.critRaw - ce0.critRaw, 0.1, "fury crit"); close(ce1.critDmg - ce0.critDmg, 0.4, "fury crit dmg");
// Maximum Power-Thrust: Axe is the merchant's first weapon -> w1, safe +7; +7 forged +5 = 5 temp levels -> ×(1 + 0.125 × 5)
const mpB = { class: "merchant", job: "main", level: 50, reborn: false, stats: {}, skills: { over_thrust_x: 1 }, gear: { weapon: { id: "axe", slots: 0, refine: 7, cards: [] } }, engine: { forge: 5 } };
close(E.sheet({ ...mpB, powers: ["over_thrust_x"] }).dmgMult / E.sheet(mpB).dmgMult, 1.625, "MPT vent");
close(E.sheet({ ...mpB, engine: { forge: 2 }, powers: ["over_thrust_x"] }).dmgMult / E.sheet({ ...mpB, engine: { forge: 2 } }).dmgMult, 1, "MPT needs 3 temp levels");
// Berserk (0.2.15, lord_knight.gd:572-597): a monster within 8 m starts the frenzy (lk_frenzy): berserk_k = 1, so the full
// berserk_aspd (0.15 at Lv1) inside _keep(aspd_bonus + berserk), max HP × BERSERK_HP 0.5 (player.gd:1857), basic × (1 + berserk_dmg)
const bkB = { class: "swordsman", job: "main", level: 100, reborn: true, stats: {}, skills: { lk_berserk: 1 }, gear: { weapon: { id: "two_handed_sword", slots: 0, refine: 0, cards: [] } } };
const bkOff = E.sheet({ ...bkB, engine: { frenzy: false } }), bkOn = E.sheet(bkB);
const keepC = (c) => (c <= 0.8 ? 1 - c : 0.2 / (1 + 5 * (c - 0.8))), bkA = Math.max(0, bkOff.mods.aspd || 0);
close(bkOn.rawDelay / bkOff.rawDelay, keepC(bkA + 0.15) / keepC(bkA), "berserk aspd in frenzy");
close(bkOn.maxHp / bkOff.maxHp, 0.5, "frenzy halves max HP");
close(E.basicAttack(bkOn, {}).per / E.basicAttack(bkOff, {}).per, 1 + bkOn.effects.berserk_dmg, "berserk_dmg on the basic attack");
// homunculus: mutation = Call Homunculus EX (auras ×1.5, cap +1); extra homunculi add their auras up to homun_cap
const hoB = { class: "merchant", job: "alt", level: 50, reborn: false, stats: {}, skills: { call_homunculus: 1 }, gear: {}, homunculus: "homun_filir", homun_extra: ["homun_vanilmirth"] };
const ho1 = E.sheet(hoB), hoM = E.sheet({ ...hoB, skills: { call_homunculus_x: 1 } });
assert.strictEqual(ho1.homunCap, 1, "alchemist: one homunculus");
close(ho1.mods.skill_dmg || 0, 0, "no room for the extra one");
assert.strictEqual(hoM.homunCap, 2, "mutated: +1");
close(hoM.mods.skill_dmg, 0.08 * 1.5, "extra vanilmirth aura ×1.5");
close(hoM.mods.basic_dmg - ho1.mods.basic_dmg, 0.08 * 0.5, "filir aura ×1.5 when mutated");
console.log("engine ok (sheet audit)");
// Elemental Combo (main.gd:11163 _wiz_combo, :11223 _wiz_react, skills.gd:2117 soul_detonate): a hit marks; another element within
// COMBO_MARK_TIME (4 s) reacts on the 2nd hit's base; Blaze re-marks fire; ghost Soul Strike detonates any live mark
assert.deepStrictEqual(["fire|water", "water|wind", "fire|wind", "earth|fire", "earth|water", "earth|wind"].map((p) => E.comboKind(...p.split("|"))), ["vapor", "conduct", "blaze", "lava", "mud", "sand"], "combo kinds");
const cs = (el, phase, react, extra) => ({ name: el, el, n: 1, period: 2, phase, react, soul: false, possess: false, ...extra });
let cr = E.comboRun([cs("fire", 0, 10), cs("water", 1, 7)]); // F 0, W 1 (vapor), F 2 marks, W 3 (vapor) ... 300 in 600 s
assert.ok(cr.vapor.n === 300, "vapor every 2 s"); close(cr.vapor.dmg, 300 * 7 * 1, "vapor on the water hit's base");
cr = E.comboRun([cs("fire", 0, 10), cs("wind", 1, 5)]);
assert.ok(cr.blaze.n === 300, "blaze"); close(cr.blaze.dmg, 300 * 5 * 0.6, "blaze ×0.6");
cr = E.comboRun([cs("earth", 0, 10), cs("fire", 1, 4)]); close(cr.lava.dmg, 300 * 4 * DB.K.COMBO_LAVA, "lava");
cr = E.comboRun([cs("fire", 0, 10, { period: 10 }), cs("water", 5, 7, { period: 10 })]);
assert.deepStrictEqual(cr, {}, "marks expire after 4 s");
cr = E.comboRun([cs("fire", 0, 10), cs("ghost", 1, 6, { soul: true })]); // fire mark -> SOUL_COMBO_KIND blaze, ×SOUL_COMBO_MULT
assert.ok(cr.blaze.n === 300, "soul detonation"); close(cr.blaze.dmg, 300 * 6 * DB.K.SOUL_COMBO_MULT * 0.6, "soul detonate dmg");
cr = E.comboRun([cs("fire", 0, 10), cs("ghost", 1, 6, { soul: true, possess: true })]); // each detonation possesses: the next one ×1.25
close(cr.blaze.dmg, 6 * DB.K.SOUL_COMBO_MULT * 0.6 * (1 + 299 * (1 + DB.K.SOUL_POSSESS_DMG)), "possession");
// the damage table has the game's one bar; Pact of the Elements turns it on for any class
const ecB = { class: "mage", level: 50, reborn: false, stats: {}, skills: { fire_bolt: 5, cold_bolt: 5 }, gear: {} };
assert.ok(!E.damageTable(E.sheet(ecB), {}).some((r) => r.name === "Elemental Combo"), "no combo without the pact / Wizard");
assert.ok(E.damageTable(E.sheet({ ...ecB, pacts: ["elements"] }), {}).find((r) => r.name === "Elemental Combo").dps > 0, "pact: combo bar");
console.log("engine ok (elemental combo)");
// Roguemaster's Bow as a soul on a Stalker with a Gakkung Bow: its Double Strafe autocast strips like Full Strip Lv5, bosses too
// (main.gd:12981 drops "proc:", thief_arts.gd:564-570)
const rmS = E.sheet({ class: "thief", job: "alt", reborn: true, level: 100, stats: {}, skills: {}, gear: { weapon: { id: "gakkung_bow", slots: 0, refine: 0, cards: [] }, soul: { id: "soul_roguemaster_bow", slots: 0, refine: 0, cards: [] } } });
close(E.debuffValues(rmS, { boss: true }).strip, E.skillValue("full_strip", "strip_taken", DB.K.MAX_SKILL_LEVEL), "arrow strip from an autocast Double Strafe");
assert.strictEqual(E.PROC_FX.lg_strip_arrow[0], true, "strip arrow triggers on autocasts");
console.log("engine ok (autocast legends)");
// Autocasts run the skill's own cast (player.gd:4085 -> Skills.cast, tag "proc:<skill>"):
// Ballista as a soul + a Gakkung Bow: the Double Strafe autocast self-bounces 1 + 5 times with no ×1.18 growth (skills.gd:1210, 1223)
const acG = { weapon: { id: "gakkung_bow", slots: 0, refine: 0, cards: [] } };
const acB = { class: "archer", job: "main", reborn: true, level: 100, stats: {}, skills: {}, gear: acG };
const acDs = (b) => E.procs(E.sheet(b), {}).find((p) => p.skill === "double_strafe");
close(acDs({ ...acB, gear: { ...acG, soul: { id: "soul_ballista", slots: 0, refine: 0, cards: [] } } }).perCast / acDs(acB).perCast, 1 + 1 + 5, "ballista autocast: 7 hits per arrow, no growth");
// the job engine counts on autocasts too (job_engines.gd mult, source "skill"): a Blacksmith's card Fire Bolt ×SMITH_POWER
const acC = { armor: { id: "cotton_shirt", slots: 1, refine: 0, cards: ["elder_willow_card"] } };
const acM = E.sheet({ class: "merchant", level: 50, reborn: false, stats: {}, skills: {}, gear: acC }), acS = E.sheet({ class: "merchant", job: "main", level: 50, reborn: false, stats: {}, skills: {}, gear: acC });
const acFb = (sh) => E.procs(sh, {}).find((p) => p.skill === "fire_bolt");
close(acFb(acS).hit / acFb(acM).hit, DB.ENGINES.job_engines.SMITH_POWER * acS.dmgMult / acM.dmgMult, "smith power on autocasts");
// a lone target takes Jupitel's hits, not its count of targets (main.gd:11911)
const acJ = E.procs(E.sheet({ class: "mage", level: 50, reborn: false, stats: {}, skills: {}, gear: { armor: { id: "cotton_shirt", slots: 1, refine: 0, cards: ["rideword_card"] } } }), {}).find((p) => p.skill === "jupitel_thunder");
assert.strictEqual(acJ.count, Math.floor(E.skillValue("jupitel_thunder", "hits", acJ.lv)), "jupitel autocast hits");
console.log("engine ok (autocast cast path)");
// Pact of the Counter (main.gd:8051): 25% of hits taken, max one per HIT_ICD 0.5 s -> 2 hits/s: 0.5 / (1 + 0.5 × 0.5) = 0.4 /s;
// a sure crit of basic_atk × (COUNTER_DMG 2 + counter_dmg 4), source basic
const pcS = E.sheet({ class: "swordsman", level: 50, reborn: false, stats: {}, skills: {}, gear: {}, pacts: ["counter"] });
const pcR = E.damageTable(pcS, {}).find((r) => r.tag === "auto_counter");
close(pcR.dps / pcR.hit, 0.4, "counter rate");
close(pcR.hit, pcS.basicAtk * 6 * pcS.dmgMult * pcS.basicMult * pcS.critDmg * (pcS.ultra ? DB.K.ULTRA_CRIT_BONUS : 1), "counter hit");
close(E.damageTable(pcS, { mvp: true, boss: true }).find((r) => r.tag === "auto_counter").every, (1 + 2 * 0.125 * 0.5) / (2 * 0.125), "half the chance vs an MVP");
console.log("engine ok (auto counter)");
// defence cascade (player.gd:4538-4601): lucky min(0.25, LUK part), then flee min(0.65) of the rest, then block min(0.6) of the rest
const dfS = E.sheet({ class: "swordsman", job: "alt", level: 60, reborn: false, stats: { agi: { bought: 0, run: 40 }, luk: { bought: 0, run: 20 } }, skills: {}, dishes: ["fried_grasshopper", "nine_tail_dish"], gear: { shield: { id: "valkyrja_shield", slots: 0, refine: 5, cards: [] } } });
const dfT = E.damageTable(dfS, {}), dfL = Math.min(0.25, dfS.pdodgeRaw), dfM = (1 - dfL) * Math.min(0.65, dfS.dodgeRaw), dfB = (1 - dfL - dfM) * Math.min(0.6, dfS.blockRaw);
const dfCrit = 1 + dfS.crit * (dfS.critDmg * (dfS.ultra ? DB.K.ULTRA_CRIT_BONUS : 1) - 1);
const dfGh = dfT.find((r) => r.tag === "grasshopper");
close(dfGh.dps / dfGh.hit, 2 * (dfL + dfM + dfB), "grasshopper: dodges + blocks per second");
close(dfGh.hit, dfS.basicAtk * 1.5 * dfS.dmgMult * dfS.basicMult * dfCrit, "grasshopper: basic_atk × 1.5");
const dfAg = dfT.find((r) => r.name === "Aegis burst"); // Valkyrja Shield aegis 8 s: the first hit through after it
close(dfAg.every, 8 + 1 / (2 * (1 - dfL - dfM - dfB)), "aegis every 8 s + wait for a hit");
const dfNt = dfT.find((r) => r.tag === "nine_tail");
close(dfNt.every, 2, "foxfire every 2 s"); close(dfNt.hit, dfS.basicAtk * 1.5 * dfS.dmgMult * dfS.basicMult * dfCrit * E.elementMult("fire", "neutral"), "foxfire basic_atk × 1.5 fire");
console.log("engine ok (defence counters)");
// Morroc toys / Kafra Star (hell_late.gd:1262 abyss rain every TOY_RAIN_EVERY s, U_BASE × TOY_RAIN_DMG, shadow; kafra_walk.gd:309 star)
const tyS = E.sheet({ class: "swordsman", level: 50, reborn: false, stats: {}, skills: {}, gear: {}, toys: { abyss_rain: 2 }, powers: ["kafra_star"] });
const tyR = E.damageTable(tyS, { boss: true }).find((r) => r.tag === "toy_abyss_rain");
close(tyR.every, 4, "abyss rain every 4 s");
const tyK = E.damageTable(tyS, { boss: true }).find((r) => r.tag === "kafra_star");
close(tyK.every, DB.KAFRA_WALK.star_gap, "star hits a boss once per star_gap");
close(tyS.moveCap, DB.K.MOVE_SPEED_MAX * (1 + DB.KAFRA_WALK.star_over), "star raises the move cap");
assert.strictEqual(E.damageTable(tyS, {}).find((r) => r.tag === "kafra_star").dps, null, "star kills a common monster on touch");
console.log("engine ok (run events)");
// Soul Linker talisman (soul_linker.gd:266): cooldowns 1/2/4 s from t = 0 -> a Ka-Kaite at 0, 4, 8, ... (traced by hand: an Estin with
// the chain at step 2 and fresh keeps it, so Eswoo at 4 s still finds Estin 2 s + Esma 4 s); all 1 s -> every second
close(E.talismanRate([1, 1, 1]), 1, "talisman every cast");
close(E.talismanRate([1, 2, 4]), 0.25, "talisman 1/2/4 s");
const kkS = E.sheet({ class: "taekwon", job: "alt", level: 50, reborn: false, stats: {}, skills: { estin: 1, esma: 1, eswoo: 1 }, gear: {} });
assert.ok(kkS.job.id !== "soul_linker" || E.damageTable(kkS, {}).some((r) => r.tag === "ka_kaite"), "soul linker: Ka-Kaite row");
console.log("engine ok (job bars)");
// Dragon Tail (rebel.gd:38-106): Rebellion + Desperado; a normal target blows on every cast (max one per 0.6 s) at damage × 0.4,
// a boss every CRIMSON_BOSS_STACKS (5) casts at × DRAGON_TAIL_BOSS_MULT × 5
const rbB = { class: "gunslinger", job: "main", level: 50, reborn: false, stats: {}, skills: { desperado: 1 }, gear: {} };
const rbS = E.sheet(rbB), rbH = E.skillHit(rbS, "desperado", 1, {}), rbRate = rbH.casts / rbH.cd;
const rbN = E.damageTable(rbS, {}).find((r) => r.tag === "dragon_tail"), rbBoss = E.damageTable(rbS, { boss: true }).find((r) => r.tag === "dragon_tail");
close(rbN.every, 1 / Math.min(rbRate, 1 / 0.6), "dragon tail rate");
close(rbBoss.every, 5 / rbRate, "boss: every 5 casts");
close(rbBoss.hit / rbN.hit, DB.K.DRAGON_TAIL_BOSS_MULT * 5 / DB.K.DRAGON_TAIL_MULT * E.damageTable(rbS, { boss: true }).find((r) => r.name.startsWith("Desperado")).hit / E.damageTable(rbS, {}).find((r) => r.name.startsWith("Desperado")).hit, "boss blast × 2 × 5 / 0.4 (same chain ratio as the skill)");
console.log("engine ok (dragon tail)");
// forge (main.gd:11598-11697): +7 Axe (w1 safe +7), basic hits only at the FORGE_HIT_GAP cap: the first try at +8 after
// ceil((1 + 0.08 × 7) / 0.09) = 18 hits (2.16 s), the next after 19 more (+2.28 s); in 3 s every break is at +7, chance 0.06
const fgSh = { b: { gear: { weapon: { id: "axe", slots: 0, refine: 7, cards: [] } }, skills: {}, powers: [] }, job: { id: "blacksmith" } };
const fg3 = E.forgeBreaks(fgSh, 100, 0, 3), fg2 = E.forgeBreaks(fgSh, 100, 0, 2);
assert.strictEqual(fg2.n, 0, "no try before 2.16 s");
assert.ok(fg3.n > 0 && fg3.n < 0.2, "about 6% break at the first try"); close(fg3.lvSum / fg3.n, 7, "breaks at +7");
console.log("engine ok (forge breaks)");
// Mirror Image EX shadows (main.gd:7004): basic DPS × mult × shadows; Spirit of Sea (doram.gd:528): heal amount × sea_wave as water
const miS = E.sheet({ class: "ninja", job: "main", level: 50, reborn: false, stats: {}, skills: { mirror_image_x: 1 }, gear: {}, engine: { mirrors: 3 } });
const miBa = E.basicAttack(miS, {}), miR = E.damageTable(miS, {}).find((r) => r.tag === "mirror_image_x");
close(miR.dps, miBa.dps * (1 - miBa.comboShare) * E.skillValue("mirror_image_x", "mult", 1) * 3, "mirror shadows");
const swS = E.sheet({ class: "doram", level: 50, reborn: false, stats: {}, skills: { tuna_belly: 1, spirit_of_sea: 1 }, gear: {} });
const swR = E.damageTable(swS, {}).find((r) => r.tag === "spirit_of_sea");
const swAmt = E.skillValue("tuna_belly", "amount", 1) * (1 + swS.maxHp * DB.K.HEAL_HP_PCT) * (1 + (swS.effects.heal_power || 0)) * swS.supportMult;
close(swR.every, E.skillValue("tuna_belly", "cooldown", 1) * swS.cdFor("tuna_belly"), "sea wave on each heal");
close(swR.hit / swAmt, swS.effects.sea_wave * swS.dmgMult * swS.skillMultFor("spirit_of_sea") * E.elementMult("water", "neutral") * (1 + swS.crit * (swS.critDmg * (swS.ultra ? DB.K.ULTRA_CRIT_BONUS : 1) - 1)), "sea wave = healed × sea_wave");
console.log("engine ok (shadows, sea wave)");
// Reflect Shield (player.gd:4610) at danger 16 (Hell 1): cap share 0.5 + 0.5 × 1/15 of max HP × (1 − 0.01 × VIT), hits at the cap
const rfS = E.sheet({ class: "swordsman", job: "alt", level: 80, reborn: false, stats: { vit: { bought: 0, run: 40 } }, skills: { reflect_shield: 5 }, gear: { shield: { id: "guard", slots: 0, refine: 5, cards: [] } } });
const rfR = E.damageTable(rfS, {}).find((r) => r.tag === "reflect_shield");
const rfTop = (0.5 + 0.5 / 15) * (1 - Math.min(0.5, 0.01 * rfS.stats.vit)) * rfS.maxHp;
close(rfR.hit, rfTop * rfS.effects.reflect * rfS.dmgMult * rfS.skillMultFor("reflect_shield") * (1 + rfS.crit * (rfS.critDmg * (rfS.ultra ? DB.K.ULTRA_CRIT_BONUS : 1) - 1)), "reflect at the hit cap");
close(rfR.every, 1 / (2 * (1 - Math.min(0.25, rfS.pdodgeRaw)) * (1 - Math.min(0.65, rfS.dodgeRaw)) * (1 - Math.min(0.6, rfS.blockRaw))), "reflect on hits that get through");
console.log("engine ok (reflect)");
// Nine Tail reflect (player.gd:4755, main.gd:16147): 30% of the damage really taken (cap × (1 − Def cut) × (1 − VIT cut)), fire
const ntS = E.sheet({ class: "swordsman", level: 50, reborn: false, stats: { vit: { bought: 0, run: 20 } }, skills: {}, gear: {}, dishes: ["nine_tail_dish"] });
const ntR = E.damageTable(ntS, {}).find((r) => r.name === "Nine Tail reflect");
const ntTaken = (0.5 + 0.5 / 15) * (1 - Math.min(0.5, 0.01 * ntS.stats.vit)) * ntS.maxHp * (1 - ntS.armor / (ntS.armor + 30)) * (1 - Math.min(0.25, 0.005 * ntS.stats.vit));
close(ntR.hit, ntTaken * 0.3 * E.elementMult("fire", "neutral") * (1 + ntS.crit * (ntS.critDmg * (ntS.ultra ? DB.K.ULTRA_CRIT_BONUS : 1) - 1)), "nine tail reflect");
console.log("engine ok (nine tail reflect)");
// Gospel (player.gd:5483): Lv1 lasts 9 s, a verse at 0.3 s then every 1.5 s = 6 verses, 2 of 8 smite -> 1.5 smites per cast
assert.strictEqual(E.skillHit(E.sheet({ class: "acolyte", job: "main", level: 50, reborn: false, stats: {}, skills: { gospel: 1 }, gear: {} }), "gospel", 1, {}).count, 1.5, "gospel smites");
console.log("engine ok (gospel)");
// Paladin Judgment (paladin.gd:35 CHARGES = 5, :203-226): a charge per block or reflect (one per 0.4 s), Judgment every 5, holy
const pjS = E.sheet({ class: "swordsman", job: "alt", reborn: true, level: 100, stats: {}, skills: { reflect_shield: 5 }, gear: { shield: { id: "guard", slots: 0, refine: 5, cards: [] } } });
const pjL = Math.min(0.25, pjS.pdodgeRaw), pjM = (1 - pjL) * Math.min(0.65, pjS.dodgeRaw), pjB = (1 - pjL - pjM) * Math.min(0.6, pjS.blockRaw);
const pjEv = 2 * (pjB + (1 - pjL - pjM - pjB));
close(E.damageTable(pjS, {}).find((r) => r.name === "Judgment (Paladin)").every, 5 * (1 + pjEv * 0.4) / pjEv, "judgment every 5 charges");
console.log("engine ok (judgment)");
// Tarot of Fate (encore.gd:141-266): weights 22/22/16/20/14/6; per draw (no Wheel, 94) Tower ×5 22, Temperance ×0.5 16, Devil ×2 shadow 20;
// the Wheel (6/100) draws two -> × (0.94 + 0.12); one card per Bis
const taS = E.sheet({ class: "archer", job: "alt", reborn: true, level: 100, stats: {}, skills: { dissonance_x: 1 }, gear: {}, songs: true });
const taR = E.damageTable(taS, {}).find((r) => r.name.startsWith("Tarot of Fate"));
const taEl = taS.elementOf(DB.SKILLS.dissonance_x), taBase = E.skillValue("dissonance_x", "damage", 1) * (1 + (taS.effects.song_dmg || 0));
const taK = (el) => taS.dmgMult * taS.skillMultFor("dissonance_x") * E.jobMult(taS, "dissonance_x", "skill", {}).m * E.elementMult(el, "neutral") * (1 + taS.crit * (taS.critDmg * (taS.ultra ? DB.K.ULTRA_CRIT_BONUS : 1) - 1));
close(taR.hit, (22 * 5 * taK(taEl) + 16 * 0.5 * taK(taEl) + 20 * 2 * taK("shadow")) * taBase / 94 * 1.06, "tarot expected card");
console.log("engine ok (tarot)");
// Poise (stagger.gd:305): bar 40, break -> stun min(2.5 × (1 + status_time), 4) + wing_stun, LOCK 5 s, bar × max(1.2, 1.5 − stagger_grow);
// Wrath of Thor (stagger.gd:110): each break strikes your DPS × thor_bolt s × min(3, 1 + thor_storm × n), source poison
const poG = (id, slot) => ({ [slot]: { id, slots: 0, refine: 0, cards: [] } });
const poS = E.sheet({ class: "mage", level: 60, reborn: false, stats: { int: { bought: 0, run: 40 } }, skills: { frost_diver: 5, cold_bolt: 5 }, gear: { ...poG("executioner_gloves", "acc1"), ...poG("punishment_shoes", "shoes") }, engine: { fight_time: 120 } });
const poF = E.poiseFill(poS, { boss: true }), poBr = E.poiseBreaks(poS, { boss: true }, 120);
const poStun = Math.min(2.5 * (1 + (poS.effects.status_time || 0)), 4) + (poS.effects.wing_stun || 0), poGrow = Math.max(1.2, 1.5 - poS.effects.stagger_grow);
close(poBr[0], 40 / poF, "first break"); close(poBr[1], 40 / poF + poStun + 5 + 40 * poGrow / poF, "second break");
console.log("engine ok (poise, thor)");
// v("damage") steps (skills.gd:125-170, :879 _zeny_mult, player.gd:5761 song_power, skills.gd:81 arrow_mult)
const vStep = (o) => E.skillHit(E.sheet({ level: 50, reborn: false, stats: {}, gear: {}, ...o }), o.id, o.lv || 1, {}).base;
close(vStep({ class: "ninja", skills: { flaming_petals: 1 }, id: "flaming_petals", engine: { charms: 3 } }) / vStep({ class: "ninja", skills: { flaming_petals: 1 }, id: "flaming_petals" }), 1 + 0.1 * 3, "charms × (1 + 0.1 × 3)");
close(vStep({ class: "merchant", job: "main", skills: { cart_termination: 1 }, id: "cart_termination", run_zeny: 8000 }) / vStep({ class: "merchant", job: "main", skills: { cart_termination: 1 }, id: "cart_termination", run_zeny: 0 }), 1 + Math.min(2, 8000 / 4000), "zeny power");
close(vStep({ class: "merchant", skills: { mammonite: 1 }, id: "mammonite", level: 1 }) / vStep({ class: "merchant", skills: { mammonite: 1 }, id: "mammonite", level: 30 }), 2, "Mammonite early: ×2 at Lv1, ×1 from Lv30");
close(vStep({ class: "merchant", level: 50, skills: { mammonite_x: 1 }, id: "mammonite_x", bank: 100000 }) / vStep({ class: "merchant", level: 50, skills: { mammonite_x: 1 }, id: "mammonite_x", bank: 0 }), 1 + Math.min(2, 0.5 * 1), "bank power: 10× the base -> +50%");
close(vStep({ class: "archer", job: "alt", skills: { dissonance: 1 }, id: "dissonance", engine: { songs_n: 3 } }) / vStep({ class: "archer", job: "alt", skills: { dissonance: 1 }, id: "dissonance", engine: { songs_n: 1 } }), 1 + 0.4 * 2, "chorus +40% per other song");
const amB = (ammo, endow) => vStep({ class: "archer", skills: { double_strafe: 1 }, id: "double_strafe", ammo, gear: { weapon: { id: "bow", slots: 0, refine: 0, cards: [], endow } } });
close(amB("fire_arrow", "fire") / amB("fire_arrow", ""), 1.25, "ammo matching the weapon element ×1.25");
const rcB = (plag) => vStep({ class: "thief", job: "alt", skills: { fire_bolt: 1 }, plagiarized: plag, id: "fire_bolt" });
close(rcB(["fire_bolt"]) / rcB([]), 1 + DB.K.ROGUE_COPY_DMG, "rogue copy");
console.log("engine ok (skill value steps)");
// basic DoTs on the pooled swing (main.gd:7610, dots.gd:27, player.gd:3871): bleed store × (perSwing / per) × n^0.75 / n;
// poison_hit: one dose per swing, stacks min(cap, doses) averaged over the 0.5 s ticks of fight_time
const bdB = { class: "swordsman", level: 50, reborn: false, stats: { agi: { bought: 0, run: 60 } }, skills: {}, gear: { acc1: { id: "diabolus_ring", slots: 0, refine: 0, cards: [] } }, pacts: ["blood", "venom"] };
const bdS = E.sheet(bdB), bdBa = E.basicAttack(bdS, {}), bdN = Math.ceil(bdBa.hits) + bdBa.extra + bdBa.dbl;
const bdPer = E.dots(bdS, null, 0, {}).find((d) => d.kind === "Bleed"), bdRow = E.damageTable(bdS, {}).find((r) => r.name === "Bleed from basic attack");
close(bdRow.hit, bdPer.total * (bdBa.perSwing / bdBa.per) * Math.pow(bdN, 0.75) / bdN, "bleed on the pooled swing");
const pdCap = E.dots(bdS, null, 0, {}).find((d) => d.kind === "Poison").total, pdRow = E.damageTable(bdS, {}).find((r) => r.name === "Poison from basic attack");
const pdG = DB.K.POISON_GROWTH + (bdS.effects.poison_growth || 0), pdTop = DB.K.POISON_GROW_MAX * (1 + DB.K.POISON_GROW_PER_CAP * (bdS.effects.poison_cap || 0));
const pdCapN = Math.round(DB.K.POISON_MAX_STACKS * (1 + (bdS.effects.poison_cap || 0))), pdK = (s) => Math.min(pdTop, Math.pow(pdG, s - 1));
let pdAvg = 0; for (let i = 1; i <= 60; i++) pdAvg += pdK(Math.max(1, Math.min(pdCapN, Math.floor(bdBa.swingsPerSec * i * 0.5))));
close(pdRow.dps / pdCap, pdAvg / 60 / pdK(pdCapN), "poison stacks build up over 30 s");
console.log("engine ok (basic dots)");
// homunculi (homunculus.gd:110-160): Filir 3 hits of dmg 0.5 per attack, Lif one of 0.5 -> ×3 the hit; a Creator keeps two
const hmB = { class: "merchant", job: "alt", reborn: true, level: 100, stats: {}, skills: { call_homunculus: 1 }, gear: {}, homunculus: "homun_filir", homun_extra: ["homun_lif"] };
const hmS = E.sheet(hmB), hmR = E.summons(hmS, {}).filter((r) => r.name.startsWith("Homunculus"));
assert.strictEqual(hmR.length, hmS.homunCap >= 2 ? 2 : 1, "one row per homunculus up to homun_cap");
if (hmR.length === 2) close(hmR[0].hit / hmR[1].hit, 3, "Filir 3 hits vs Lif 1 (same dmg 0.5)");
console.log("engine ok (homunculi)");
// MVP pet strikes (main.gd:16549): `count` different monsters, one strike on a lone target; dmg × MVP_PET_DMG × (1 + MVP_PET_LEVEL_DMG × (lv − 1))
const ptS = E.sheet({ class: "mage", level: 50, reborn: false, stats: { int: { bought: 0, run: 30 } }, skills: {}, gear: {}, pet: "moonlight" });
const ptR = E.summons(ptS, {}).find((r) => r.name.startsWith("Pet "));
const ptMult = Math.max(ptS.skillBase + DB.K.INT_SKILL_DMG * ptS.stats.str, ptS.skillBase + DB.K.INT_SKILL_DMG * ptS.stats.int) * ptS.skillAmp;
const ptEl = E.elementMult(DB.PETS.moonlight.skill.element || "neutral", "neutral");
close(ptR.dps * ptR.every, 130 * DB.K.MVP_PET_DMG * (1 + DB.K.MVP_PET_LEVEL_DMG * 49) * ptS.dmgMult * ptMult * ptEl * (1 + ptS.crit * (ptS.critDmg * (ptS.ultra ? DB.K.ULTRA_CRIT_BONUS : 1) - 1)), "one strike on a lone target");
console.log("engine ok (pets)");
// Temper (main.gd:6603): a Blacksmith's neutral basic / skill hits take the temper element while temper_<el> lasts; autocasts do not
const tpB = { class: "merchant", job: "main", level: 50, reborn: false, stats: {}, skills: {}, gear: { weapon: { id: "axe", slots: 0, refine: 0, cards: [] } } };
const tpBa = (p) => E.basicAttack(E.sheet({ ...tpB, powers: p }), { element: "earth" }).per;
close(tpBa(["temper_fire"]) / tpBa([]), E.elementMult("fire", "earth") / E.elementMult("neutral", "earth"), "temper fire on basic hits");
console.log("engine ok (temper)");
// Steel Body (skills.gd:464, player.gd:4241): proc kinds × (1 + proc_power × buff_boost) while it lasts
const sbB = { class: "acolyte", job: "alt", level: 50, reborn: false, stats: {}, skills: { steel_body: 1 }, gear: { armor: { id: "cotton_shirt", slots: 1, refine: 0, cards: ["elder_willow_card"] } } };
const sbP = (p) => E.procs(E.sheet({ ...sbB, powers: p }), {}).find((x) => x.skill === "fire_bolt").hit;
close(sbP(["steel_body"]) / sbP([]), 1 + 0.05, "steel body proc power");
console.log("engine ok (steel body)");
// kills per second (run state): Megingjard Thor stacks (player.gd:5426, main.gd:6888) at 20 kills/s climb to 40 in ~2 s ->
// average over 30 s ≈ (2 × 20 + 28 × 40) / 30 = 38.7; Bone Helm skeletons alive = min(8, kills/s × u_bone × 40 s)
const kpB = (kps, slot, id) => E.sheet({ class: "swordsman", level: 50, reborn: false, stats: {}, skills: { bash: 1 }, gear: { [slot]: { id, slots: 0, refine: 0, cards: [] } }, engine: { kills_per_sec: kps } });
const kpRatio = E.skillHit(kpB(20, "acc1", "megingjard"), "bash", 1, {}).normal / E.skillHit(kpB(0, "acc1", "megingjard"), "bash", 1, {}).normal;
assert.ok(Math.abs((kpRatio - 1) / DB.K.THOR_STACK - 38.7) < 1, "thor stacks ≈ 38.7: " + (kpRatio - 1) / DB.K.THOR_STACK);
const kpBone = E.summons(kpB(1, "head", "bone_helm"), {}).find((r) => r.name.startsWith("Bone Helm"));
const kpBoneS = kpB(1, "head", "bone_helm");
assert.ok(kpBone.name.includes("×" + Math.min(8, 1 * kpBoneS.effects.u_bone * 40).toFixed(1)), "skeletons alive");
// Bone Helm bone_hp (uniques.gd:538): 1 kill/s × 0.08 rise × 40 s = 3.2 skeletons, one bite per 0.6 s × share, over 15 s (half of 30)
// -> bites = 3.2 / (0.6 × share) × 15, max HP × (1 + 0.15 ln(1 + bites / 50)) before regen / feathers
const kpBone0 = E.sheet({ ...kpBoneS.b, engine: { kills_per_sec: 0 } });
const boneBites = Math.min(8, kpBoneS.effects.u_bone * 40) / (0.6 * E.summonPace(kpBoneS).share) * 15;
close(kpBoneS.maxHp / kpBone0.maxHp, 1 + 0.15 * Math.log(1 + boneBites / 50), "bone helm hp from bites");
console.log("engine ok (kills)");
// drop share in a square (dropHits): a circle of r = h covers π/4; r = 1.2 h covers (π r² − 4 (r² acos(h/r) − h √(r² − h²))) / 4h²; r ≥ h√2 all
close(E.dropHits(1, 1, 1).count, Math.PI / 4, "circle inside");
close(E.dropHits(1, 1, 1.2).count, (Math.PI * 1.44 - 4 * (1.44 * Math.acos(1 / 1.2) - Math.sqrt(1.44 - 1))) / 4, "circle past the sides");
close(E.dropHits(1, 1, 1.5).count, 1, "circle covers the square");
console.log("engine ok (square share)");
// Bunny Charm cap per cast: E[min(4, Bin(5, 0.24))] = Σ min(4, k) C(5,k) 0.24^k 0.76^(5−k)
let bmE = 0; for (let k = 0; k <= 5; k++) { const c = [1, 5, 10, 10, 5, 1][k]; bmE += Math.min(4, k) * c * Math.pow(0.24, k) * Math.pow(0.76, 5 - k); }
close(E.binomMinMean(5, 0.24, 4), bmE, "binomial capped mean");
console.log("engine ok (binomial)");
// Immortal Stew (player.gd:5379): +1 max HP per kill up to 2000; at 2 kills/s over 30 s the sheet counts the 30 kills of half the fight;
// Out of Luck rank 2 (oath val 0): no Perfect Dodge, Flee × (1 − 0.5); Emperium × emp_mult on every hit
const rsB2 = { class: "swordsman", level: 50, reborn: false, stats: { luk: { bought: 0, run: 20 } }, skills: { bash: 1 }, gear: {}, engine: { kills_per_sec: 2, fight_time: 30 } };
const rs0 = E.sheet(rsB2), rsStew = E.sheet({ ...rsB2, dishes: ["immortal_stew"] });
close(rsStew.maxHp / rs0.maxHp, (rs0.maxHp + 30 * (1 + (rs0.mods.max_hp_pct || 0) + DB.K.VIT_HP_PCT * rs0.stats.vit) * (1 + (rs0.mods.grade_hp || 0))) / rs0.maxHp, "stew +30 flat HP");
const rsLuck = E.sheet({ ...rsB2, oath_unlucky: 2 });
close(rsLuck.pdodgeRaw, 0, "no perfect dodge"); close(rsLuck.dodgeRaw, rs0.dodgeRaw * 0.5, "flee halved");
close(E.skillHit(E.sheet({ ...rsB2, powers: ["kafra_emperium"] }), "bash", 1, {}).normal / E.skillHit(rs0, "bash", 1, {}).normal, DB.KAFRA_WALK.emp_mult, "emperium");
console.log("engine ok (run state 2)");
// party buffs (player.gd:1772, skills.gd:1669): an ally's Blessing Lv5 at power 1 adds its stats unless you have it at Lv5+;
// Ring of Nibelungen × ENS_NIBEL_SKILL on skill hits (encore.gd:578)
const pbB = { class: "mage", level: 50, reborn: false, stats: {}, skills: { fire_bolt: 1 }, gear: {} };
const pbS = E.sheet({ ...pbB, party_buffs: { blessing: { level: 5 } } }), pb0 = E.sheet(pbB);
for (const k of DB.SKILLS.blessing.bonus) close((pbS.mods[k] || 0) + (pbS.effects[k] || 0) - (pb0.mods[k] || 0) - (pb0.effects[k] || 0), E.skillValue("blessing", k, 5) * (DB.PARTY_BUFFS.blessing ?? 1), "party blessing " + k);
close(E.skillHit(E.sheet({ ...pbB, party_buffs: { ens_nibelungen: { level: 1 } } }), "fire_bolt", 1, {}).normal / E.skillHit(pb0, "fire_bolt", 1, {}).normal, DB.K.ENS_NIBEL_SKILL, "nibelungen");
console.log("engine ok (party buffs)");
// measured interactions (tools/relations.js -> builder/relations.js), each code read off the game code by hand; targets = normal, MVP boss, undead with ailments
// Fire Bolt: vs_boss only on bosses / elites (main.gd:6604 tmBoss), skill_dmg on every skill hit, basic_dmg only basic_mult (player.gd:2028),
// haste = the same hit more often (the hit too where Dragonology turns haste overflow into damage, player.gd skill amp); Quadrille smite: Pact of Solitude through its crit per free slot (player.gd:2029 basic part is basic attack only);
// Murasame (skills.gd:1267): Mirror Image shadows throw the Huuma autocast too, the same hit more often
{
  const relCtx = { window: {} };
  require("vm").runInNewContext(fs.readFileSync(path.join(__dirname, "../builder/relations.js"), "utf8"), relCtx);
  const RS = relCtx.window.RELATIONS.sources, fb = RS["Skill|fire_bolt"].fx, smite = RS["Unique / legendary|Quadrille: Heal smite"].fx;
  const flat = (c) => (typeof c === "string" ? [c] : Object.keys(c).filter((x) => x !== "000"));
  assert.deepStrictEqual(flat(fb["key:vs_boss"]), ["0+0"], "vs_boss only vs the boss");
  assert.deepStrictEqual(flat(fb["key:skill_dmg"]), ["+++"], "skill_dmg on Fire Bolt");
  assert.ok(!fb["key:basic_dmg"], "basic_dmg not on Fire Bolt");
  assert.ok(flat(fb["key:haste"]).includes("rrr"), "cooldown: same hit more often"); // Dragonology turns haste past the cap into damage: + in that build
  assert.deepStrictEqual(flat(smite["pact:solitude"]), ["+++"], "Solitude on the smite");
  assert.deepStrictEqual(flat(smite["key:crit"]), ["+++"], "crit on the smite");
  assert.ok(!smite["key:basic_dmg"], "Solitude's basic damage part not on the smite");
  const huuma = Object.entries(RS).find(([k]) => k.includes("Huuma Giant Wheel → Throw Huuma Shuriken"))[1].fx;
  assert.ok(flat(huuma["key:lg_mirror"]).includes("rrr"), "Murasame shadows on the Huuma autocast");
}
console.log("engine ok (relations)");

// 0.2.15 (worked out from src/0.2.15): Lord Knight with Gigantic Lance +10, Spear Mastery 5, Aura Blade 5, 3 spear stacks
// spear_conc 0.02 + 0.006 × 4 = 0.044 → ×(1 + 0.044 × 3) on every own skill; spear_stack 0.06 + 0.02 × 4 = 0.14 → ×1.42 on lance skills
// (lord_knight.gd:645); aura_blade 0.2 + 0.05 × 4 = 0.4 → ×(1 + 0.4 × 0.5) on non-lance attack skills (:660); Spiral Pierce
// × (1 + 0.06 × 10) × (1 + 0.5) = 2.4 (player.gd:2877)
{
  const lk = E.sheet({ class: "swordsman", job: "main", reborn: true, level: 200, stats: {}, skills: { spear_mastery: 5, aura_blade: 5, spiral_pierce: 5, bowling_bash: 5 },
    gear: { weapon: { id: "gigantic_lance", slots: 0, refine: 10, cards: [] } }, engine: { spear: 3 } });
  const st = (id, re) => (E.skillHit(lk, id, 5, {}).steps.find(([l]) => re.test(l)) || [0, 1])[1];
  close(st("spiral_pierce", /^Spiral power/), 1.6 * 1.5, "spiral power");
  close(st("spiral_pierce", /^Spear concentration/), 1.132, "spear concentration");
  close(st("spiral_pierce", /^Spear stacks/), 1.42, "spear stacks on a lance skill");
  close(st("spiral_pierce", /^Aura Blade/), 1, "no Aura Blade share on a lance skill");
  close(st("bowling_bash", /^Spear concentration/), 1.132, "concentration on a non-lance skill");
  close(st("bowling_bash", /^Spear stacks/), 1, "no stacks on a non-lance skill");
  close(st("bowling_bash", /^Aura Blade/), 1.2, "Aura Blade half on a non-lance skill");
}
// Paladin v2 (paladin.gd:89, :119): Grand Cross takes the higher of INT / STR at 0.5, so INT 99 and STR 99 builds tie; Holy Cross EX
// leaves the mark ×(1 + 0.5) on Grand Cross; Provoke Lv5 vuln 0.06 + 0.01 × 4 = 0.10 (skills.gd:486)
{
  const pal = (o) => E.sheet({ class: "swordsman", job: "alt", reborn: true, level: 200, skills: { grand_cross: 5, holy_cross_x: 1, auto_guard: 5, provoke: 5 }, gear: {}, ...o });
  const pi = pal({ stats: { int: { bought: 99 } } }), ps = pal({ stats: { str: { bought: 99 } } });
  assert.ok(pi.stats.int > pi.stats.str && ps.stats.str > ps.stats.int, "the stat inputs apply");
  assert.strictEqual(pi.job.id, "paladin");
  // Paladin: (skill_base + 0.5 × 0.15 × the higher of INT / STR) × amp + HP part; the HP part is equal, so the gap is the base + the stat
  close(pi.skillMultFor("grand_cross") - ps.skillMultFor("grand_cross"), (pi.skillBase - ps.skillBase) + 0.5 * DB.K.INT_SKILL_DMG * (pi.stats.int - ps.stats.str), "v2 weights: INT counts for a Paladin");
  // a Crusader keeps the tooltip weights (STR ×0.5 + HP): its INT build counts only its own STR
  const cr = (o) => E.sheet({ class: "swordsman", job: "alt", reborn: false, level: 99, skills: { grand_cross: 5 }, gear: {}, ...o });
  const ci = cr({ stats: { int: { bought: 99 } } }), cs = cr({ stats: { str: { bought: 99 } } });
  assert.strictEqual(ci.job.id, "crusader");
  close(ci.skillMultFor("grand_cross") - cs.skillMultFor("grand_cross"), (ci.skillBase - cs.skillBase) + 0.5 * DB.K.INT_SKILL_DMG * (ci.stats.str - cs.stats.str), "Crusader: INT does not count");
  const gm = E.skillHit(pal({ stats: {}, engine: { cross_mark: true } }), "grand_cross", 5, {}).steps.find(([l]) => l.startsWith("Holy Cross mark"));
  close(gm[1], 1.5, "Holy Cross EX mark on Grand Cross");
  close(E.debuffValues(pal({ stats: {} }), {}).provoke, 0.1, "provoke vuln Lv5");
}
// Martyr's Reckoning (main.gd:6644, skills.gd:509, paladin.gd:124): basic = max(basic_atk, max HP × (0.08 + 0.02 × 4)) × (1 + 0.015 Def) × 2
{
  const mb = { class: "swordsman", job: "alt", reborn: true, level: 200, stats: { vit: { bought: 99 } }, skills: { martyrs_reckoning: 5 }, gear: {} };
  const m0 = E.sheet(mb), m1 = E.sheet({ ...mb, powers: ["martyr"] });
  const want = Math.max(m1.basicAtk, m1.maxHp * 0.16) / m1.basicAtk * (1 + 0.015 * m1.armor) * 2;
  close(E.basicAttack(m1, {}).per / E.basicAttack(m0, {}).per, want, "martyr basic");
}
// Muramasa (lord_knight.gd:401-479): a riposte every 2 parries and a crimson cut of 2 × the riposte, as often
{
  const mu = E.sheet({ class: "swordsman", job: "main", reborn: true, level: 200, stats: {}, skills: {}, gear: { weapon: { id: "muramasa", slots: 0, refine: 0, cards: [] } } });
  const rows = E.damageTable(mu, {}), rip = rows.find((r) => r.name === "Riposte (Parrying)"), cut = rows.find((r) => r.name === "Muramasa: crimson cut");
  close(cut.hit / rip.hit, 2, "crimson cut ×2");
  close(cut.every, rip.every, "a cut with each riposte");
}
// stance kicks (player.gd:3805, :4966): per basic hit the owned kicks in a random order, the first to pass fires; one per beat + rest
// (0.16 + 0.15 s). Tornado Kick Lv5 0.4 + 0.05 × 4 = 0.6, Heel Drop Lv5 0.32 + 0.04 × 4 = 0.48: Tornado first = ½·0.6 + ½·0.52·0.6 = 0.456,
// any = 1 − 0.4 × 0.52 = 0.792; a kick's rate = perSec(checks × any, 0.31) × share / any
{
  const tk = E.sheet({ class: "taekwon", reborn: true, level: 200, stats: {}, skills: { tornado_kick: 5, heel_drop: 5 }, gear: {} });
  const checks = E.basicAttack(tk, {}).procChecksPerSec, ev = (r) => r / (1 + r * 0.31);
  close(1 / E.skillHit(tk, "tornado_kick", 5, {}).cd, ev(checks * 0.792) * 0.456 / 0.792, "tornado kick rate");
  close(1 / E.skillHit(tk, "heel_drop", 5, {}).cd, ev(checks * 0.792) * 0.336 / 0.792, "heel drop rate");
  const over = E.skillHit(E.sheet({ class: "taekwon", reborn: true, level: 200, stats: {}, skills: { tornado_kick: 5 }, gear: {}, extra: { stance: 0.6 } }), "tornado_kick", 5, {});
  close(over.steps.find(([l]) => l.startsWith("Stance chance over")).at(1), 1.2, "Kihop: 0.6 + 0.6 − 1 over 100%");
}
// a tempered weapon with an element of its own hits in the tempered element (player.gd:3356): Blacksmith, Tomahawk (wind), temper_water
assert.strictEqual(E.sheet({ class: "merchant", job: "main", reborn: true, level: 200, stats: {}, skills: {}, gear: { weapon: { id: "tomahawk", slots: 0, refine: 0, cards: [] } }, powers: ["temper_water"] }).basicEl, "water", "tempered Tomahawk");
// Paladin v2 block reflect (paladin.gd:145): a blocked hit sends back 0.5 × what a hit that gets through does
{
  const rr = E.damageTable(E.sheet({ class: "swordsman", job: "alt", reborn: true, level: 200, stats: {}, skills: { reflect_shield: 5, auto_guard: 5 }, gear: { shield: { id: "royal_guard_shield", slots: 0, refine: 0, cards: [] } } }), {});
  close(rr.find((r) => r.name === "Reflect Shield (blocked hits)").hit / rr.find((r) => r.name === "Reflect Shield").hit, 0.5, "block reflect half");
}
// Quadrille smite by a card Heal (skills.gd:634-648), not owned: kind = proc_kind_mult; on attack (Mastering) and when hit (Vitata) are
// separate rows; Overload ×(1 + 0.9) on both; Retaliation only on the when-hit one, through hp_root: (1 + √HP × 0.06) / (1 + √HP × root)
{
  const qb = { class: "acolyte", job: "main", reborn: true, level: 200, stats: {}, skills: {}, gear: { weapon: { id: "quadrille", slots: 0, refine: 0, cards: [] } }, album: ["mastering_card", "vitata_card"] };
  const sm = (o) => { const r = E.damageTable(E.sheet({ ...qb, ...o }), {}); return [/Mastering Card → Quadrille smite/, /Vitata Card → Quadrille smite/].map((re) => r.find((x) => re.test(x.name)).hit); };
  const [a0, h0] = sm({}), [a1, h1] = sm({ pacts: ["overload"] }), [a2, h2] = sm({ pacts: ["retaliation"] });
  close(a1 / a0, 1.9, "overload on the on-attack smite");
  close(h1 / h0, 1.9, "overload on the when-hit smite");
  close(a2 / a0, 1, "retaliation not on the on-attack smite");
  const hp = E.sheet({ ...qb, pacts: ["retaliation"] }).maxHp;
  close(h2 / h0, (1 + Math.sqrt(hp) * DB.PACTS.retaliation.retaliate.hp_root) / (1 + Math.sqrt(hp) * DB.K.PROC_HIT_HP_ROOT), "retaliation hp_root on the when-hit smite");
}
// Gigantic Lance is a spear flagged two_hand (game_data.gd:7517): positive mods ×(1 + TWO_HANDED_BONUS) (equipment.gd:593), no shield
assert.ok(E.twoHanded("gigantic_lance") && !E.twoHanded("pike"), "two_hand flag");
close(E.itemMods({ id: "gigantic_lance", slots: 0, refine: 0, cards: [] }).dmg, 0.2 * (1 + DB.K.TWO_HANDED_BONUS), "two-handed bonus on Gigantic Lance");
// Edge (lord_knight.gd:401-433): any job that parries banks Edge, the Riposte is × (1 + 0.1 × Edge); cap 15 with Muramasa, else 10
{
  const kb = (w, edge, skills) => ({ class: "swordsman", job: "main", reborn: false, level: 99, stats: {}, skills, gear: { weapon: { id: w, slots: 0, refine: 0, cards: [] } }, engine: { edge } });
  const rip = (b) => E.damageTable(E.sheet(b), {}).find((r) => r.name === "Riposte (Parrying)").hit;
  assert.strictEqual(E.sheet(kb("muramasa", 0, {})).job.id, "knight");
  close(rip(kb("muramasa", 15, {})) / rip(kb("muramasa", 0, {})), 2.5, "Knight with Muramasa: 15 Edge");
  close(rip(kb("muramasa", 20, {})) / rip(kb("muramasa", 0, {})), 2.5, "Edge capped at 15");
  close(rip(kb("two_handed_sword", 15, { parrying: 5 })) / rip(kb("two_handed_sword", 0, { parrying: 5 })), 2, "no Muramasa: Edge cap 10");
}
// a stat given as a plain number counts as bought points (not 0)
assert.strictEqual(E.sheet({ class: "mage", level: 50, stats: { int: 40 }, skills: {}, gear: {} }).stats.int, E.sheet({ class: "mage", level: 50, stats: { int: { bought: 40 } }, skills: {}, gear: {} }).stats.int, "plain stat number");
// Super Novice pool (game_data.gd:1126 SN_CLASSES, 1161 sn_pool): first-class skills only, Heal (Acolyte) and Bash (Swordsman) in, Grand Cross out
assert.ok(E.snPool(false).includes("heal") && E.snPool(false).includes("bash") && !E.snPool(false).includes("grand_cross"), "sn_pool");
// 0.2.15: vs_undead is in again (main.gd:6628): a DoT is built from the hit with the target chain divided out (main.gd:7002) and
// its ticks (source poison) skip vs_undead (main.gd:6626), so vs_undead no longer changes a burn on an undead target
{
  const vb = { class: "swordsman", level: 60, reborn: false, stats: {}, skills: { magnum_break: 5 }, gear: {} }, ut = { element: "undead" };
  const burn = (b) => E.dots(E.sheet(b), "magnum_break", 5, ut).find((x) => x.kind === "Burn").total;
  close(burn({ ...vb, extra: { vs_undead: 0.5 } }) / burn(vb), 1, "vs_undead not in an undead burn");
}
// every unique / legendary effect of an item says whether an autocast reaches it (PROC_FX) and what the code ties it to
// (the item's lg_skill or EFFECT_SOURCE): a new effect from a patch must not show "not listed"
for (const [id, d] of Object.entries(DB.ITEMS)) for (const k of Object.keys(d.effects || {})) {
  if (!/^(u|lg)_/.test(k) || d.soul_of) continue;
  assert.ok(E.PROC_FX[k], "PROC_FX has " + k);
  assert.ok(d.lg_skill || E.EFFECT_SOURCE[k], "a source for " + k + " (" + id + ")");
}
// horde mode (manual crowd): circle-circle share; inside a group a disk of R covers R² / G²; at the edge two unit disks 1 apart
// share (2π/3 − √3/2) / π = 0.391
close(E.lensShare(1, 2, 0), 0.25, "inside share");
close(E.lensShare(1, 1, 1), (2 * Math.PI / 3 - Math.sqrt(3) / 2) / Math.PI, "edge lens share");
{
  // Magnum Break (aoe_self, skills.gd:1104): radius range × area_mult around you, 8 monsters packed: G = 0.5 √(8 / 0.9)
  const mb = { class: "swordsman", level: 60, reborn: false, stats: {}, skills: { magnum_break: 5 }, gear: {}, engine: { crowd_n: 8 } };
  const sh = E.sheet(mb), row = E.damageTable(sh, {}).find((r) => r.id === "magnum_break"), G = 0.5 * Math.sqrt(8 / 0.9), R = E.skillValue("magnum_break", "range", 5) * sh.areaMult;
  close(row.crowd, Math.max(1, 8 * Math.min(1, (R * R) / (G * G))), "Magnum Break hits in a crowd of 8");
  close(row.crowdDps, row.dps * row.crowd, "crowd DPS");
  // Double Strafe hitscan: pierce 1 = one bounce to another monster (main.gd:12895) → ×2
  const ds = E.damageTable(E.sheet({ class: "archer", level: 60, reborn: false, stats: {}, skills: { double_strafe: 5 }, gear: {}, engine: { crowd_n: 8 } }), {}).find((r) => r.id === "double_strafe");
  close(ds.crowd, 1 + Math.min(E.skillValue("double_strafe", "pierce", 5), 7), "Double Strafe bounces in a crowd");
}
// basic attack cleave (player.gd:3536): a group packed into 0.1 m is inside the sweep: extra = min(cleave targets, n − 1)
{
  const cb = { class: "thief", level: 99, reborn: false, stats: { agi: { bought: 60 } }, skills: {}, gear: {}, engine: { crowd_n: 6, crowd_r: 0.1 } };
  const sh = E.sheet(cb), ba = E.basicAttack(sh, {}), row = E.damageTable(sh, {}).find((r) => r.name === "Basic attack");
  assert.ok(ba.cleaveN > 0, "this build cleaves");
  close(row.crowd, (ba.perSwing * ba.crit + Math.min(ba.cleaveN, 5) * ba.cleavePer) / (ba.perSwing * ba.crit), "basic attack cleave in a crowd");
}
// Moonlight Dagger moonbeam (uniques.gd:79): a hitscan with 5 bounces → ×(1 + min(5, n − 1)) in a crowd of 4 = ×4
{
  const md = E.damageTable(E.sheet({ class: "thief", level: 60, reborn: false, stats: {}, skills: {}, gear: { weapon: { id: "moonlight_dagger", slots: 0, refine: 0, cards: [] } }, engine: { crowd_n: 4 } }), {}).find((r) => r.name.startsWith("Moonlight Dagger"));
  close(md.crowd, 4, "moonbeam bounces in a crowd of 4");
}
// damage taken per monster hit (player.gd:4464 _take_damage): cap × spear concentration (1 + 0.03 × stacks) × (1 − Def / (Def + DEF_K))
// × (1 − min(VIT_DMG_CUT_MAX, VIT_DMG_CUT × VIT)) × the share not parried / dodged / blocked
{
  const db = { class: "swordsman", job: "main", reborn: true, level: 200, stats: { vit: { bought: 50 } }, skills: { spear_mastery: 5 }, gear: { weapon: { id: "gigantic_lance", slots: 0, refine: 0, cards: [] } } };
  const sh = E.sheet({ ...db, engine: { spear: 5 } }), d = E.defence(sh, {}), a = sh.armor;
  const want = d.top * (1 + DB.K.SPEAR_CONC_TAKEN * 5) * (1 - Math.max(0, a) / (Math.max(0, a) + DB.K.DEF_K)) * (1 - Math.min(DB.K.VIT_DMG_CUT_MAX, DB.K.VIT_DMG_CUT * sh.stats.vit));
  close(d.perHit, Math.max(1, want) * d.through, "damage taken per hit");
  close(d.hitsToGoDown, sh.maxHp / d.perHit, "hits to go down");
  close(E.defence(E.sheet({ ...db, engine: { spear: 0 } }), {}).perHit / d.perHit, 1 / 1.15, "spear concentration: +3% taken per stack");
}
// what changes a row of the open build (E.whatIf, the relations' measure on one build): Overload ×(1 + 0.9) on a card smite
{
  const wb = { class: "acolyte", job: "main", reborn: true, level: 200, stats: {}, skills: {}, gear: { weapon: { id: "quadrille", slots: 0, refine: 0, cards: [] } }, album: ["mastering_card"] };
  const w = E.whatIf(wb, {}, "Album: Mastering Card → Quadrille smite on Heal Lv5"), ov = w.find((x) => x.id === "pact:overload");
  close(ov.hit, 1.9, "what-if Overload on the card smite");
  assert.ok(!w.some((x) => x.id === "pact:devotion"), "Devotion does nothing on a card smite");
}
// no damage skill type is left without a crowd rule
for (const t of new Set(Object.values(DB.SKILLS).filter((x) => x.damage != null).map((x) => x.type))) assert.ok(E.CROWD_RULES[t], "crowd rule for " + t);
console.log("engine ok (0.2.15)");
