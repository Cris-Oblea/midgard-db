// node tools/sweep.js — runs every class / skill / item / card / pact / dish / pet / power through the engine
// and reports crashes or non-finite numbers. Exit code 1 if anything breaks.
const fs = require("fs"), path = require("path");
const DB = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/db.json"), "utf8"));
const E = require("../builder/engine.js").make(DB);
const bad = []; let n = 0;
const check = (what, fn) => { n++; try { const v = fn(); if (v != null && typeof v === "number" && !isFinite(v)) bad.push(what + ": " + v); } catch (e) { bad.push(what + ": " + e.message); } };
const base = (o) => Object.assign({ class: "mage", job: "", reborn: true, level: 200, stats: {}, skills: {}, gear: {}, album: [], pacts: [], dishes: [], engine: {}, target: {} }, o);
const T = [{}, { boss: true, mvp: true, status: "stun" }, { element: "undead", status: "freeze" }, { status: "sleep", poison_stacks: 10, burning: true }];
for (const [cid, c] of Object.entries(DB.CLASSES)) for (const job of ["", "main", "alt"]) {
  const sk = {};
  const j = { alt: c.job2_alt, main: c.job2 }[job] || null;
  for (const id of [...(c.skills || []), ...(c.passives || []), ...((j || {}).skills || []), ...((j || {}).passives || [])]) if (DB.SKILLS[id]) sk[id] = 5;
  const b = base({ class: cid, job, skills: sk });
  check(`sheet ${cid}/${job}`, () => E.sheet(b).dmgMult);
  let sh; try { sh = E.sheet(b); } catch { continue; }
  for (const t of T) {
    for (const id of Object.keys(sk)) if (DB.SKILLS[id].damage != null) check(`skillHit ${cid}/${job} ${id} ${JSON.stringify(t)}`, () => E.skillHit(sh, id, 5, t).expected);
    check(`basic ${cid}/${job}`, () => E.basicAttack(sh, t).dps);
    check(`procs ${cid}/${job}`, () => E.procs(sh, t).length);
    check(`summons ${cid}/${job}`, () => E.summons(sh, t).length);
    for (const id of Object.keys(sk)) check(`dots ${cid} ${id}`, () => E.dots(sh, id, 5, t).length);
  }
}
for (const [id, d] of Object.entries(DB.ITEMS)) {
  const slot = { acc: "acc1" }[d.slot] || d.slot;
  check(`itemMods ${id}`, () => Object.values(E.itemMods({ id, slots: 3, refine: 10, grade: 4, cards: [] })).reduce((a, v) => a + v, 0));
  check(`sheet with ${id}`, () => E.sheet(base({ class: d.class || "mage", gear: { [slot]: { id, slots: 3, refine: 10, grade: 4, cards: [] } } })).dmgMult);
}
for (const id of Object.keys(DB.CARDS)) check(`album ${id}`, () => E.procs(E.sheet(base({ album: [id] })), {}).length);
for (const id of Object.keys(DB.PACTS)) check(`pact ${id}`, () => E.skillHit(E.sheet(base({ pacts: [id], skills: { fire_bolt: 5 } })), "fire_bolt", 5, {}).expected);
for (const id of Object.keys(DB.RECIPES)) check(`dish ${id}`, () => E.sheet(base({ dishes: [id] })).dmgMult);
for (const id of Object.keys(DB.PETS)) check(`pet ${id}`, () => E.sheet(base({ pet: id })).dmgMult);
for (const t of ["SKILL_POWERS", "LEGEND_POWERS", "PET_POWERS", "POWER_DROPS"]) for (const id of Object.keys(DB[t] || {})) check(`power ${id}`, () => E.sheet(base({ powers: [id] })).dmgMult);
console.log(bad.length ? bad.slice(0, 40).join("\n") + `\n${bad.length} problems` : `sweep ok: ${n} checks, nothing crashed or went non-finite`);
process.exit(bad.length ? 1 : 0);
