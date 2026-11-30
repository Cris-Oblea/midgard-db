// PostToolUse hook (Edit / Write): checks the one file just edited, so a problem shows at once instead of at
// the gate. JS: eslint, compared with tools/lint_ratchet.json. Python: ruff. CLAUDE.md / STATUS.md: size budget.
// Exit 2 sends the message back to Claude; anything outside midgard-db/ is ignored.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..", "..");
const BUDGETS = { "CLAUDE.md": 8000, "STATUS.md": 6000 };
const SKIP = ["..", "src/", "node_modules/"];

function budgetProblem(rel, file) {
  const size = fs.statSync(file).size;
  return BUDGETS[rel] && size > BUDGETS[rel] ? `${rel} is ${size} bytes, over its ${BUDGETS[rel]} budget: move detail to its proper doc (CLAUDE.md "Where things live").` : "";
}
function eslintProblem(rel, file) {
  const r = spawnSync("npx", ["--no-install", "eslint", "-f", "json", file], { cwd: ROOT, encoding: "utf8", shell: true });
  let msgs;
  try { msgs = JSON.parse(r.stdout)[0].messages; } catch { return ""; }
  const ratchet = path.join(ROOT, "tools/lint_ratchet.json");
  const allowed = fs.existsSync(ratchet) ? JSON.parse(fs.readFileSync(ratchet, "utf8")) : {};
  const by = Object.groupBy(msgs, (m) => m.ruleId || "parse");
  return Object.entries(by).filter(([rule, list]) => list.length > (allowed[rel + " " + rule] || 0))
    .map(([rule, list]) => `${rel}: ${rule} ${list.length} (allowed ${allowed[rel + " " + rule] || 0}), e.g. line ${list[0].line}: ${list[0].message}`).join("\n");
}
function ruffProblem(file) {
  const r = spawnSync("python", ["-m", "ruff", "check", file, "--output-format", "concise"], { cwd: ROOT, encoding: "utf8", shell: true });
  return r.status === 0 ? "" : r.stdout.trim();
}
function check(file) {
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  if (SKIP.some((p) => rel.startsWith(p)) || rel === "builder/db.js" || !fs.existsSync(file)) return "";
  if (/\.(js|mjs)$/.test(rel)) return budgetProblem(rel, file) || eslintProblem(rel, file);
  if (rel.endsWith(".py")) return ruffProblem(file);
  return budgetProblem(rel, file);
}

let input = "";
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", () => {
  let file = "";
  try { file = path.resolve(String((JSON.parse(input).tool_input || {}).file_path || "")); } catch { process.exit(0); }
  const problem = file ? check(file) : "";
  if (problem) { process.stderr.write(problem + "\n"); process.exit(2); }
  process.exit(0);
});
