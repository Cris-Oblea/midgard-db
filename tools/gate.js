// node tools/gate.js [--prune-ratchet] — everything that must pass before a commit. One line per check.
//   lint (eslint ratchet, ruff, pyright) · engine tests · sweeps (engine, library, builder UI)
//   data is rebuilt and must not change · English only · docs (budgets, coverage) · game version
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
const results = [];
const step = (name, fn) => {
  const t0 = Date.now();
  try { const note = fn(); results.push([true, name, note || "", Date.now() - t0]); }
  catch (e) { results.push([false, name, String(e.message || e).trim().split("\n").slice(0, 12).join("\n      "), Date.now() - t0]); }
};
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", shell: process.platform === "win32", ...opts });
  if (r.status !== 0) throw new Error((r.stdout || "") + (r.stderr || "") || cmd + " failed");
  return r.stdout || "";
};
const md5 = (f) => require("node:crypto").createHash("sha256").update(fs.readFileSync(path.join(ROOT, f))).digest("hex");
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

// ---- lint: eslint with a ratchet (existing findings per file+rule may only go down) ----
const RATCHET = path.join(__dirname, "lint_ratchet.json");
function eslintCounts() { // {"file rule": n}; a parse error (no ruleId) fails at once
  const out = spawnSync("npx", ["--no-install", "eslint", ".", "-f", "json"], { cwd: ROOT, encoding: "utf8", shell: true, maxBuffer: 1 << 26 });
  const counts = {};
  for (const f of JSON.parse(out.stdout)) for (const m of f.messages) {
    if (!m.ruleId) throw new Error(`${rel(f.filePath)}:${m.line} ${m.message}`);
    const k = rel(f.filePath) + " " + m.ruleId; counts[k] = (counts[k] || 0) + 1;
  }
  return counts;
}
function writeRatchet(counts) { // only ever lower: a count above the old one is refused
  const old = fs.existsSync(RATCHET) ? JSON.parse(fs.readFileSync(RATCHET, "utf8")) : null;
  const up = old ? Object.keys(counts).filter((k) => counts[k] > (old[k] || 0)) : [];
  if (up.length) throw new Error("cannot prune upwards: " + up.map((k) => `${k} ${old[k] || 0} -> ${counts[k]}`).join(", "));
  fs.writeFileSync(RATCHET, JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 1) + "\n");
  return "ratchet written: " + sum(counts) + " old findings";
}
step("eslint (ratchet)", () => {
  const counts = eslintCounts();
  if (process.argv.includes("--prune-ratchet") || !fs.existsSync(RATCHET)) return writeRatchet(counts);
  const allowed = JSON.parse(fs.readFileSync(RATCHET, "utf8"));
  const over = Object.entries(counts).filter(([k, n]) => n > (allowed[k] || 0)).map(([k, n]) => `${k}: ${n} (allowed ${allowed[k] || 0})`);
  if (over.length) throw new Error("new lint findings (fix them; npx eslint <file> shows where):\n" + over.join("\n"));
  const fixed = Object.entries(allowed).filter(([k, n]) => (counts[k] || 0) < n);
  if (fixed.length) throw new Error("findings were fixed - lock it in: node tools/gate.js --prune-ratchet\n" + fixed.map(([k, n]) => `${k}: ${counts[k] || 0} < ${n}`).join("\n"));
  return sum(counts) + " old findings, none new";
});
step("ruff", () => { run("python", ["-m", "ruff", "check", "tools", "--output-format", "concise"]); });
step("pyright", () => { run("npx", ["--no-install", "pyright"]); });

// ---- the engine and the page ----
step("engine tests", () => run("node", ["tools/test_engine.js"]).trim().split("\n").length + " groups");
step("sweep: engine", () => run("node", ["tools/sweep.js"]).trim());
step("sweep: library", () => run("node", ["tools/sweep_library.js"]).trim());
step("sweep: builder UI", () => run("node", ["tools/sweep_builder.js"]).trim());

// ---- data: rebuilding from data/consts must not change what the page loads ----
step("data is current", () => {
  const ver = JSON.parse(fs.readFileSync(path.join(ROOT, "data/db.json"), "utf8")).version;
  if (!fs.existsSync(path.join(ROOT, "src", ver))) return `skipped: src/${ver} (the game's decompiled code, never in git) is not here`;
  const files = ["data/db.json", "builder/db.js", "docs/stats.md"], before = files.map(md5);
  run("python", ["-I", "tools/build_db.py"]);
  const changed = files.filter((f, i) => md5(f) !== before[i]);
  if (changed.length) throw new Error("was stale and is now rebuilt - review and commit: " + changed.join(", "));
  const missing = fs.readFileSync(path.join(ROOT, "data/untranslated.txt"), "utf8").trim();
  if (missing) throw new Error("Spanish strings without an English entry (data/untranslated.txt):\n" + missing.split("\n").slice(0, 5).join("\n"));
});
step("coverage is current", () => {
  const docs = ["docs/coverage.md", "docs/job_engines.md"], before = docs.map(md5);
  run("node", ["tools/coverage.js"]);
  const stale = docs.filter((d, i) => md5(d) !== before[i]);
  if (stale.length) throw new Error(stale.join(", ") + " was stale and is now rebuilt - commit it");
});
// the Library's Interactions take minutes to measure: the gate only checks they were built from the current db / engine
step("relations are current", () => run("node", ["tools/relations.js", "--check"]).trim());

