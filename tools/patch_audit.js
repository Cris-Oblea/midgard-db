// node tools/patch_audit.js <old version> <new version> [old db git ref; default: the last commit whose data is <old version>]  (CLAUDE.md rule 9)
// After a game update: what changed (data fields, constants, game functions) and every place in the page, builder, docs and
// engine that mentions it, so each one is checked against the new code. Report: tools/out/patch_audit.md. Exits 1 when a
// removed constant is still named anywhere outside docs/history.md (a frozen log).
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), { execSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
const [OLD, NEW, REF_ARG] = process.argv.slice(2);
const dbVersion = (rev) => (/"version": "([^"]+)"/.exec(execSync(`git show ${rev}:data/db.json`, { cwd: ROOT, maxBuffer: 1 << 30 }).toString().slice(0, 200)) || [])[1];
function refOf(version) { // the newest commit whose data/db.json is that version
  for (const h of execSync("git log --format=%H -- data/db.json", { cwd: ROOT }).toString().split("\n").filter(Boolean)) if (dbVersion(h) === version) return h;
  return null; // the public history starts at 0.2.15: older versions are only in the private bundle
}
const TABLES = ["SKILLS", "ITEMS", "CARDS", "PACTS", "RECIPES", "PETS", "SETS", "EVOLUTIONS", "SKILL_SCALE", "LEGEND_POWERS", "SKILL_POWERS", "CLASSES", "ALTARS", "TITLES"];
const TEXT_FIELDS = new Set(["desc", "name", "color", "sound", "icon"]); // text is what gets checked, not a change to list
const PAGES = [["classes", "CLASSES"], ["skills", "SKILLS"], ["items", "ITEMS"], ["cards", "CARDS"], ["stats", "STAT_INFO"], ["pacts", "PACTS"], ["food", "RECIPES"], ["pets", "PETS"]];
const LISTS = ["classes", "skills", "items", "cards", "monsters", "sets", "pacts", "food", "pets", "upgrades", "potentials", "traits", "refine", "elements", "run", "titles", "stats", "sources"];
const FILES = ["builder/app.js", "builder/engine.js", "builder/library.js", "docs/formulas.md", "docs/job_engines.md", "docs/coverage.md", "STATUS.md", "README.md", "BACKLOG.md"];
const CITE = /\b([a-z_0-9]+\.gd):(\d+)/g;
const FUNC = /^(?:static )?func (\w+)/;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const short = (v) => (v === undefined ? "∅" : JSON.stringify(v).slice(0, 80));
const keysOf = (a, b) => new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const srcDir = (v) => path.join(ROOT, "src", v, "scripts");
const plain = (h) => h.split("<").map((p, i) => (i ? p.slice(p.indexOf(">") + 1) : p)).join(" ").split(/\s/).filter(Boolean).join(" ");

