// node tools/relations.js — measures, with the engine, what changes each damage source (builder/relations.js, generated).
// For every probe build (each class/job, each item with an effect of its own, each card with a proc) and every stat / effect key of the
// stat dictionary (b.extra = {key: value}, plus every pact and power as a whole), it compares each row of the damage table with and
// without it on three targets (a normal monster, an MVP boss, an undead with ailments). A row whose number moves is "affected".
// A row that only hits with a modifier (a card Heal smites only with Quadrille) becomes a probe of its own (the build plus that
// modifier) and is measured again against every modifier, until no new row appears: every path to a source, not just one.
// --check exits 1 when builder/relations.js was built from other inputs (the gate runs it).
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "builder/relations.js");
const INPUTS = ["data/db.json", "builder/engine.js", "tools/relations.js"];
const TARGETS = [{}, { boss: true, mvp: true }, { element: "undead", poison_stacks: 5, burning: true, bleeding: true }];
const TARGET_NAMES = ["normal monster", "MVP boss", "undead with ailments"];
// run state mid-fight, so every stack- or state-paced effect shows (the builder's per-run inputs; unset ones keep the builder default)
const ENGINE = { kills_per_sec: 2, mirrors: 3, songs_n: 2, bis: true, loot: 10, impulse: 5, edge: 5, resonance: 3, forge: 3, trap: 5, charms: 3,
  tiger: 5, spear: 5, frenzy: true, provoked: true, notes: 5, cross_mark: true, moving: true };

function inputHash() {
  const h = crypto.createHash("sha256");
  for (const f of INPUTS) h.update(fs.readFileSync(path.join(ROOT, f), "utf8").replaceAll("\r\n", "\n")); // the same on a CRLF checkout
  return h.digest("hex").slice(0, 16);
}
// a row's name without its numbers (levels, stack counts), so the same source matches across builds
const NUMBER_WORD = /^\(?[×x]?[\d.]+%?\)?$/;
const stripNumbers = (name) => String(name).split(" ").filter((w) => !NUMBER_WORD.test(w) && !/^Lv\d+$/.test(w)).join(" ");
const rowKey = (r) => r.group + "|" + (r.id || stripNumbers(r.name));
const rowVal = (r) => (r.dps > 0 ? r.dps : num(r.hit));
const ZERO = { v: 0, h: 0 };
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
const baseBuild = (o) => ({ reborn: true, level: 200, stats: {}, gear: {}, album: [], pacts: [], dishes: [], engine: ENGINE, ...o });
const jobsOf = (c) => [["", null], ["main", c.job2], ["alt", c.job2_alt]].filter(([, j], i) => i === 0 || j);
const slotOf = (d) => ({ acc: "acc1" }[d.slot] || d.slot);
const pushTo = (o, k, v) => { if (!o[k]) o[k] = []; o[k].push(v); };

