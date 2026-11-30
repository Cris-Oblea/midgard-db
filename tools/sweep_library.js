// node tools/sweep_library.js — renders every library section and every detail page with a stub DOM; reports crashes.
const fs = require("fs"), path = require("path"), vm = require("vm");
const B = (f) => fs.readFileSync(path.join(__dirname, "../builder", f), "utf8");
const el = { innerHTML: "", focus() {}, setSelectionRange() {}, value: "" };
const ctx = { window: {}, location: { hash: "" }, console, btoa: (s) => Buffer.from(s, "binary").toString("base64"), document: { getElementById: () => el, addEventListener() {}, querySelector: () => el } };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ["db.js", "engine.js", "relations.js", "library.js"]) vm.runInContext(B(f), ctx, { filename: f });
const DB = ctx.DB, L = ctx.Library, bad = [];
let n = 0;
const run = (sec, id) => { n++; ctx.location.hash = "#/lib/" + sec + (id ? "/" + id : ""); try { L.render(sec, id); if (/undefined|NaN/.test(el.innerHTML.replace(/<[^>]{0,2000}>/g, ""))) bad.push(`${sec}/${id || ""}: shows undefined/NaN`); } catch (e) { bad.push(`${sec}/${id || ""}: ${e.message}`); } };
for (const sec of ["classes", "skills", "items", "cards", "monsters", "sets", "pacts", "food", "pets", "upgrades", "potentials", "traits", "refine", "elements", "run", "titles", "stats", "sources"]) run(sec);
for (const [sec, t] of [["classes", "CLASSES"], ["skills", "SKILLS"], ["items", "ITEMS"], ["cards", "CARDS"], ["stats", "STAT_INFO"], ["pacts", "PACTS"], ["food", "RECIPES"], ["pets", "PETS"], ["monsters", "MONSTERS"]]) for (const id of Object.keys(DB[t])) run(sec, encodeURIComponent(id));
for (const id of Object.keys(ctx.RELATIONS.sources)) run("sources", encodeURIComponent(id));
// a skill type the page has no label for (a new type from a patch) must not show as a raw id
const known = new Set(L.knownTypes());
for (const [id, sk] of Object.entries(DB.SKILLS)) if (!known.has(sk.type)) bad.push(`skills/${id}: type "${sk.type}" has no label in library.js TYPE_LABEL`);
console.log(bad.length ? bad.slice(0, 30).join("\n") + `\n${bad.length} problems of ${n}` : `library ok: ${n} pages rendered`);
process.exit(bad.length ? 1 : 0);