function fieldDiff(a, b) { // "field: old → new" for each changed field; a new text means the game changed what it does
  const out = [...keysOf(a, b)].filter((k) => !TEXT_FIELDS.has(k) && !same(a[k], b[k])).map((k) => k + ": " + short(a[k]) + " → " + short(b[k]));
  if (a.desc !== b.desc) out.push("text now: " + String(b.desc).slice(0, 240));
  return out;
}
function entryDiff(a, b) {
  if (!a) return ["added"];
  if (!b) return ["removed"];
  return fieldDiff(a, b);
}
function tableChanges(t, a = {}, b = {}) {
  return [...keysOf(a, b)].filter((id) => !same(a[id], b[id])).map((id) => ({ table: t, id, name: (b[id] || a[id] || {}).name || id, d: entryDiff(a[id], b[id]) })).filter((c) => c.d.length);
}
function constChanges(t, a = {}, b = {}) {
  return [...keysOf(a, b)].filter((k) => !same(a[k], b[k])).map((k) => ({ table: t, id: k, name: k, d: [short(a[k]) + " → " + short(b[k])] }));
}
function dataChanges(oldDb, db) {
  const out = TABLES.flatMap((t) => tableChanges(t, oldDb[t], db[t]));
  out.push(...constChanges("K", oldDb.K, db.K));
  for (const e of keysOf(oldDb.ENGINES, db.ENGINES)) out.push(...constChanges("ENGINES." + e, (oldDb.ENGINES || {})[e], (db.ENGINES || {})[e]));
  return out;
}
function spans(lines) { // each func with its line span
  const s = [];
  lines.forEach((l, i) => { const m = FUNC.exec(l); if (m) s.push({ name: m[1], from: i + 1 }); });
  s.forEach((x, i) => { x.to = (s[i + 1] ? s[i + 1].from : lines.length + 1) - 1; });
  return s;
}
const body = (lines, s) => lines.slice(s.from - 1, s.to).filter((l) => l.trim()).join("\n");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  if (e.isDirectory()) return walk(path.join(d, e.name));
  return e.name.endsWith(".gd") ? [path.join(d, e.name)] : [];
});
function changedFunctions() { // game functions whose body changed (ui / net skipped), with their span in the new version
  const out = [];
  for (const f of walk(srcDir(NEW))) {
    const rel = path.relative(srcDir(NEW), f), of = path.join(srcDir(OLD), rel);
    if (!fs.existsSync(of) || /^(ui|net)[\\/]/.test(rel)) continue;
    const nl = fs.readFileSync(f, "utf8").split("\n"), ol = fs.readFileSync(of, "utf8").split("\n");
    const old = new Map(spans(ol).map((s) => [s.name, body(ol, s)]));
    for (const s of spans(nl)) if (old.get(s.name) !== body(nl, s)) out.push({ file: path.basename(f), ...s, added: !old.has(s.name) });
  }
  return out;
}
function corpus() { // every text a reader sees: each Library page rendered, the builder, live docs, engine / tool comments
  const el = { innerHTML: "", focus() {}, setSelectionRange() {}, value: "" };
  const ctx = { window: {}, location: { hash: "" }, console, document: { getElementById: () => el, addEventListener() {}, querySelector: () => el } };
  ctx.window = ctx; vm.createContext(ctx);
  for (const f of ["db.js", "engine.js", "relations.js", "library.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, "builder", f), "utf8"), ctx, { filename: f });
  const out = [];
  const page = (sec, id) => {
    ctx.location.hash = "#/lib/" + sec + (id ? "/" + id : "");
    try { ctx.Library.render(sec, id && encodeURIComponent(id)); } catch { return; }
    for (const r of el.innerHTML.split(/<\/tr>|<br>|<\/div>|<\/p>/)) { const t = plain(r); if (t) out.push(["/lib/" + sec + (id ? "/" + id : ""), t]); }
  };
  LISTS.forEach((sec) => page(sec));
  for (const [sec, t] of PAGES) Object.keys(ctx.DB[t]).forEach((id) => page(sec, id));
  for (const f of FILES) fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((l, i) => out.push([f + ":" + (i + 1), l]));
  return out;
}
function report(changes, fns, texts) {
  const hits = (re) => texts.filter(([, t]) => re.test(t)), md = [`# Patch audit ${OLD} → ${NEW}`, "", "## Changed data (check every place that shows it)", ""];
  for (const c of changes) {
    const names = [...new Set([c.id, c.name])].filter((n) => n.length > 3), h = names.length ? hits(new RegExp("\\b(" + names.map(esc).join("|") + ")\\b", "i")) : [];
    md.push(`### ${c.table} ${c.name}${c.name === c.id ? "" : " (" + c.id + ")"}`, ...c.d.map((x) => "- " + x), `- mentioned in ${h.length} places:`, ...h.slice(0, 40).map(([w, t]) => `  - ${w}: ${t.trim().slice(0, 200)}`), "");
  }
  md.push("## Game functions that changed (engine / page citations inside them must be re-read)", "");
  for (const f of fns) {
    const refs = texts.filter(([w, t]) => !w.startsWith("/lib") && [...t.matchAll(CITE)].some((m) => m[1] === f.file && +m[2] >= f.from && +m[2] <= f.to)).map(([w]) => w);
    md.push(`- ${f.file} ${f.name} (${f.from}-${f.to})${f.added ? " NEW" : ""}: ${refs.join(", ") || "no citation"}`);
  }
  const gone = changes.filter((c) => c.table === "K" && c.d[0].endsWith("→ ∅")).map((c) => c.id);
  const stale = gone.flatMap((k) => hits(new RegExp("\\b" + k + "\\b")).map(([w]) => `${k} in ${w}`));
  md.push("", "## Removed constants still named", "", ...(stale.length ? stale.map((s) => "- " + s) : ["none"]));
  return { md, stale };
}
function main() {
  if (!OLD || !NEW) { console.log("usage: node tools/patch_audit.js <old version> <new version> [git ref with the old data/db.json]"); process.exit(2); }
  const db = JSON.parse(fs.readFileSync(path.join(ROOT, "data/db.json"), "utf8"));
  const REF = REF_ARG || refOf(OLD);
  if (!REF) { console.log(`skipped: no commit has data/db.json at v${OLD} (pass a git ref with it as the 3rd argument)`); return; }
  const oldDb = JSON.parse(execSync(`git show ${REF}:data/db.json`, { cwd: ROOT, maxBuffer: 1 << 30 }).toString());
  if (oldDb.version !== OLD) console.log(`note: ${REF}:data/db.json is v${oldDb.version}, not ${OLD}`);
  const changes = dataChanges(oldDb, db), fns = changedFunctions(), { md, stale } = report(changes, fns, corpus());
  fs.mkdirSync(path.join(ROOT, "tools/out"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "tools/out/patch_audit.md"), md.join("\n"));
  console.log(`${changes.length} changed data entries, ${fns.length} changed game functions, ${stale.length} stale constant names → tools/out/patch_audit.md`);
  if (stale.length) process.exit(1);
}
main();