function skillsOf(DB, c, j) { // the class, the job, its rebirth job, the female and dance-book lists
  const t = (j || {}).trans || {}, ids = [c, j || {}, t].flatMap((o) => [...(o.skills || []), ...(o.passives || []), ...(o.skills_f || []), ...(o.skills_dance || [])]);
  return Object.fromEntries(ids.filter((id) => DB.SKILLS[id]).map((id) => [id, 5]));
}
function evolved(DB, sk) { // each skill with an evolution swapped for it (Lv1) plus the passive it needs
  const out = { ...sk };
  for (const id of Object.keys(sk)) {
    const ev = DB.EVOLUTIONS[id];
    if (!ev || !DB.SKILLS[ev.to]) continue;
    delete out[id]; out[ev.to] = 1; out[ev.passive] = 5;
  }
  return out;
}
function classProbes(DB, E) {
  const out = [];
  const weaponFor = (b) => Object.keys(DB.ITEMS).find((id) => { const d = DB.ITEMS[id]; return d.slot === "weapon" && !d.legendary && !d.unique && !d.soul_of && E.canWear(b, id); });
  for (const [cid, c] of Object.entries(DB.CLASSES)) for (const [job, j] of jobsOf(c)) {
    const skills = c.custom ? Object.fromEntries([...E.snPool(false), ...E.snPool(true)].map((id) => [id, 5])) : skillsOf(DB, c, j); // Super Novice: sn_pool
    const b = baseBuild({ class: cid, job, skills }), w = weaponFor(b), label = c.name + (j ? " / " + j.name : "");
    if (w) b.gear = { weapon: { id: w, slots: 0, refine: 0, cards: [] } };
    out.push({ label, b });
    const ev = evolved(DB, b.skills);
    if (Object.keys(ev).some((id) => !b.skills[id])) out.push({ label: label + " (evolved skills)", evolvedOnly: true, b: { ...b, skills: ev } });
  }
  return out;
}
// probes: every class / job (and its evolved skills), then each item with an effect of its own on a class that can wear it, each
// proc card in the album, and each soul whose item has effects, each on every class / job that can use it; an item or card probe keeps only the rows its owner build does not have (its own attacks and procs)
function probes(DB, E) {
  const classes = classProbes(DB, E), owners = classes.filter((p) => !p.evolvedOnly);
  return [...classes, ...itemProbes(DB, E, owners), ...soulProbes(DB, E, owners)];
}
let copyable = null;
const COPYABLE = (DB) => (copyable = copyable || new Set(Object.values(DB.PLAGIARISM).flat())); // skills an MVP lets you copy (Plagiarism)
// an item (or its soul) on a class; plus, when the item changes a skill the class does not learn but can copy with Plagiarism,
// the same build with that skill copied (Merchant + Quadrille + Heal from Angeling)
function withCopy(DB, name, o, sk, from, add) {
  const gear = { ...o.b.gear, ...add }, out = [{ label: name + " (" + o.label + ")", from, own: o, b: { ...o.b, gear } }];
  if (sk && !o.b.skills[sk] && COPYABLE(DB).has(sk)) {
    const own = { b: { ...o.b, skills: { ...o.b.skills, [sk]: 5 }, plagiarized: [sk] } };
    out.push({ label: name + " (" + o.label + ", " + DB.SKILLS[sk].name + " copied)", from, own, b: { ...own.b, gear } });
  }
  return out;
}
function itemProbes(DB, E, owners) {
  const out = [];
  for (const [id, d] of Object.entries(DB.ITEMS)) {
    if (d.soul_of || !(d.legendary || d.unique || d.proc || d.proc_hit)) continue;
    for (const o of owners.filter((p) => E.canWear({ ...p.b, gear: {} }, id))) out.push(...withCopy(DB, d.name, o, d.lg_skill, ["ITEMS", id], { [slotOf(d)]: { id, slots: 0, refine: 0, cards: [] } }));
  }
  for (const [id, c] of Object.entries(DB.CARDS)) if (c.proc || c.proc_hit) for (const o of owners) out.push({ label: c.name + " (" + o.label + ")", from: ["CARDS", id], own: o, b: { ...o.b, album: [id] } });
  return out;
}
function soulProbes(DB, E, owners) {
  const out = [];
  for (const [id, d] of Object.entries(DB.ITEMS)) { // a soul gives its item's effects without the item (equipment.gd:466)
    const u = DB.ITEMS[d.soul_of];
    if (!u || !Object.keys(u.effects || {}).length) continue;
    for (const o of owners.filter((p) => E.soulActive(p.b, { id }))) out.push(...withCopy(DB, d.name, o, u.lg_skill, ["ITEMS", d.soul_of], { soul: { id, slots: 0, refine: 0, cards: [] } }));
  }
  return out;
}
// every modifier: a stat / effect key at the largest value any item, card, pact, food or pet gives (1 when nothing does), every pact and power
const modifiers = (DB, E) => E.modifierSet(false); // one set, in the engine: the builder's "what changes it" uses the same
function table(E, b, t) { // {row key: summed value}, names apart
  const vals = new Map(), names = new Map();
  let rows = [];
  try { const sh = E.sheet(b); rows = [...E.damageTable(sh, t), ...E.defenceMeasures(sh, t)]; } catch { /* a build the engine cannot sheet: no rows */ } // damage rows + defence
  for (const r of rows) { const k = rowKey(r), o = vals.get(k) || ZERO; vals.set(k, { v: o.v + rowVal(r), h: o.h + num(r.hit) }); if (!names.has(k)) names.set(k, r.name); }
  return { vals, names };
}
const same = (a, z) => Math.abs(z - a) <= 1e-6 * Math.max(1, Math.abs(a));
// the change on one target: "+" / "-" the hit itself up / down, "r" / "s" the same hit more / less often, "0" same, "n" a row that was 0 now hits
function sign(a, z) {
  if (same(a.v, z.v) && same(a.h, z.h)) return "0";
  if (!a.v) return "n";
  if (!same(a.h, z.h)) return z.h > a.h ? "+" : "-";
  return z.v > a.v ? "r" : "s";
}
// one probe: the base rows per target, then for each modifier the change per target as a 3-letter code
function runProbe(E, p, mods) {
  const bases = TARGETS.map((t) => table(E, p.b, t)), skip = p.own ? new Set(TARGETS.flatMap((t) => [...table(E, p.own.b, t).vals.keys()])) : new Set();
  const names = {}, rows = {};
  for (const tb of bases) for (const [k, v] of tb.names) if (!skip.has(k) && tb.vals.get(k).v > 0) names[k] = v;
  const keys = Object.keys(names);
  const appear = {}; // rows that only hit with a modifier: {row key: [modifier ids]}
  for (const md of mods) {
    const after = TARGETS.map((t) => table(E, md.apply(p.b), t).vals);
    for (const k of keys) {
      const pairs = TARGETS.map((_, i) => [bases[i].vals.get(k) || ZERO, after[i].get(k) || ZERO]);
      addCode(rows, k, md.id, pairs.map(([a, z]) => sign(a, z)).join(""), pairs.map(([a, z]) => ratio(a, z)));
    }
    for (const k of appeared(after, bases, names, skip)) pushTo(appear, k, md.id);
  }
  for (const k of Object.keys(appear)) appear[k] = [...new Set(appear[k])];
  return { label: p.label, from: p.from, via: p.via, names, rows, appear };
}
function appeared(after, bases, names, skip) {
  const out = new Set();
  for (const a of after) for (const [k, v] of a) if (v.v > 0 && !names[k] && !skip.has(k) && !bases.some((tb) => (tb.vals.get(k) || ZERO).v > 0)) out.add(k);
  return out;
}
function addCode(rows, k, id, code, mag) {
  if (code === "000") return;
  if (!rows[k]) rows[k] = {};
  rows[k][id] = [code, mag];
}
// how much: the hit after / before when the hit moved, else the DPS after / before (the same hit more or less often); null = no change
function ratio(a, z) {
  if (!a.v || sign(a, z) === "0") return null;
  if (!same(a.h, z.h)) return a.h ? round3(z.h / a.h) : null;
  return round3(z.v / a.v);
}
const round3 = (x) => Number(x.toPrecision(3));