// ---- English only in what people read (docs/history.md quotes the game's Spanish source on purpose) ----
step("English only", () => {
  const files = ["builder/index.html", "builder/app.js", "builder/library.js", "builder/engine.js", "README.md", "CLAUDE.md", "STATUS.md", "BACKLOG.md", "docs/formulas.md", "docs/job_engines.md", "docs/coverage.md"];
  const bad = [];
  for (const f of files) fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((l, i) => { if (/[áéíóúñ¿¡]/i.test(l.replaceAll(/`[^`]*`/g, ""))) bad.push(`${f}:${i + 1}: ${l.trim().slice(0, 90)}`); });
  if (bad.length) throw new Error(bad.slice(0, 8).join("\n"));
});

// ---- docs: budgets (CLAUDE.md is loaded on every request; STATUS.md is the current state only) ----
const BUDGETS = { "CLAUDE.md": 8000, "STATUS.md": 6000 };
step("doc budgets", () => {
  const over = Object.entries(BUDGETS).filter(([f, max]) => fs.statSync(path.join(ROOT, f)).size > max).map(([f, max]) => `${f} ${fs.statSync(path.join(ROOT, f)).size} > ${max} bytes: move detail elsewhere`);
  if (over.length) throw new Error(over.join("\n"));
  return Object.entries(BUDGETS).map(([f, max]) => `${f} ${fs.statSync(path.join(ROOT, f)).size}/${max}`).join(", ");
});

const dataVersion = () => JSON.parse(fs.readFileSync(path.join(ROOT, "data/db.json"), "utf8")).version;
// ---- docs say the version the data is on (a header left on the old version is stale text) ----
step("doc versions", () => {
  const v = dataVersion(), bad = [];
  for (const d of fs.readdirSync(path.join(ROOT, "docs")).filter((x) => x.endsWith(".md") && x !== "history.md")) {
    const head = fs.readFileSync(path.join(ROOT, "docs", d), "utf8").split("\n")[0];
    if (/\(v\d/.test(head) && !head.includes("(v" + v)) bad.push("docs/" + d);
  }
  if (!fs.readFileSync(path.join(ROOT, "README.md"), "utf8").includes("Current data: **v" + v + "**")) bad.push("README.md");
  if (!fs.readFileSync(path.join(ROOT, "STATUS.md"), "utf8").includes("**Data:** v" + v)) bad.push("STATUS.md");
  if (bad.length) throw new Error("not on v" + v + ": " + bad.join(", "));
  return "every live doc on v" + v;
});
// ---- after a patch: nothing still names what the game removed (tools/patch_audit.js, CLAUDE.md rule 9) ----
step("patch audit", () => {
  const vs = fs.readdirSync(path.join(ROOT, "src")).filter((x) => /^\d+\.\d+\.\d+$/.test(x)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const cur = dataVersion(), prev = vs[vs.indexOf(cur) - 1];
  if (!prev) return "no previous decompiled version in src/";
  return run("node", ["tools/patch_audit.js", prev, cur]).trim().split("\n").pop();
});
// ---- the game: a new auto-update patch means the data must be re-extracted ----
step("game version", () => {
  const state = path.join(process.env.APPDATA || "", "Godot/app_userdata/Ragnarok Survivors/patches/state.json");
  const DB = JSON.parse(fs.readFileSync(path.join(ROOT, "data/db.json"), "utf8"));
  if (!fs.existsSync(state)) return "no local game install found; data is v" + DB.version;
  const v = JSON.parse(fs.readFileSync(state, "utf8")).version; // patches/state.json: {base, file, version}
  if (v && v !== DB.version) throw new Error(`the game is on ${v}, the data on ${DB.version}: decompile the new patch and re-run the pipeline (README)`);
  return "game and data on v" + DB.version;
});

const width = Math.max(...results.map((r) => r[1].length));
for (const [ok, name, note, ms] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(width)}  ${String(ms).padStart(6)} ms  ${note}`);
const failed = results.filter((r) => !r[0]).length;
console.log(failed ? `\n${failed} check(s) failed` : "\ngate green");
process.exit(failed ? 1 : 0);
