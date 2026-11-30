// node tools/sweep_builder.js — drives the builder UI (app.js) with a stub DOM: every class/job, every item through
// the picker, cards, pacts, target kinds. Reports crashes and "undefined"/"NaN" in the rendered text.
const fs = require("fs"), path = require("path"), vm = require("vm");
const B = (f) => fs.readFileSync(path.join(__dirname, "../builder", f), "utf8");
const nodes = {};
const mk = () => ({ innerHTML: "", textContent: "", hidden: false, value: "", dataset: {}, focus() {}, setSelectionRange() {}, classList: { toggle() {} } });
const H = { change: [], click: [], input: [], keydown: [] };
const store = {};
const ctx = {
  console, setTimeout: () => 0, history: { replaceState() {} }, btoa: (s) => Buffer.from(s, "binary").toString("base64"), atob: (s) => Buffer.from(s, "base64").toString("binary"),
  location: { hash: "#/builder", href: "x" }, localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
  document: { querySelector: (s) => (nodes[s] = nodes[s] || mk()), querySelectorAll: () => [], getElementById: (s) => (nodes["#" + s] = nodes["#" + s] || mk()), addEventListener: (t, f) => (H[t] || (H[t] = [])).push(f), createElement: mk },
  addEventListener() {}, navigator: {}, URL: {}, Blob: function () {},
};
ctx.window = ctx; vm.createContext(ctx);
for (const f of ["db.js", "engine.js", "library.js", "app.js"]) vm.runInContext(B(f), ctx, { filename: f });
const DB = ctx.DB, bad = [];
let n = 0;
const text = () => (nodes["#left"].innerHTML + nodes["#right"].innerHTML + (nodes["#picker"] || mk()).innerHTML).replace(/<[^>]{0,2000}>/g, " ");
const fire = (type, target, what) => {
  n++;
  const t = Object.assign({ dataset: {}, type: "select-one", value: "", closest: () => null, id: "" }, target);
  try { for (const f of H[type]) f({ target: t, preventDefault() {} }); const tx = text(); if (/\bundefined\b|\bNaN\b/.test(tx)) bad.push(what + ": shows " + (tx.match(/.{40}\b(undefined|NaN)\b.{20}/) || [""])[0]); }
  catch (e) { bad.push(what + ": " + e.message); }
};
const change = (dataset, value, what, extra) => fire("change", { dataset, value, ...extra }, what);
const pickItem = (slot, id) => { fire("click", { closest: (s) => (s === "[data-pkopen]" ? { dataset: { pkopen: "item", slot2: slot } } : null) }, "open " + slot); fire("click", { closest: (s) => (s === "[data-pkid]" ? { dataset: { pkid: id } } : null) }, `equip ${slot} ${id}`); };
const SLOT_OF = { acc: ["acc1", "acc2"] };
for (const cid of Object.keys(DB.CLASSES)) {
  change({ k: "class" }, cid, "class " + cid);
  for (const job of ["", "main", "alt"]) {
    change({ k: "job" }, job, `job ${cid}/${job}`);
    const sel = Object.keys(DB.SKILLS).filter((id) => [DB.CLASSES[cid], { main: DB.CLASSES[cid].job2, alt: DB.CLASSES[cid].job2_alt }[job]].filter(Boolean).some((c) => [...(c.skills || []), ...(c.passives || [])].includes(id)));
    for (const id of sel) change({}, id, `add skill ${cid} ${id}`, { id: "addskill" });
    for (const k of ["normal", "boss", "mvp"]) change({ t: "kind" }, k, `target ${k} (${cid}/${job})`);
    // every damage-table row opens its breakdown
    for (const [, row] of nodes["#right"].innerHTML.matchAll(/data-dtrow="([^"]*)"/g)) fire("click", { closest: (q) => (q === "tr[data-dtrow]" ? { dataset: { dtrow: row.replace(/&quot;/g, '"').replace(/&amp;/g, "&") } } : null) }, `breakdown ${row} (${cid}/${job})`);
  }
  for (const [id, d] of Object.entries(DB.ITEMS).filter(([, d]) => !d.class || d.class === cid)) for (const slot of SLOT_OF[d.slot] || [d.slot]) if (DB.EQUIP_SLOTS.includes(slot)) pickItem(slot, id);
}
for (const p of Object.keys(DB.PACTS)) change({ list: "pacts", i: "0" }, p, "pact " + p);
for (const c of Object.keys(DB.CARDS)) { fire("click", { closest: (s) => (s === "[data-pkopen]" ? { dataset: { pkopen: "album" } } : null) }, "open album"); fire("click", { closest: (s) => (s === "[data-pkid]" ? { dataset: { pkid: c } } : null) }, "album " + c); fire("click", { dataset: { rmalbum: "0" }, closest: () => null }, "remove album " + c); }
if (!/Equipment/.test(nodes["#left"].innerHTML) || !/Damage table/.test(nodes["#right"].innerHTML)) bad.push("render produced no builder page");
console.log(bad.length ? [...new Set(bad)].slice(0, 30).join("\n") + `\n${bad.length} problems of ${n}` : `builder ok: ${n} UI actions`);
process.exit(bad.length ? 1 : 0);