function worker() {
  const DB = JSON.parse(fs.readFileSync(path.join(ROOT, "data/db.json"), "utf8")), E = require("../builder/engine.js").make(DB);
  const mods = modifiers(DB, E);
  for (const p of workerData.probes) parentPort.postMessage(runProbe(E, p, mods));
  parentPort.postMessage(null);
}
// one modifier on one source over the builds that have it: a single code when they all agree, else {code: [builds]} ("000" = no change)
function agree(codes, seen) {
  const list = Object.entries(codes), n = list.reduce((a, [, l]) => a + l.length, 0);
  if (list.length === 1 && n === seen.length) return list[0][0];
  if (n < seen.length) list.push(["000", seen.filter((l) => !list.some(([, ls]) => ls.includes(l)))]);
  return Object.fromEntries(list);
}
function addSeen(src, k, name, r) {
  if (!src[k]) src[k] = { name: stripNumbers(name), group: k.split("|")[0], from: r.from, seen: [], by: {}, mags: {}, combo: !!r.via };
  const s = src[k];
  if (s.combo) s.via = [...new Set([...(s.via || []), ...r.via])]; // only a row no single probe has needs its path
  s.seen.push(r.label);
  for (const [m, [code, mag]] of Object.entries(r.rows[k] || {})) {
    if (!s.by[m]) s.by[m] = {};
    pushTo(s.by[m], code, r.label);
    pushTo(s.mags, m, mag);
  }
}
// per target the [lowest, highest] ratio over the builds where it moved, null where it never moved
function spread(list) {
  return TARGETS.map((_, i) => {
    const xs = list.map((m) => m[i]).filter((x) => x != null);
    return xs.length ? [Math.min(...xs), Math.max(...xs)] : null;
  });
}
// merge: one entry per source (name, group, how many builds have it, and per modifier its code)
function merge(results) {
  const src = {};
  const ordered = [...results.filter((r) => !r.via), ...results.filter((r) => r.via)]; // single probes first: they own the row
  for (const r of ordered) for (const [k, name] of Object.entries(r.names)) addSeen(src, k, name, r);
  for (const s of Object.values(src)) {
    s.fx = Object.fromEntries(Object.entries(s.by).map(([m, codes]) => [m, agree(codes, s.seen)]));
    s.mag = Object.fromEntries(Object.entries(s.mags).map(([m, list]) => [m, spread(list)]));
    delete s.mags;
    s.builds = s.seen.length;
    s.seen = s.seen.length > 3 ? undefined : s.seen;
    delete s.by;
    delete s.combo;
  }
  return src;
}
const plain = (p) => ({ label: p.label, from: p.from, via: p.via, b: p.b, own: p.own && { b: p.own.b } });
async function runAll(list) {
  const W = Math.max(1, Math.min(require("os").cpus().length - 1, 15)), out = [];
  await Promise.all(Array.from({ length: W }, (_, w) => new Promise((res, rej) => {
    const wk = new Worker(__filename, { workerData: { probes: list.filter((_, i) => i % W === w) } });
    wk.on("message", (m) => { if (m) out.push(m); else res(); }); wk.on("error", rej);
  })));
  return out;
}
// the next pass: for each row seen only when a modifier was added, the build plus that modifier (up to COMBOS builds per row,
// pacts and powers first, one per probe), with its own rows skipped so only the new row and what else appears are kept
const COMBOS = 14, PASSES = 3;
function comboProbes(got, batch, known, mods, rank) {
  const byLabel = new Map(batch.map((p) => [p.label, p])), byId = new Map(mods.map((m) => [m.id, m])), want = {};
  for (const r of got) for (const [k, ids] of Object.entries(r.appear).filter(([rk]) => !known.has(rk))) for (const id of ids) pushTo(want, k, [r.label, id]);
  const out = new Map();
  for (const pairs of Object.values(want)) for (const [label, id] of pickPairs(pairs, (pr) => rank(byLabel.get(pr[0]).b, pr[1], byLabel.get(pr[0]).from))) {
    const p = byLabel.get(label), key = label + " + " + id;
    if (!out.has(key)) out.set(key, { label: key, from: p.from, via: [...(p.via || []), id], b: byId.get(id).apply(p.b), own: { b: p.b } });
  }
  return [...out.values()];
}
function pickPairs(pairs, rank) { // only real paths, best rank first (see pathRank), one per probe, COMBOS at most
  const used = new Map(), ranked = pairs.map((pr) => [rank(pr), pr]).filter(([r]) => r < Infinity).sort((a, z) => a[0] - z[0]).map(([, pr]) => pr);
  for (const [label, id] of ranked)
    if (!used.has(label) && used.size < COMBOS) used.set(label, id);
  return [...used];
}
// how real a path is, for a build: a pact or power (0); a stat key the build can really get from an item (1: the item in a free
// slot it can wear, or its soul active, equipment.gd:466); from a card, dish, pet, set, title, altar…, one of its own skills or a
// skill it can copy with Plagiarism (2);
// Infinity when it cannot get it at all (Quadrille's effect on an archer: no free weapon slot and the soul is off), never measured
function pathRank(DB, E) {
  const souls = {};
  for (const [id, d] of Object.entries(DB.ITEMS)) if (d.soul_of) souls[d.soul_of] = id;
  // a slot is taken only by the item the probe is about (a class probe's default weapon can be swapped)
  const taken = (from, d) => !!from && from[0] === "ITEMS" && !!DB.ITEMS[from[1]] && slotOf(DB.ITEMS[from[1]]) === slotOf(d);
  const itemReal = (b, r, from) => {
    const d = DB.ITEMS[r];
    if (!d) return false;
    if (d.soul_of) return !taken(from, d) && E.soulActive(b, { id: r });
    if (!taken(from, d) && E.canWear({ ...b, gear: {} }, r)) return true;
    return !!souls[r] && !taken(from, DB.ITEMS[souls[r]]) && E.soulActive(b, { id: souls[r] });
  };
  const grantReal = (b, [t, r], from) => {
    if (t === "ITEMS") return itemReal(b, r, from) ? 1 : Infinity;
    if (t === "SKILLS") return (b.skills || {})[r] > 0 || COPYABLE(DB).has(r) ? 2 : Infinity; // own, or copied with Plagiarism (any class has PLAGIARISM_ANY slots)
    return 2;
  };
  return (b, id, from) => {
    const [kind, k] = id.split(":");
    if (kind !== "key") return 0;
    return Math.min(Infinity, ...((DB.STAT_INFO[k] || {}).granted_by || []).map((g) => grantReal(b, g, from)));
  };
}
async function main() {
  const hash = inputHash();
  if (process.argv.includes("--check")) {
    const cur = fs.existsSync(OUT) && (fs.readFileSync(OUT, "utf8").match(/"hash":"(\w+)"/) || [])[1];
    if (cur !== hash) { console.log("builder/relations.js is stale: run node tools/relations.js"); process.exit(1); }
    console.log("relations current (" + hash + ")"); return;
  }
  const DB = JSON.parse(fs.readFileSync(path.join(ROOT, "data/db.json"), "utf8")), E = require("../builder/engine.js").make(DB);
  const mods = modifiers(DB, E), results = [];
  let batch = probes(DB, E).map(plain);
  for (let pass = 1; pass <= PASSES && batch.length > 0; pass++) {
    console.log("pass " + pass + ": " + batch.length + " probe builds × " + mods.length + " modifiers × " + TARGETS.length + " targets");
    const got = await runAll(batch);
    results.push(...got);
    batch = comboProbes(got, batch, new Set(results.flatMap((r) => Object.keys(r.names))), mods, pathRank(DB, E));
  }
  results.sort((a, b) => a.label.localeCompare(b.label));
  const out = { hash, targets: TARGET_NAMES, probes: results.length, sources: merge(results) };
  fs.writeFileSync(OUT, "// generated by tools/relations.js — do not edit\nwindow.RELATIONS = " + JSON.stringify(out) + ";\n");
  console.log("wrote builder/relations.js: " + Object.keys(out.sources).length + " sources, " + (fs.statSync(OUT).size / 1024).toFixed(0) + " KB");
}
if (isMainThread) main(); else worker();
