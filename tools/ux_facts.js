// node tools/ux_facts.js snap <out.json>      every text chunk and link of every page (library lists + details, builder on 3 builds)
// node tools/ux_facts.js diff <old.json> <new.json> [renames.json]   renames: {"old text": "new text"} applied to the old facts
// For UI passes: a fact (a text chunk) gone from a page must still be on that page or one click away (a page it links to);
// "lost" lists the ones that are nowhere any more. Exit 1 when something is lost.
const fs = require("fs"), path = require("path"), vm = require("vm");
const SRC = (f) => fs.readFileSync(path.join(__dirname, "../builder", f), "utf8");
const chunks = (html) => [...new Set(html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").split(/<[^>]{0,4000}>/).map((t) => t.replace(/&nbsp;|\s+/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').trim()).filter((t) => t && !/^[—–·,:;()|/×+\-=]+$/.test(t)))];
const links = (html) => [...new Set([...html.matchAll(/href="#\/(lib\/[^"]+)"/g)].map((m) => decodeURIComponent(m[1])))];

function library(out) {
  const el = { innerHTML: "", focus() {}, setSelectionRange() {}, value: "" };
  const ctx = { console, btoa: (s) => Buffer.from(s, "binary").toString("base64"), location: { hash: "" }, document: { getElementById: () => el, addEventListener() {}, querySelector: () => el } };
  ctx.window = ctx; vm.createContext(ctx);
  for (const f of ["db.js", "engine.js", "relations.js", "library.js"]) vm.runInContext(SRC(f), ctx, { filename: f });
  const DB = ctx.DB;
  const take = (sec, id) => {
    ctx.location.hash = "#/lib/" + sec + (id ? "/" + encodeURIComponent(id) : "");
    ctx.Library.render(sec, id ? encodeURIComponent(id) : undefined);
    const body = el.innerHTML.replace(/<nav class="libnav">[\s\S]*?<\/nav>/, "");
    out["lib/" + sec + (id ? "/" + id : "")] = { facts: chunks(body), links: links(body) };
  };
  for (const sec of ["classes", "skills", "items", "cards", "monsters", "sets", "pacts", "food", "pets", "upgrades", "potentials", "traits", "refine", "elements", "run", "titles", "stats", "sources"]) take(sec);
  for (const [sec, t] of [["classes", "CLASSES"], ["skills", "SKILLS"], ["items", "ITEMS"], ["cards", "CARDS"], ["stats", "STAT_INFO"], ["pacts", "PACTS"], ["food", "RECIPES"], ["pets", "PETS"], ["monsters", "MONSTERS"]]) if (DB[t]) for (const id of Object.keys(DB[t])) take(sec, id);
  for (const id of Object.keys(ctx.RELATIONS.sources)) take("sources", id);
}

const BUILDS = {
  wizard: { class: "mage", job: "main", reborn: true, level: 400, class_level: 30, stats: { int: { bought: 24, run: 200 }, dex: { bought: 0, run: 80 } }, skills: { fire_bolt: 10, cold_bolt: 10, storm_gust: 10, jupitel_thunder: 10, lord_of_vermilion: 10 }, pacts: ["frenzy"], target: { element: "water", danger: 2 } },
  knight: { class: "swordsman", job: "main", reborn: true, level: 400, class_level: 30, stats: { str: { bought: 24, run: 200 }, agi: { bought: 0, run: 100 } }, skills: { bash: 10, magnum_break: 10, bowling_bash: 10, spiral_pierce: 10, two_hand_mastery: 5 }, gear: { weapon: "excalibur" }, target: { mvp: true, boss: true, element: "fire" } },
  priest: { class: "acolyte", job: "main", reborn: false, level: 200, class_level: 30, stats: { int: { bought: 24, run: 150 } }, skills: { holy_light: 10, heal: 10 }, target: { element: "undead" } },
};
const mk = () => ({ innerHTML: "", textContent: "", hidden: false, value: "", dataset: {}, focus() {}, setSelectionRange() {}, classList: { toggle() {} } });
function builder(out) {
  for (const [name, b0] of Object.entries(BUILDS)) {
    const nodes = {};
    const store = {};
    const ctx = {
      console, setTimeout: () => 0, history: { replaceState() {} }, btoa: (s) => Buffer.from(s, "binary").toString("base64"), atob: (s) => Buffer.from(s, "base64").toString("binary"),
      location: { hash: "", href: "x" }, localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
      document: { querySelector: (s) => (nodes[s] = nodes[s] || mk()), querySelectorAll: () => [], getElementById: (s) => (nodes["#" + s] = nodes["#" + s] || mk()), addEventListener() {}, createElement: mk },
      addEventListener() {}, navigator: {}, URL: {}, Blob: function () {},
    };
    ctx.window = ctx; vm.createContext(ctx);
    vm.runInContext(SRC("db.js"), ctx);
    const b = { ...b0 };
    if (b.gear) b.gear = Object.fromEntries(Object.entries(b.gear).map(([s, id]) => [s, { id, slots: 0, extra_slots: 2, refine: 10, grade: 4, cards: [], pot: { lines: [0, 1, 2].map(() => ({ k: "", t: 3, p: true })) } }]));
    ctx.location.hash = "#b=" + Buffer.from(unescape(encodeURIComponent(JSON.stringify(b))), "binary").toString("base64");
    for (const f of ["engine.js", "library.js", "app.js"]) vm.runInContext(SRC(f), ctx, { filename: f });
    const html = nodes["#left"].innerHTML + nodes["#right"].innerHTML;
    out["builder/" + name] = { facts: chunks(html), links: links(html) };
  }
}

const [mode, a, b, ren] = process.argv.slice(2);
if (mode === "snap") {
  const out = {};
  library(out); builder(out);
  fs.mkdirSync(path.dirname(path.resolve(a)), { recursive: true });
  fs.writeFileSync(a, JSON.stringify(out));
  console.log(`${Object.keys(out).length} pages, ${Object.values(out).reduce((s, p) => s + p.facts.length, 0)} facts -> ${a}`);
} else if (mode === "diff") {
  const A = JSON.parse(fs.readFileSync(a, "utf8")), N = JSON.parse(fs.readFileSync(b, "utf8"));
  const R = Object.entries(ren ? JSON.parse(fs.readFileSync(ren, "utf8")) : {}).sort((x, y) => y[0].length - x[0].length);
  const rename = (t) => R.reduce((s, [o, n]) => s.split(o).join(n), t);
  const norm = (t) => t.toLowerCase().replace(/_/g, " "); // case and snake_case carry no information
  for (const p of Object.values(A)) p.facts = p.facts.map((t) => norm(rename(t)));
  for (const p of Object.values(N)) p.facts = p.facts.map(norm);
  const everywhere = new Set(Object.values(N).flatMap((p) => p.facts));
  let moved = 0;
  const lost = [], gonePages = [];
  for (const [page, p] of Object.entries(A)) {
    const np = N[page];
    if (!np) { gonePages.push(page); continue; }
    const here = new Set(np.facts), near = new Set(np.links.flatMap((l) => (N[l] ? N[l].facts : [])));
    for (const f of p.facts) if (!here.has(f)) { if (near.has(f)) moved++; else lost.push([page, f, everywhere.has(f)]); }
  }
  const far = lost.filter((x) => x[2]), gone = lost.filter((x) => !x[2]);
  console.log(`pages: ${Object.keys(A).length} -> ${Object.keys(N).length} (${gonePages.length} gone${gonePages.length ? ": " + gonePages.slice(0, 10).join(", ") : ""})`);
  console.log(`facts moved one click away: ${moved}; elsewhere but not linked: ${far.length}; gone from the site: ${gone.length}`);
  const show = (l, title) => { if (l.length) console.log(title + "\n" + l.slice(0, +(process.env.UX_SHOW || 60)).map(([pg, f]) => `  ${pg}: ${f.slice(0, 140)}`).join("\n") + (l.length > 60 ? `\n  … ${l.length - 60} more` : "")); };
  show(gone, "GONE (review each: renamed text is expected, a lost number is not):");
  show(far, "NOT ONE CLICK AWAY:");
  process.exit(gone.length || far.length || gonePages.length ? 1 : 0);
} else { console.log("usage: node tools/ux_facts.js snap <out.json> | diff <old.json> <new.json>"); process.exit(2); }
