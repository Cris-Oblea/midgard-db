// Build planner UI. All math lives in engine.js; this file only edits the build object and renders.
(function () {
  "use strict";
  const DB = window.DB, E = window.Engine, K = DB.K;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct = (v) => (v * 100).toFixed(1) + "%";
  function fmt(v) {
    if (v == null || !isFinite(v)) return "—";
    if (Math.abs(v) >= 1e6) return v.toExponential(3);
    return Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en") : (+v.toFixed(3)).toString();
  }
  const FLAT = new Set(["armor", "max_hp", "regen", "count", "spheres", "lives", "coins", "revive", "str", "agi", "vit", "int", "dex", "luk", "aspd_val", "move", "max_hp_pct_val"]);
  function sval(k, v) {
    if (typeof v !== "number") return "—";
    return FLAT.has(k) || Math.abs(v) >= 5 ? fmt(v) : pct(v);
  }
  const pushTo = (o, k, v) => { if (!o[k]) o[k] = []; o[k].push(v); };
  const slotParts = (ps) => ps.filter(([v]) => v).map(([v, l]) => v + " " + l).join(" + ");
  const checked = (on) => (on ? "checked" : "");
  const sname = (k) => (DB.STAT_INFO[k] || {}).name || ({ perfect_dodge: "Lucky dodge (LUK)", vit_cut: "Damage cut (VIT)", str: "STR", agi: "AGI", vit: "VIT", int: "INT", dex: "DEX", luk: "LUK", aspd: "Attack speed", max_hp_pct: "Max HP" })[k] || k;
  const STORE = "midgard-builds-v1";
  const SLOT_KIND = { head: "head", mid: "mid", low: "low", armor: "armor", weapon: "weapon", garment: "garment", shoes: "shoes", acc1: "acc", acc2: "acc", shield: "shield", wings: "wings", soul: "soul" };
  const STATUS_LABEL = { ok: ["OK", "good"], soft: ["Diminishing", "warn"], converted: ["Over cap → converted", "good"], wasted: ["Over cap — wasted", "bad"] };
  const MARGINAL = [["dmg", 0.1], ["skill_dmg", 0.1], ["crit", 0.1], ["crit_dmg", 0.1], ["area", 0.1], ["haste", 0.1], ["weak_bonus", 0.1], ["vs_boss", 0.1], ["str", 10], ["int", 10], ["dex", 10], ["luk", 10]];

  const ACCOUNT = "midgard-account-v1";
  const ACC_KEYS = ["upgrades", "upgrades_off", "sage", "sage_off", "tower_top"];
  const CURSES = ((DB.UPGRADE_SECTIONS || []).find((x) => x.ids.includes("doom")) || { ids: [] }).ids;
  const maxed = (t) => Object.fromEntries(Object.entries(t).map(([k, u]) => [k, u.max]));
  const accountDefault = () => ({ upgrades: maxed(DB.UPGRADES), upgrades_off: [...CURSES], sage: maxed(DB.SAGE_UPGRADES), sage_off: [], tower_top: 100 });
  const readAccount = () => { try { return Object.assign(accountDefault(), JSON.parse(localStorage.getItem(ACCOUNT) || "{}")); } catch { return accountDefault(); } };
  const saveAccount = () => { try { localStorage.setItem(ACCOUNT, JSON.stringify(Object.fromEntries(ACC_KEYS.map((k) => [k, B[k]])))); } catch { /* private mode: the account lives in this build only */ } };
  const sageOn = (id) => (B.sage_off.includes(id) ? 0 : Math.min(B.sage[id] || 0, (DB.SAGE_UPGRADES[id] || {}).max || 0));
  const upOn = (id) => (B.upgrades_off.includes(id) ? 0 : Math.min(B.upgrades[id] || 0, (DB.UPGRADES[id] || {}).max || 0));
  const KINDS = { normal: "Normal", elite: "Elite", boss: "Boss", mvp: "MVP" };
  const EN_DROWSY = () => ((DB.ENGINES || {}).stagger || {}).DROWSY || 0.5;
  const P = (v) => "+" + +(v * 100).toFixed(1) + "%";
  // [key, label, where it comes from, format]
  const DEBUFFS = [
    ["strip", "Full Strip", "Full Strip: monsters take +strip_taken (bosses only with Full Strip EX)", P],
    ["prey", "Falcon Prey stacks", "Sniper with Steel Crow: +" + K.PREY_DMG * 100 + "% per stack (max " + K.PREY_MAX + ")", P],
    ["hunter", "Hunter's mark", "Arrows only (archer line): basic attack and arrow skills", P],
    ["acid", "Acid / melt", "Acid Terror, Acid Demonstration, Quagmire or the melt effect", P],
    ["fear", "Intimidated", "Intimidate: skill hits only", P],
    ["signum", "Signum Crucis", "Signum Crucis frail (×" + K.SIGNUM_UNDEAD + " on undead/shadow, ×" + DB.SKILLS.signum_crucis_x.boss_frail + " on bosses with EX)", P],
    ["night", "Gloom night", "u_gloom unique: +" + K.U_GLOOM_FRAIL * 100 + "% (bosses +" + K.U_GLOOM_BOSS * 100 + "%)", P],
    ["provoke", "Provoked", "Provoke / Provoke EX vulnerability (the higher of this and an Eswoo mark)", P],
    ["mark", "Eswoo mark", "Eswoo mark + eswoo_vuln", P],
    ["lex", "Lex Aeterna", "Next skill hit ×mult", (v) => "×" + +v.toFixed(2)],
  ];
  const EN_BROKEN = () => ((DB.ENGINES || {}).stagger || {}).BROKEN_DMG || 0;
  function kindOf(t) { if (t.mvp) return "mvp"; if (t.boss) return "boss"; return t.elite ? "elite" : "normal"; }
  const blank = () => ({ name: "", class: "mage", job: "", reborn: true, level: 400, class_level: 30,
    stats: Object.fromEntries(E.STATS.map((s) => [s, { bought: 0, run: 0 }])), skills: {}, plagiarized: [],
    gear: {}, album: [], pacts: [], dishes: [], pet: "", titles: [], homunculus: "", homun_extra: [], altars: {}, blessings: {}, toys: {}, party_buffs: {}, soul_bonds: 0, valhalla: 0, hel_pacts: 0, feathers: 0,
    engine: { frenzy: true, hits_taken: 2 }, powers: [], ammo: "", bank: 0, run_zeny: 0, coins: 0, hel_marks: 0, riding: false, songs: false,
    target: { element: "neutral", boss: false, mvp: false, elite: false, status: "", web: false, danger: 0, tower: false },
    ...readAccount() });
  let B = blank();
  let whatIfRow = ""; // the damage-table row whose what-changes-it panel is open
  let selSkill = "", selRow = "", dtSort = "dps"; // selRow: the damage-table row whose breakdown is open
  const MONSTER_OPTS = Object.entries(DB.MONSTERS).filter(([, m]) => m.hp > 1).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const monsterTag = (m) => { if (m.mvp) return " (MVP)"; if (m.boss != null) return " (boss)"; return m.elite ? " (elite)" : ""; };
  const dash = (v, f) => (v == null ? "—" : f(v));
  const kindName = (t) => { if (t.mvp) return "MVP"; if (t.boss) return "boss"; return t.elite ? "elite" : "normal"; };
  const targetLabel = (t) => [t.monster && DB.MONSTERS[t.monster] ? DB.MONSTERS[t.monster].name : "", kindName(t), t.element || "neutral", t.status || ""].filter(Boolean).join(" · ");

  // ---------- pools ----------
  const job = () => E.jobOf(B);
  function skillPool() {
    const c = DB.CLASSES[B.class], j = job();
    const ids = c.custom ? [...E.snPool(false), ...E.snPool(true)] : [...(c.skills || []), ...(c.passives || []), ...(j.skills || []), ...(j.passives || [])]; // Super Novice: sn_pool
    for (const id of [...ids]) { const ev = DB.EVOLUTIONS[id]; if (ev && ev.to) ids.push(ev.to); }
    return [...new Set(ids)].filter((id) => DB.SKILLS[id]);
  }
  const COPYABLE = [...new Set(Object.values(DB.PLAGIARISM).flat())].filter((id) => DB.SKILLS[id]);
  const copyFrom = {}; for (const [mvp, v] of Object.entries(DB.PLAGIARISM)) for (const id of [].concat(v)) pushTo(copyFrom, id, (DB.MONSTERS[mvp] || {}).name || mvp);
  const snMult = (id) => { const sk = DB.SKILLS[id] || {}, ev = DB.EVOLUTIONS[id]; return (sk.bonus || []).some((f) => (DB.SN_MULT_FIELDS || []).includes(f)) || sk.vuln != null || !!(ev && (DB.SKILLS[ev.to] || {}).vuln != null) || sk.type === "signum"; };
  const copyMax = () => (DB.ROGUE_JOBS.includes(job().id) ? K.PLAGIARISM_ACTIVE : 0) + K.PLAGIARISM_ANY;
  function itemsFor(slot) {
    const kind = SLOT_KIND[slot];
    // the game's can_wear (equipment.gd:919): weapons by weapon_allowed, shields by usable_shield, every other slot open to all
    const mine = (d, id) => B.anyItem || E.canWear(B, id);
    // dual wield (equipment.gd:937 dual_ok / offhand_fits): Assassin line and Kagerou, main hand not katar/huuma
    const main = B.gear.weapon ? E.weaponKind(B.gear.weapon.id) : "";
    const dual = slot === "shield" && (DB.DUAL_JOBS || []).includes(job().id) && main !== "katar" && main !== "huuma";
    return Object.entries(DB.ITEMS).filter(([id, d]) => mine(d, id) && (d.slot === kind || (dual && d.slot === "weapon" && (d.weapon_type === "dagger" || (DB.OFFHAND_KINDS || []).includes(E.weaponKind(id))))))
      .sort((a, b) => a[1].name.localeCompare(b[1].name));
  }
  function cardsFor(it) {
    const d = DB.ITEMS[it.id] || {};
    if (d.wings) return Object.keys(DB.CARDS).filter(E.isMvpCard);
    let kind = d.slot;
    if (d.face) kind = d.slot === "low" ? "" : "head";
    return Object.keys(DB.CARDS).filter((c) => DB.CARDS[c].type === kind).sort((a, b) => DB.CARDS[a].name.localeCompare(DB.CARDS[b].name));
  }
  const opt = (v, label, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? " selected" : ""}>${esc(label)}</option>`;
  const options = (pairs, cur, empty = "— none —") => (empty !== null ? opt("", empty, cur) : "") + pairs.map(([v, l]) => opt(v, l, cur)).join("");
  const name = (t, id) => (DB[t][id] || {}).name || id;
  const lib = (sec, id, label) => `<a href="#/lib/${sec}/${encodeURIComponent(id)}" target="_self">${esc(label)}</a>`;
  const rarityMark = (d) => { if (d.unique) return " ◆"; return d.legendary ? " ★" : ""; };
  const itemLabel = (d) => d.name + rarityMark(d) + (d.job ? " [" + d.job.join("/") + "]" : "");
  const rankWord = (d) => { if (d.unique) return "unique"; return d.legendary ? "legendary" : "rank " + (d.rank ?? "—"); };
  const modsInline = (o) => Object.entries(o || {}).map(([k, v]) => `${sname(k)} ${sval(k, v)}`).join(", ");

  const procTxt = (pr) => (pr ? `${+(pr.chance * 100).toFixed(1)}% → ${name("SKILLS", pr.skill)}` : "");
  function infoOf(kind, id) { // one line of what it does, for the picker and the chips
    if (kind === "card") {
      const c = DB.CARDS[id];
      return [modsInline(c.mods), modsInline(c.effects), c.proc ? "on attack " + procTxt(c.proc) : "", c.proc_hit ? "when hit " + procTxt(c.proc_hit) : ""].filter(Boolean).join(" · ");
    }
    const d = DB.ITEMS[id], src = d.soul_of ? DB.ITEMS[d.soul_of] || {} : d;
    return [modsInline(d.mods), modsInline(src.effects), src.proc ? "on attack " + procTxt(src.proc) : "", src.proc_hit ? "when hit " + procTxt(src.proc_hit) : "", src.lg_skill ? "boosts " + name("SKILLS", src.lg_skill) : ""].filter(Boolean).join(" · ");
  }
  let pick = null; // {kind: "item"|"card"|"album", slot, i, q}
  function openPicker(kind, slot, i) { pick = { kind, slot, i: +i || 0, q: "" }; renderPicker(); }
  function pickIds() {
    if (pick.kind === "item") return itemsFor(pick.slot).map(([id]) => id);
    if (pick.kind === "card") return cardsFor(B.gear[pick.slot]);
    return Object.keys(DB.CARDS).sort((a, b) => DB.CARDS[a].name.localeCompare(DB.CARDS[b].name));
  }
  function pickCur() {
    if (pick.kind === "item") return (B.gear[pick.slot] || {}).id;
    return pick.kind === "card" ? ((B.gear[pick.slot] || {}).cards || [])[pick.i] : "";
  }
  function pickTitle() {
    if (pick.kind === "item") return "Equip: " + pick.slot;
    return pick.kind === "card" ? "Card for " + name("ITEMS", B.gear[pick.slot].id) : "Album card";
  }
  function pickRow(id, d, isCard, cur) {
    const mvp = E.isMvpCard(id) ? " · MVP" : "";
    const tag = isCard ? esc(d.type) + mvp : esc(rankWord(d));
    const desc = d.desc ? '<br><small class="desc">' + esc(d.desc) + "</small>" : "";
    return '<div class="pkrow' + (id === cur ? " sel" : "") + '" data-pkid="' + esc(id) + '"><b>' + esc(isCard ? d.name : itemLabel(d)) + '</b> <span class="tag">' + tag + "</span><br><small>" + esc(infoOf(isCard ? "card" : "item", id)) + "</small>" + desc + "</div>";
  }
  function renderPicker() {
    const box = $("#picker");
    if (!pick) { box.hidden = true; return; }
    const isCard = pick.kind !== "item", T = isCard ? "CARDS" : "ITEMS";
    const words = pick.q.toLowerCase().split(/\s+/).filter(Boolean);
    const ids = pickIds().filter((id) => { const d = DB[T][id], hay = (d.name + " " + infoOf(isCard ? "card" : "item", id) + " " + (d.desc || "") + " " + (d.type || d.slot || "")).toLowerCase(); return words.every((w) => hay.includes(w)); });
    const cur = pickCur(), title = pickTitle();
    box.hidden = false;
    box.innerHTML = `<div class="pk"><div class="row"><b class="grow">${esc(title)}</b><button data-pkclose="1">Close</button></div>
      <input id="pkq" placeholder="Search name, stat or effect (e.g. crit, proc, fire)…" value="${esc(pick.q)}" style="width:100%">
      <div class="pklist">${pick.kind === "album" ? "" : '<div class="pkrow" data-pkid=""><b>— none —</b></div>'}${ids.map((id) => pickRow(id, DB[T][id], isCard, cur)).join("") || '<p class="desc">Nothing matches.</p>'}</div>
      <p class="desc">${ids.length} shown. Words are combined (all must match).</p></div>`;
    const q = $("#pkq"); q.focus(); q.setSelectionRange(q.value.length, q.value.length);
  }
  // a new item starts at its best: max refine and grade, all extra sockets, Perfect potential tiers
  function freshItem(id) {
    const d = DB.ITEMS[id], lg = d.legendary || d.unique;
    const extraOk = !d.wings && !("soul_of" in d) && !(d.face && d.slot === "low");
    const extraMax = lg ? K.SOCKET_MAX_LEGENDARY : K.SOCKET_MAX_EXTRA;
    return { id, slots: d.fixed_slots ?? (lg ? 0 : 3), extra_slots: extraOk ? extraMax : 0,
      refine: d.refine || d.wings ? K.MAX_REFINE : 0, grade: d.slot === "weapon" || DB.GEAR_GRADES[d.slot] ? DB.WEAPON_GRADES.length - 1 : 0, cards: [],
      pot: { lines: [0, 1, 2].map(() => ({ k: "", t: 3, p: true })) } };
  }
  function slotRules() {
    const c = DB.CLASSES[B.class], j = job();
    const jobOn = !!j.id;
    const maxSkills = E.sheet(B).maxSkills;
    // player.gd:1250 max_passives
    const pParts = [[K.MAX_PASSIVES, "base"], [jobOn ? K.JOB_EXTRA_PASSIVES : 0, "job"], [jobOn && B.reborn ? K.TRANS_EXTRA_PASSIVES : 0, "rebirth"], [jobOn ? j.extra_passives || 0 : 0, "job bonus"], [sageOn("passive_slot"), "Secret of the Runes (Sage)"]];
    const aParts = [[K.MAX_SKILLS, "base"], [jobOn ? K.JOB_EXTRA_SKILLS : 0, "job"], [jobOn && B.reborn ? K.TRANS_EXTRA_SKILLS : 0, "rebirth"], [jobOn ? j.extra_skills || 0 : 0, "job bonus"]];
    const maxPassives = c.max_passives != null ? c.max_passives : pParts.reduce((a, [v]) => a + v, 0);
    const ids = Object.keys(B.skills);
    const passives = ids.filter((id) => DB.SKILLS[id].type === "passive").length;
    return { maxSkills, maxPassives, actives: ids.length - passives, passives, copies: B.plagiarized.length, copyMax: copyMax(), multCopies: B.plagiarized.filter(snMult).length, snMults: c.custom ? ids.filter((id) => !B.plagiarized.includes(id) && snMult(id)).length : 0,
      aText: c.max_skills == null ? slotParts(aParts) : "fixed by class", pText: c.max_passives == null ? slotParts(pParts) : "fixed by class" };
  }

  // ---------- render: left ----------
  const jname = (j) => { const x = B.reborn && j.trans ? j.trans : j; return B.female && x.name_f ? x.name_f : x.name; }; // menus.gd:2092 female names
  function bookHtml() {
    if (!["bard", "clown"].includes(job().id)) return "";
    return `<div><label title="Bard / Clown pick a book: songs or dances (Dancer / Gypsy skills and weapons). Default: dances for a female hero (player.gd:5698)">Book</label><select data-k="book">${options([["", "by gender"], ["song", "Songs (Bard / Clown)"], ["dance", "Dances (Dancer / Gypsy)"]], B.book || "", null)}</select></div>`;
  }
  function classLevelHtml(classMax) {
    if (B.reborn) return "";
    return `<div><label title="Only decides how many class points you have (1 every ${K.CLASS_LEVELS_PER_POINT} levels). After rebirth the game always counts Lv${K.REBIRTH_CLASS_MAX_LEVEL}.">Class level ⓘ</label><input type="number" min="1" max="${classMax}" data-k="class_level" value="${B.class_level}"></div>`;
  }
  const ammoLabel = (a) => a.name + " — " + a.element + (a.dot ? " · " + a.dot + " " + DB.AMMO_DOT[a.dot] * 100 + "%" : "");
  function ammoHtml(c) {
    if (!c.ammo) return "";
    const sel = options(Object.entries(DB.AMMO[c.ammo] || {}).map(([k, a]) => [k, ammoLabel(a)]), B.ammo || Object.keys(DB.AMMO[c.ammo] || {})[0], null);
    return `<div class="grow"><label title="Element of the basic attack and arrow skills; elemental ammo: ×(1 + arrow_dmg), ×${1 + K.ENDOW_MATCH} if it matches the weapon element">Ammo (${esc(c.ammo)})</label><select data-k="ammo">${sel}</select></div>`;
  }
  function zenyHtml() {
    if (B.class !== "merchant") return "";
    return `<div><label title="Zeny in the bank: +${K.MERCHANT_BANK_DMG * 100}% damage per ×10 above ${K.MERCHANT_BANK_FROM.toLocaleString("en")} (max +${K.MERCHANT_BANK_MAX * 100}%); also bank-power cart skills">Bank zeny</label><input type="number" min="0" data-k="bank" value="${B.bank || 0}" style="width:110px"></div>
        <div><label title="Zeny carried in this run: cart skills with zeny power (+1 per ${K.CART_ZENY_STEP} zeny, max +${K.CART_ZENY_MAX * 100}%)">Run zeny</label><input type="number" min="0" data-k="run_zeny" value="${B.run_zeny || 0}" style="width:110px"></div>`;
  }
  function ammoRowHtml(c) {
    if (!c.ammo && B.class !== "merchant") return "";
    return `<div class="row">
        ${ammoHtml(c)}
        ${zenyHtml()}
      </div>`;
  }
  function statRowHtml(s, c) {
    const st = ((c.stats || {})[s] || 0) + (B.reborn || c.no_rebirth ? K.REBIRTH_STAT_BONUS : 0);
    const tot = st + (+B.stats[s].bought || 0) + (+B.stats[s].run || 0);
    return `<tr><td><b>${s.toUpperCase()}</b></td><td class="num">${st}</td>
        <td><input type="number" min="0" data-stat="${s}" data-f="bought" value="${B.stats[s].bought}"></td>
        <td><input type="number" min="0" data-stat="${s}" data-f="run" value="${B.stats[s].run}"></td><td class="num"><b>${tot}</b></td></tr>`;
  }
  function characterHtml(c) {
    const jobs = [["", "Base class"]];
    if (c.job2) jobs.push(["main", jname(c.job2)]);
    if (c.job2_alt) jobs.push(["alt", jname(c.job2_alt)]);
    const classMax = B.reborn || c.no_rebirth ? K.REBIRTH_CLASS_MAX_LEVEL : K.CLASS_MAX_LEVEL;
    const lvForPoints = B.reborn ? Math.max(B.class_level, classMax) : Math.min(B.class_level, classMax);
    const points = Math.floor((lvForPoints - 1) / K.CLASS_LEVELS_PER_POINT); // save.gd:1048 points_level
    const bought = E.STATS.reduce((a, s) => a + (+B.stats[s].bought || 0), 0);
    const counted = B.reborn ? " — after rebirth the game counts class Lv" + classMax : " at class Lv" + B.class_level;
    return `<section><h2>Character <span><label class="inl"><input type="checkbox" data-k="anyItem" ${checked(B.anyItem)}> no limits (any class item)</label></span></h2>
      <div class="row">
        <div class="grow"><label>Class</label><select data-k="class">${options(Object.entries(DB.CLASSES).map(([k, v]) => [k, v.name]), B.class, null)}</select></div>
        <div class="grow"><label>Job (from Lv ${K.JOB_CHANGE_LEVEL})</label><select data-k="job">${options(jobs, B.job, null)}</select></div>
        <div><label>Reborn</label><input type="checkbox" data-k="reborn" ${checked(B.reborn)}></div>
        <div><label title="Female heroes get the female job names (Dancer, Gypsy, Oboro) and skill lists where the game has them (player.gd:943-949)">Female</label><input type="checkbox" data-k="female" ${checked(B.female)}></div>
        ${bookHtml()}
        <div><label title="Level reached in this run. Used for: the job change (from Lv ${K.JOB_CHANGE_LEVEL}), proc damage (grows with level), Fists weapons, Mammonite's early bonus.">Run level ⓘ</label><input type="number" min="1" max="9999" data-k="level" value="${B.level}"></div>
        ${classLevelHtml(classMax)}
      </div>
      ${ammoRowHtml(E.sheet(B).cls)}
      <p class="desc">${esc(job().desc || c.desc)} ${lib("classes", B.class, "→ class page")}</p>
      <table class="stattbl"><thead><tr><th>Stat</th><th title="Class start stats + rebirth bonus (${K.REBIRTH_STAT_BONUS} each). Fixed.">Start</th><th title="Permanent class points: 1 every ${K.CLASS_LEVELS_PER_POINT} class levels, kept between runs.">Class points <span class="${bought > points ? "bad" : "desc"}">${bought}/${points}</span></th><th title="Points you pick on level-up during this run.">Run points</th><th>Total</th></tr></thead><tbody>
        ${E.STATS.map((s) => statRowHtml(s, c)).join("")}
      </tbody></table>
      <p class="desc"><b>Start</b> is fixed by class. <b>Class points</b> are the permanent ones you spend in town (${points}${counted}). <b>Run points</b> are the ones you pick on level-up during the run. Each stat gives full value up to the stat cap and ×${K.OVERSTAT_EFF} above it (see Character sheet).</p>
    </section>`;
  }
  function copyNote(id) {
    if (!B.plagiarized.includes(id)) return "";
    return snMult(id) ? ' (copy, <span title="damage-multiplier copy: at most ' + K.PLAGIARISM_MULT_MAX + '">mult</span>)' : " (copy)";
  }
  function skillChip([id, lv]) {
    const sk = DB.SKILLS[id];
    return `<span class="chip ${sk.type === "passive" ? "pas" : ""}" title="${esc(sk.desc)}">${lib("skills", id, sk.name)}${copyNote(id)}
        <input type="number" min="1" data-skill="${id}" value="${lv}"><button class="x" data-rmskill="${id}">×</button></span>`;
  }
  function skillListHtml([lbl, f]) {
    const list = Object.entries(B.skills).filter(([id]) => f(id));
    return `<label style="margin-top:6px">${lbl} skills (${list.length})</label><div class="chips">${list.map(skillChip).join("") || '<span class="desc">none</span>'}</div>`;
  }
  const evolveHtml = ([id]) => `<p class="desc">↑ ${esc(DB.SKILLS[id].name)} can evolve into <button data-evolve="${id}">${esc(name("SKILLS", DB.EVOLUTIONS[id].to))}</button> (level carries over as 1 + (Lv − 5))</p>`;
  function copySlotsText() {
    if (DB.ROGUE_JOBS.includes(job().id)) return K.PLAGIARISM_ACTIVE + " Rogue/Stalker copy slots + " + K.PLAGIARISM_ANY + " global";
    return K.PLAGIARISM_ANY + " global copy slot (Rogue/Stalker get " + K.PLAGIARISM_ACTIVE + " more)";
  }
  function skillsHtml() {
    const pool = skillPool(), rules = slotRules();
    const others = Object.entries(DB.SKILLS).filter(([id]) => !pool.includes(id) && (B.anyItem || COPYABLE.includes(id))).sort((a, b) => a[1].name.localeCompare(b[1].name));
    const canEvolve = Object.entries(B.skills).filter(([id, lv]) => DB.EVOLUTIONS[id] && lv >= K.MAX_SKILL_LEVEL && (B.skills[DB.EVOLUTIONS[id].passive] || B.skills[DB.EVOLUTIONS[id].alt]) && !B.skills[DB.EVOLUTIONS[id].to]);
    const over = rules.actives > rules.maxSkills || rules.passives > rules.maxPassives || rules.copies > rules.copyMax || rules.multCopies > K.PLAGIARISM_MULT_MAX || rules.snMults > K.SN_MULT_MAX;
    const snOver = rules.snMults > K.SN_MULT_MAX ? ', <span class="bad">the game keeps the first ' + K.SN_MULT_MAX + "</span>" : "";
    const snNote = DB.CLASSES[B.class].custom ? ` Super Novice: skills from the first classes (${DB.SN_CLASSES.map((x) => DB.CLASSES[x].name).join(", ")}), at most ${K.SN_MULT_MAX} damage-multiplier skills (${rules.snMults} now${snOver}; game_data.gd:1234 sn_trim).` : "";
    const dropNote = rules.multCopies > K.PLAGIARISM_MULT_MAX ? ' — <span class="bad">the game drops the lowest-level extra ones</span>' : "";
    const addLabel = B.anyItem ? "+ any skill (no limits)" : "+ copied skill (Plagiarism, learned from MVPs)";
    const lists = [["Active", (id) => DB.SKILLS[id].type !== "passive"], ["Passive", (id) => DB.SKILLS[id].type === "passive"]];
    return `<section><h2>Skills <span class="${over ? "bad" : "tag"}">active ${rules.actives}/${rules.maxSkills} · passive ${rules.passives}/${rules.maxPassives} · copies ${rules.copies}/${rules.copyMax}</span></h2>
      <div class="row"><div class="grow"><select id="addskill">${options(pool.filter((id) => !(id in B.skills)).map((id) => [id, DB.SKILLS[id].name + " · " + window.Library.typeLabel(DB.SKILLS[id].type) + (DB.SKILLS[id].evolved ? " (evolved)" : "")]), "", "+ class/job skill")}</select></div>
      <div class="grow"><select id="addplag">${options(others.map(([id, s]) => [id, s.name + " · " + window.Library.typeLabel(s.type) + (copyFrom[id] ? " — from " + copyFrom[id].join(", ") : "")]), "", addLabel)}</select></div></div>
      ${lists.map(skillListHtml).join("")}
      ${canEvolve.map(evolveHtml).join("")}
      <p class="desc">${snNote} Active slots: ${rules.aText}. Passive slots: ${rules.pText}. Copies: ${copySlotsText()}; copies take a normal skill slot, at most ${K.PLAGIARISM_MULT_MAX} damage-multiplier skills (${rules.multCopies} now${dropNote}). Limits only warn.</p>
    </section>`;
  }
  function equipHtml(c) {
    // game_data.gd:13813 loadout_legend_max: 1 base + 1 after rebirth (or no-rebirth class) + 1 per tower "legend" floor
    const towerLeg = Object.entries(DB.TOWER_REWARDS).filter(([f, k]) => k === "legend" && +f <= B.tower_top).length;
    const rebLeg = B.reborn || c.no_rebirth ? K.REBIRTH_LEGEND_SLOTS : 0;
    const legendMax = K.LOADOUT_MAX_LEGENDARY + rebLeg + towerLeg;
    const legTip = `${K.LOADOUT_MAX_LEGENDARY} base + ${rebLeg} rebirth + ${towerLeg} Endless Tower (floors ${Object.entries(DB.TOWER_REWARDS).filter(([, k]) => k === "legend").map(([f]) => f).join("/")}). Faces and souls flagged legendary count too; wings do not.`;
    const pieceMax = K.LOADOUT_BASE + upOn("kafra_cart");
    const worn = Object.values(B.gear).filter(Boolean).map((it) => DB.ITEMS[it.id] || {});
    const pieces = Object.entries(B.gear).filter(([k, it]) => it && !(DB.LOADOUT_FREE_SLOTS || []).includes(k)).length; // save.gd:2553 loadout_pieces
    const nLeg = worn.filter((d) => d.legendary && !d.unique).length, nUq = worn.filter((d) => d.unique).length; // menus.gd:26625
    return `<section><h2>Equipment <span class="${nLeg > legendMax || nUq > K.LOADOUT_MAX_UNIQUE || pieces > pieceMax ? "bad" : "tag"}" title="${esc("Starting gear limits. Pieces: " + K.LOADOUT_BASE + " + Pushcart upgrade; " + (DB.LOADOUT_FREE_SLOTS || []).join(", ") + " are free.")}">starting gear: pieces ${pieces}/${pieceMax} · legendary ${nLeg}/${legendMax} · unique ${nUq}/${K.LOADOUT_MAX_UNIQUE}</span></h2>
      <p class="desc">Legendary slots: ${esc(legTip)}</p>
      ${DB.EQUIP_SLOTS.map(slotHtml).join("")}
      ${setsHtml()}
    </section>`;
  }
  const albumCard = (cid, i) => `<div class="pickbtn">${lib("cards", cid, DB.CARDS[cid].name)} <button class="x" data-rmalbum="${i}">×</button><br><small class="desc">${esc(infoOf("card", cid))}</small></div>`;
  function albumHtml() {
    const cardMax = K.BASE_CARD_SLOTS + upOn("card_slot");
    const warn = B.album.length > cardMax ? '<p class="warn">More album cards than slots (' + K.BASE_CARD_SLOTS + " + Card Album upgrade).</p>" : "";
    return `<section><h2>Album cards <span class="tag">${B.album.length}/${cardMax}</span></h2>
      <div class="row"><button class="pickbtn" data-pkopen="album">+ add album card (search by name or effect)</button></div>
      <div class="cardsl">${B.album.map(albumCard).join("")}</div>
      ${warn}
    </section>`;
  }
  function listSelect(list, table, i, label, info) {
    const opts = options(Object.entries(DB[table]).filter(([k]) => k === B[list][i] || !B[list].includes(k)).map(([k, v]) => [k, info(v)]), B[list][i] || "");
    return `<div class="grow"><label>${label} ${i + 1}</label><select data-list="${list}" data-i="${i}">${opts}</select></div>`;
  }
  const descLine = (table) => (p) => "<b>" + esc(name(table, p)) + "</b>: " + esc(DB[table][p].desc);
  const homunInfo = (v) => modsInline(v.aura);
  function homunHtml() {
    if (!E.homunAllowed(B)) return '<div class="grow desc">Homunculus: needs Call Homunculus (Alchemist / Creator) or a Merchant line wearing the Embryo.</div>';
    const extra = Math.max(0, (E.sheet(B).homunCap || 1) - 1);
    const mut = (B.skills || {}).call_homunculus_x ? " — mutated (Call Homunculus EX): auras ×" + K.MUTATION_AURA : "";
    const extras = B.homunculus ? Array.from({ length: extra }, (_, i) => listSelect("homun_extra", "HOMUNCULI", i, "Extra homunculus", homunInfo)).join("") : "";
    return `<div class="grow"><label title="player.gd:3014 homun_cap: 1, +1 Creator, + homun_extra gear, +1 mutated${esc(mut)}">Homunculus</label><select data-k="homunculus">${options(Object.keys(DB.HOMUNCULI).map((k) => [k, k.replace("homun_", "") + " — aura " + modsInline(DB.HOMUNCULI[k].aura)]), B.homunculus)}</select></div>${extras}`;
  }
  const pactInfo = (v) => v.name + " (" + v.tab + ") — " + modsInline({ ...v.mods, ...v.effects, ...v.per_free });
  const dishInfo = (v) => v.name + " — " + modsInline({ ...v.mods, ...v.effects });
  function pactsHtml() {
    return `<section><h2>Pacts · Food · Pet</h2>
      <div class="row">${[0, 1, 2].map((i) => listSelect("pacts", "PACTS", i, "Pact", pactInfo)).join("")}</div>
      <p class="desc">${B.pacts.filter(Boolean).map(descLine("PACTS")).join("<br>")}</p>
      <div class="row">${[0, 1, 2].map((i) => listSelect("dishes", "RECIPES", i, "Dish", dishInfo)).join("")}</div>
      <p class="desc">${B.dishes.filter(Boolean).map(descLine("RECIPES")).join("<br>")} Dishes active = cook level (max ${K.CHEF_MAX_LEVEL}).</p>
      <div class="row"><div class="grow"><label>Pet</label><select data-k="pet">${options(Object.entries(DB.PETS).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([k, v]) => [k, dishInfo(v)]), B.pet)}</select></div>
        ${homunHtml()}</div>
      <p class="desc">${B.pet ? esc(DB.PETS[B.pet].desc) : ""}</p>
    </section>`;
  }
  function altarRow([id, a]) {
    const karma = ["baldur", "hel"].includes(id) ? " <span class='tag'>Karma ×</span>" : "";
    return `<div class="row tight" title="${esc((a.good || "") + " / " + (a.bad || ""))}"><div class="grow">${esc(a.name)}${karma}<br><small class="desc">${esc(a.good || "")}</small></div><input type="number" min="0" data-altar="${id}" value="${B.altars[id] || 0}"></div>`;
  }
  const blessRow = ([id, t]) => `<div class="row tight"><div class="grow">Tower: ${esc(t.name)}<br><small class="desc">${esc(modsInline(t.mods))}</small></div><input type="number" min="0" data-bless="${id}" value="${B.blessings[id] || 0}"></div>`;
  const toysHtml = () => "<details><summary>Morroc toys (Hell)</summary>" + Object.entries(DB.MORROC_TOYS || {}).map(([id, t]) => `<div class="row tight" title="${esc(t.desc || "")}"><div class="grow">${esc(t.name)}<br><small class="desc">${esc(t.desc || "")}</small></div><input type="number" min="0" max="${t.max || 1}" data-toy="${id}" value="${(B.toys || {})[id] || 0}"></div>`).join("") + "</details>";
  // party buffs (co-op, player.gd:1772): an ally's buff at its level, × its power (default: the ally has no buff power, skills.gd:1669)
  const PARTY_IDS = () => [...Object.keys(DB.PARTY_BUFFS || {}), "ens_drum", "ens_eternal_chaos", "ens_nibelungen", "tarot_card"].filter((id) => DB.SKILLS[id]);
  function partyRow(id) {
    const s = DB.SKILLS[id], pb = (B.party_buffs || {})[id] || {};
    const ens = s.ensemble ? '<span class="tag">ensemble</span> ' : "";
    return `<div class="row tight" title="${esc(s.desc || "")}"><div class="grow">${ens}${esc(s.name)}<br><small class="desc">${esc(modsInline(Object.fromEntries((s.bonus || []).map((k) => [k, s[k]]))) || (s.desc || "").slice(0, 80))}</small></div>
      <input type="number" min="0" max="${s.ensemble ? 1 : 20}" placeholder="Lv" data-party="${id}" data-f="level" value="${pb.level || ""}" style="width:56px">
      <input type="number" min="0" step="0.05" placeholder="${(DB.PARTY_BUFFS || {})[id] ?? 1}" title="the ally's power: PARTY_BUFFS × (1 + buff_power + Grace) × support (DEX)" data-party="${id}" data-f="power" value="${pb.power ?? ""}" style="width:64px"></div>`;
  }
  function partyHtml() {
    const on = Object.values(B.party_buffs || {}).filter((pb) => pb && pb.level > 0).length;
    return `<section><details><summary><h2 style="display:inline">Party buffs (co-op) <span class="tag">${on} on</span></h2></summary>
      <p class="desc">Buffs from allies: their level, and their power (empty = no buff power). Yours at the same level or higher wins.</p>
      <div class="cols2"><div>${PARTY_IDS().map(partyRow).join("")}</div></div></details></section>`;
  }
  function runHtml() {
    return `<section><h2>Run buffs <span class="tag">repeatable — enter how many</span></h2>
      <div class="cols2"><div>${Object.entries(DB.ALTARS).filter(([, a]) => Object.keys(a.mods || {}).length).map(altarRow).join("")}</div>
      <div>${Object.entries(DB.TOWER_BLESSINGS).map(blessRow).join("")}
        <div class="row tight"><div class="grow">Coins picked up<br><small class="desc">+${K.COIN_DMG * 100}% damage and +${K.COIN_CRIT * 100}% crit each, up to your gear's "coins" cap (counted: ${E.sheet(B).coins})</small></div><input type="number" min="0" data-k="coins" value="${B.coins}"></div>
        <div class="row tight"><div class="grow">Hel marks<br><small class="desc">Karma route: damage ×${K.HEL_MARK_DMG} each</small></div><input type="number" min="0" data-k="hel_marks" value="${B.hel_marks}"></div>
        <div class="row tight"><div class="grow">Soul bonds<br><small class="desc">Soul Linker links: +${K.SOUL_BOND_DMG * 100}% damage each, max ${K.SOUL_BOND_MAX}</small></div><input type="number" min="0" data-k="soul_bonds" value="${B.soul_bonds || 0}"></div>
        <div class="row tight"><div class="grow">Valhalla blessings<br><small class="desc">Karma route won (light): +${K.VALHALLA_DMG * 100}% risk damage, +${K.VALHALLA_HP * 100}% HP each</small></div><input type="number" min="0" data-k="valhalla" value="${B.valhalla || 0}"></div>
        <div class="row tight"><div class="grow">Hel pacts<br><small class="desc">Karma route won (dark): +${K.HEL_PACT_DMG * 100}% risk damage each</small></div><input type="number" min="0" data-k="hel_pacts" value="${B.hel_pacts || 0}"></div>
        <div class="row tight"><div class="grow">Valkyrie feathers<br><small class="desc">Purified chests: HP ×${K.FEATHER_HP} each</small></div><input type="number" min="0" data-k="feathers" value="${B.feathers || 0}"></div>
        ${toysHtml()}
        <div class="row tight"><div class="grow">Out of Luck oath<br><small class="desc">rank 1: half Perfect Dodge, −25% Flee; rank 2: none, −50%</small></div><select data-k="oath_unlucky">${[0, 1, 2].map((r) => opt(r, r ? "rank " + r : "off", +B.oath_unlucky || 0)).join("")}</select></div>
        <div class="row tight"><div class="grow">Riding (Peco/Gryphon)</div><input type="checkbox" data-k="riding" ${checked(B.riding)}></div>
        <div class="row tight"><div class="grow">Songs playing</div><input type="checkbox" data-k="songs" ${checked(B.songs)}></div></div></div>
    </section>`;
  }
  const titleBox = ([id, t]) => `<label class="inl"><input type="checkbox" data-title="${id}" ${checked(B.titles.includes(id))}> ${esc(t.name)} (${esc(modsInline(t.effects))})</label>`;
  function titlesHtml() {
    return `<section><h2>Titles <span class="tag">${B.titles.length}</span></h2>
      <details><summary>Pick titles</summary>${Object.entries(DB.TITLES).filter(([, t]) => t.effects).map(titleBox).join("<br>")}</details>
    </section>`;
  }
  function renderLeft() {
    const c = DB.CLASSES[B.class];
    const empty = !Object.keys(B.skills).length && !Object.values(B.gear).some(Boolean);
    $("#left").innerHTML = `
    ${empty ? '<section class="guide"><b>Start here:</b> 1. pick a class (a job from Lv 20) and spend its stat points · 2. add skills · 3. pick gear, cards, pacts and food · 4. set the target on the right. The damage table updates as you go; click a row for its breakdown.</section>' : ""}
    ${characterHtml(c)}

    ${skillsHtml()}

    ${equipHtml(c)}

    ${albumHtml()}

    ${pactsHtml()}

    ${runHtml()}
    ${partyHtml()}

    ${powersHtml()}
    ${engineHtml()}
    ${accountHtml()}
    ${titlesHtml()}`;
  }

  function setPartHtml(lbl, mods, fx, desc, on) {
    const state = on ? '<span class="good">active</span>' : '<span class="desc">not yet</span>';
    return '<div class="' + (on ? "" : "off") + '"><b>' + lbl + "</b> " + state + " — " + esc(modsInline({ ...mods, ...fx })) + '<br><small class="desc">' + esc(desc || "") + "</small></div>";
  }
  const wornIds = () => Object.values(B.gear).filter(Boolean).map((it) => it.id);
  const has = (id) => wornIds().includes(id);
  function setRowHtml(sid, st, cards) {
    const pieces = [...(st.items || []), ...(st.more || [])], n = pieces.filter(has).length;
    const needCards = st.cards || [], nc = needCards.filter((c) => cards.includes(c)).length;
    if (!n && !nc) return "";
    const full = st.more ? 4 : pieces.length;
    const on2 = st.more ? n >= 2 : n === pieces.length && nc === needCards.length, on4 = st.more && n >= 4;
    const cardsTxt = needCards.length ? " · cards " + nc + "/" + needCards.length : "";
    const parts = st.more ? setPartHtml("2 pieces", st.mods, st.effects, st.desc, on2) + setPartHtml("4 pieces", st.full_mods, st.full_effects, st.full_desc, on4) : setPartHtml("Full set", st.mods, st.effects, st.desc, on2);
    return `<div class="setrow"><b>${lib("sets", sid, st.name)}</b> <span class="tag">${n}/${full} pieces${cardsTxt}</span>
        ${parts}
        <small class="desc">Missing: ${pieces.filter((x) => !has(x)).map((x) => esc(name("ITEMS", x))).join(", ") || "—"}</small></div>`;
  }
  function setsHtml() {
    const cards = [...B.album, ...Object.values(B.gear).flatMap((it) => (it && it.cards) || [])];
    const rows = Object.entries(DB.SETS).map(([sid, st]) => setRowHtml(sid, st, cards)).filter(Boolean);
    const active = E.sheet(B).setIds.length;
    if (!rows.length) return "";
    return `<h3 style="margin:12px 0 4px">Sets <span class="tag">${active} bonus${active === 1 ? "" : "es"} active</span></h3>${rows.join("")}`;
  }
  const npcOf = (id) => (DB.TOWN_NPCS || []).find((n) => n.id === id) || { name: id, title: "" };
  function accountRow(kind, id, u) {
    const off = (kind === "up" ? B.upgrades_off : B.sage_off).includes(id), lv = (kind === "up" ? B.upgrades : B.sage)[id] || 0;
    const toggle = (DB.NO_TOGGLE || []).includes(id) ? '<span class="desc" title="always on">—</span>' : '<input type="checkbox" title="on/off (a bought upgrade can be switched off in the game)" data-' + kind + 'on="' + id + '" ' + checked(!off) + ">";
    return `<tr class="${off || !lv ? "off" : ""}"><td>${toggle}</td><td>${esc(u.name)}<br><small class="desc">${esc(u.desc)}</small></td><td><input type="number" min="0" max="${u.max}" data-${kind}="${id}" value="${lv}"></td><td class="num desc">/${u.max}</td></tr>`;
  }
  const towerReward = ([f, r]) => "F" + f + " " + (r === "legend" ? "+1 legendary slot" : "+" + K.TOWER_POWER * 100 + "% dmg & HP");
  function accountHtml() {
    const kafra = (DB.UPGRADE_SECTIONS || [{ name: "All", ids: Object.keys(DB.UPGRADES) }]).map((sec) => '<tr class="grp"><td colspan="4">' + esc(sec.name) + "</td></tr>" + sec.ids.filter((id) => DB.UPGRADES[id]).map((id) => accountRow("up", id, DB.UPGRADES[id])).join("")).join("");
    const sage = Object.entries(DB.SAGE_UPGRADES).map(([id, u]) => accountRow("sage", id, u)).join("");
    const k = npcOf("kafra"), sg = npcOf("sage");
    return `<section><h2>Account <span class="tag">global — shared by every character, saved in this browser</span></h2>
      <div class="row"><div><label>Endless Tower best floor</label><input type="number" min="0" max="200" data-k="tower_top" value="${B.tower_top}"></div>
        <div class="grow desc">Tower rewards: ${Object.entries(DB.TOWER_REWARDS).map(towerReward).join(", ")}.</div>
        <div><button data-acc="max">All bought</button> <button data-acc="none">None</button></div></div>
      <details><summary>${esc(k.name)} — ${esc(k.title)}</summary><table class="uptbl"><thead><tr><th>On</th><th>Upgrade</th><th>Level</th><th></th></tr></thead><tbody>${kafra}</tbody></table></details>
      <details><summary>${esc(sg.name)} — ${esc(sg.title)}</summary><table class="uptbl"><thead><tr><th>On</th><th>Upgrade</th><th>Level</th><th></th></tr></thead><tbody>${sage}</tbody></table></details>
      <p class="desc">Defaults to everything bought and on, with the Challenge curses off. Unchecked = owned but switched off (counts as 0).</p></section>`;
  }
  const powerRow = (id, pw) => `<label class="inl" title="${esc(pw.desc || "")}"><input type="checkbox" data-power="${id}" ${checked((B.powers || []).includes(id))}> ${esc(pw.name || id)} <small class="desc">${esc(modsInline(pw.mods))}</small></label>`;
  function powerGroup([t, label]) {
    const on = B.powers || [], list = Object.entries(DB[t] || {}).filter(([id, pw]) => Object.keys(pw.mods || {}).length || E.MODELLED_POWERS.includes(id));
    if (!list.length) return "";
    return "<details><summary>" + label + " (" + list.filter(([id]) => on.includes(id)).length + "/" + list.length + ")</summary>" + list.map(([id, pw]) => powerRow(id, pw)).join("<br>") + "</details>";
  }
  function powersHtml() {
    const groups = [["SKILL_POWERS", "From skills"], ["LEGEND_POWERS", "From legendary items and skills"], ["PET_POWERS", "From pets"], ["POWER_DROPS", "Picked up on the map"]];
    const on = B.powers || [];
    return `<section><h2>Active powers <span class="tag">${on.length} on — temporary buffs</span></h2>
      ${groups.map(powerGroup).join("")}
      <p class="desc">Buffs that last a few seconds (player.gd:1609). Your own skill/legendary powers grow with gear, card and food buff_power, Grace and, for Provoke/Gospel/Union/Soul Linker spirits, your DEX. Only powers with stat bonuses are listed, plus Heat Barrel (heat stage in Job engine), Critical Explosion (its skill's crit), Maximum Power-Thrust (the forge's temp levels) and the Blacksmith's Tempered Weapon element; each needs its skill or job.</p></section>`;
  }
  const engNum = (k, label, max, hint) => `<div><label title="${esc(hint)}">${label}</label><input type="number" min="0" max="${max}" data-eng="${k}" value="${B.engine[k] ?? (k === "spheres" ? max : 0)}"></div>`;
  const engChk = (k, label, hint) => `<div><label title="${esc(hint)}">${label}</label><input type="checkbox" data-eng="${k}" ${checked(B.engine[k])}></div>`;
  const engVal = (k, label, max, def, hint) => `<div><label title="${esc(hint)}">${label}</label><input type="number" min="0" max="${max}" data-eng="${k}" value="${B.engine[k] ?? def}"></div>`;
  function jobFields(j, f) { // core/job_engines.gd and the job files
    const EN = DB.ENGINES, J = EN.job_engines;
    const sh = E.sheet(B), LK = EN.lord_knight;
    if (j.id === "lord_knight") f.push(engNum("impulse", "Impulse stacks", LK.IMP_MAX, "+" + LK.IMP_DMG * 100 + "% each, Charge Attack +" + LK.CHARGE_PER * 100 + "% each"));
    if (j.id === "lord_knight" || sh.effects.parry > 0) f.push(engNum("edge", "Edge stacks", E.edgeCap(sh.effects), "one per parry (max " + E.edgeCap(sh.effects) + "): Riposte +" + LK.RIPOSTE_EDGE * 100 + "% each" + (j.id === "lord_knight" ? ", every hit +" + LK.EDGE_DMG * 100 + "% each (Lord Knight)" : "")));
    if (j.id === "soul_linker") f.push(engNum("resonance", "Resonance", J.SL_RES_MAX, "spirits ×" + J.SL_POWER + " × (1 + " + J.SL_RES_STEP + " × resonance)"));
    if ((EN.FORGE_JOBS || []).includes(j.id)) f.push(engNum("forge", "Forge: extra temp refine", K.FORGE_MAX_WS, "temporary refine levels on the weapon: its stats at that refine, +" + K.FORGE_SKILL * 100 + "% skill damage per total refine, cart skills +" + J.SMITH_HEAT * 100 + "% per level above the safe/real refine; all hits ×" + J.SMITH_POWER));
    if (j.id === "paladin") f.push(engChk("provoked", "Target provoked", "+" + EN.paladin.PROVOKED_DMG * 100 + "% on your hits"), engChk("cross_mark", "Grand Cross mark", "lg_cross_mark: Grand Cross on a marked target"));
    const sMax = Math.floor(((E.sheet(B).mods) || {}).spheres || 0);
    if (sMax > 0) f.push(engNum("spheres", "Spirit spheres (max " + sMax + ")", sMax, "each: +" + K.SPHERE_ASPD * 100 + "% ASPD and + sphere_power basic damage (default: max)"));
    if (j.id === "stalker") f.push(engNum("loot", "Loot stacks", 99, "+" + EN.thief_arts.LOOT_DMG * 100 + "% each (loot lasts " + EN.thief_arts.LOOT_TIME + " s)"));
    if (j.id === "sniper") f.push(engNum("trap", "Trap stacks", EN.sniper.STACK_MAX, "traps +" + EN.sniper.STACK_DMG * 100 + "% each"));
    if ((j.skills || []).some((x) => DB.SKILLS[x] && DB.SKILLS[x].song)) f.push(engChk("bis", "Bis active", "×" + J.BARD_BIS), engNum("songs_n", "Songs playing", 10, "Arrow Vulcan +" + J.BARD_VULCAN * 100 + "% each, Musical Strike +" + EN.encore.SONG_STRIKE * 100 + "% each"), engNum("notes", "Encore notes on target", (EN.encore || {}).NOTE_MAX || 5, "Musical Strike leaves notes: Dissonance / Scream / Arrow Vulcan +" + EN.encore.NOTE_DMG * 100 + "% per note"));
    if (B.class === "ninja") f.push(engNum("mirrors", "Mirror images", 10, "thrown skills + mult per mirror (Mirror Image X)"), engNum("charms", "Charms", 10, "ninjutsu +" + K.CHARM_DMG * 100 + "% each"));
  }
  function uniqueFields(j, f) { // unique / legendary run state (uniques.gd, legends.gd damage_mult); empty = the game's usual peak
    const fx = E.sheet(B).effects, EN = DB.ENGINES;
    if (Number(fx.kick_fury) > 0) f.push(engVal("kick_streak", "Kick streak", K.KICK_FURY_MAX + K.KICK_CAP_FISTS, "", "+kick_fury per kick landed in a row (" + K.KICK_FURY_TIME + " s window), ×" + K.KICK_FURY_BOSS + " vs bosses; empty = the cap"));
    if (fx.lg_masamune != null) f.push(engVal("masa_calm", "Masamune calm stacks", K.MASA_CALM_STACKS, "", "+" + K.MASA_CALM * 100 + "% per cut in a row without being hit (empty = expected from hits taken/s and dodge)"));
    if (j.id === "paladin" && (B.skills || {}).shield_chain_x) f.push(engVal("chain_store", "Shield Chain EX stored hops", EN.paladin.CHAIN_STORE, EN.paladin.CHAIN_STORE, "one per blocked or reflected hit (paladin.gd:210)"));
    if (fx.u_orc != null) f.push(engVal("orc_near", "Orc Hero Helm: monsters within " + K.U_ORC_RADIUS + " m", 99, 99, "+" + fx.u_orc * 100 + "% each, max +" + K.U_ORC_MAX * 100 + "%"));
    if (fx.u_reaper != null) f.push(engVal("souls", "Book of the Dead: souls", fx.u_reaper, fx.u_reaper, "+" + K.U_SOUL_DMG * 100 + "% damage each"));
    if (fx.u_tiger != null) f.push(engVal("tiger", "Tiger Footskin fury (with Tiger Rush on)", K.U_TIGER_FURY_MAX, 0, "+" + K.U_TIGER_FURY_DMG * 100 + "% each while the Tiger Rush power is active (Active powers)"));
    if (fx.lg_track != null) f.push('<div><label title="Crimson Bolt: +' + fx.lg_track * 100 + '% on the marked target">Target marked (Crimson Bolt)</label><input type="checkbox" data-eng="lg_mark" ' + checked(B.engine.lg_mark ?? true) + "></div>");
    if (fx.lg_bash != null) f.push(engVal("bash_kills", "Mysteltainn: Bash kills", 99999, K.LG_BASH_AT, "Bash +(kills / " + K.LG_BASH_AT + ")^" + K.LG_BASH_POW));
    if (fx.lg_berserk != null) f.push(engVal("lg_fury", "Berserk Knuckle fury", K.LG_FURY_MAX, K.LG_FURY_MAX, "combo skills +" + K.LG_FURY_STEP * 100 + "% each"));
  }
  function engineHtml() {
    const j = job(), f = [];
    jobFields(j, f);
    f.push(engNum("hits_taken", "Hits taken/s", 20, "when-hit procs and Vengeance stacks (default 2)"));
    if (Number(E.sheet(B).effects.reflect) > 0) f.push(engVal("danger_level", "Danger level (hits taken)", K.DANGER_MAX, "", "the hit cap of mob_hit_cap: empty = the target's danger, or " + K.DANGER_HELL_FROM + " (Hell 1) for 4+ / Hell"),
      engVal("hit_over", "Hit size (× the cap)", 99, 1, "how many times the hit cap the raw hit is; Reflect Shield grows softly past 1 (reflect_over)"));
    f.push(engNum("crowd_n", "Horde: monsters per group", 200, "0 or 1 = one target; else the damage table adds Crowd DPS: each row's monster-hits per cast from its targeting code (area, arc, line, bounces, splash, cleave)"),
      engNum("crowd_r", "Horde: group radius m", 50, "empty = packed bodies, 0.5 × √(n / 0.9)"),
      '<div><label title="where you stand: inside the group (areas around you cover it from the middle) or at its edge">Horde: you stand</label><select data-eng="crowd_at">' + ["inside", "edge"].map((x) => '<option value="' + x + '"' + ((B.engine.crowd_at || "inside") === x ? " selected" : "") + ">" + x + "</option>").join("") + "</select></div>");
    f.push(engNum("kills_per_sec", "Kills per second", 99, "monsters you kill per second: Megingjard Thor stacks, Bone Helm skeletons, Beelzebub brood flies (0 = not counted)"));
    f.push(engNum("fight_time", "Fight length s (burn heat)", 600, "burns heat up while they last: the damage table averages the heat over this many seconds (empty = 30)"));
    uniqueFields(j, f);
    if (B.pacts.includes("vengeance")) f.push(engNum("vengeance", "Vengeance stacks", DB.PACTS.vengeance.vengeance.max, "default: max while you are being hit"));
    f.push(engChk("moving", "Moving", "Sleipnir gallop needs you moving; Heat Barrel needs you standing still"));
    if ((B.powers || []).includes("heat_barrel")) f.push(engVal("heat_stage", "Heat Barrel stage", 10, 10, "0-10, grows while standing still (default 10: red-hot)"));
    f.push(engChk("frenzy", "Berserk frenzy", "Berserk: a monster within " + K.BERSERK_RANGE + " m keeps the frenzy on (full ASPD and damage, max HP ×" + K.BERSERK_HP + ")"), engNum("spear", "Spear stacks", 5, "spear stacks (max 5): every skill + spear_conc each, lance skills + spear_stack each"));
    return `<section><h2>Job engine <span class="tag">in-run state</span></h2><div class="row">${f.join("")}</div><p class="desc">Multipliers from core/job_engines.gd and the job files; they build up during a run, so you set the state. See the breakdown of each skill.</p></section>`;
  }
  // one equipment slot: the picker button and, when worn, its refine / grade / sockets / potentials
  function tierSelect(slot, it) { return `<div><label>Slots (tier)</label><select data-g="${slot}" data-f="slots">${[0, 1, 2, 3].map((n) => opt(n, n + " · ×" + DB.ITEM_TIERS[n].mult, it.slots)).join("")}</select></div>`; }
  function extraSelect(slot, it, d) {
    const max = d.legendary || d.unique ? K.SOCKET_MAX_LEGENDARY : K.SOCKET_MAX_EXTRA;
    return `<div><label>Extra sockets</label><select data-g="${slot}" data-f="extra_slots">${Array.from({ length: max + 1 }, (_, n) => opt(n, String(n), it.extra_slots || 0)).join("")}</select></div>`;
  }
  function endowSelect(slot, it, d) { return `<div><label title="Weapon endow (bought element, ${K.ENDOW_PRICE.toLocaleString("en")} zeny): element of the basic attack and of melee skills without an element">Endow</label><select data-g="${slot}" data-f="endow">${options((DB.ENDOW_ELEMENTS || []).map((e) => [e, e]), it.endow || "", "— " + (d.element || "neutral") + " —")}</select></div>`; }
  function helBox(slot, it) { return `<div><label title="Awaken with Hel's Requiem at the Valkyrie: base bonuses ×${K.HEL_WINGS_MULT} (not ${(DB.HEL_WINGS_KEEP || []).join(", ")})">Awakened (Wings of Hel)</label><input type="checkbox" data-g="${slot}" data-f="hel" ${checked(it.hel)}></div>`; }
  function refineInput(slot, it) { return `<div><label>Refine</label><input type="number" min="0" max="${K.MAX_REFINE}" data-g="${slot}" data-f="refine" value="${it.refine || 0}"></div>`; }
  function gradeSelect(slot, it) { return `<div><label>Grade</label><select data-g="${slot}" data-f="grade">${DB.WEAPON_GRADES.map((g, i) => opt(i, i ? g.name : "—", it.grade || 0)).join("")}</select></div>`; }
  function traitSelect(slot, it) {
    const tier = Math.min(3, it.slots);
    return `<div class="grow"><label>Purple trait (tier ${tier})</label><select data-g="${slot}" data-f="trait">${options(Object.entries(DB.PURPLE_TRAITS).map(([k, v]) => [k, v.name + " — " + modsInline(E.traitFx(k, tier))]), it.trait || "")}</select></div>`;
  }
  function cardButton(slot, it, i) {
    const cid = (it.cards || [])[i];
    const body = cid ? esc(DB.CARDS[cid].name) + '<br><small class="desc">' + esc(infoOf("card", cid)) + "</small>" : '<span class="desc">— empty —</span>';
    return `<button class="pickbtn" data-pkopen="card" data-slot2="${slot}" data-i="${i}"><b>Card ${i + 1}:</b> ${body}</button>`;
  }
  const potLabel = (v) => v.text.replace("%s%%", "X%").replace("%s", "X") + "  (" + v.vals.map((x) => +(x * 100).toFixed(1)).join(" / ") + ")";
  function potTier(l) {
    if (!l) return 4;
    return l.p ? 4 : l.t || 3;
  }
  function potRow(slot, lines, i) {
    const head = i ? "" : "<label>Star potential (value per tier: Rare / Epic / Legendary / Perfect)</label>";
    const tiers = [1, 2, 3, 4].map((t) => opt(t, t === 4 ? "Perfect" : DB.POTENTIAL_TIERS[t - 1].name, potTier(lines[i]))).join("");
    return `<div class="row tight"><div class="grow">${head}<select data-pot="${slot}" data-i="${i}" data-f="k">${options(Object.entries(DB.POTENTIAL_LINES).map(([k, v]) => [k, potLabel(v)]), (lines[i] || {}).k || "", "— line " + (i + 1) + " —")}</select></div>
          <div>${i ? "" : "<label>Tier</label>"}<select data-pot="${slot}" data-i="${i}" data-f="t">${tiers}</select></div></div>`;
  }
  function slotControls(slot, it, d) {
    const canTier = !d.legendary && !d.unique && !d.wings && !("soul_of" in d) && !("fixed_slots" in d);
    const extraOk = !d.wings && !("soul_of" in d) && !(d.face && d.slot === "low");
    return [canTier ? tierSelect(slot, it) : "", extraOk ? extraSelect(slot, it, d) : "", d.slot === "weapon" && slot === "weapon" ? endowSelect(slot, it, d) : "", d.wings ? helBox(slot, it) : "",
      d.refine || d.wings ? refineInput(slot, it) : "", d.slot === "weapon" || DB.GEAR_GRADES[d.slot] ? gradeSelect(slot, it) : "", canTier && (it.slots || 0) >= 1 ? traitSelect(slot, it) : ""];
  }
  function slotExtra(slot, it, d) {
    const sockets = E.sockets(it), lines = (it.pot && it.pot.lines) || [];
    const growth = d.refine || d.wings ? "<details><summary>Growth by refine at this tier</summary>" + growthTable(it) + "</details>" : "";
    const ctl = slotControls(slot, it, d);
    const cards = sockets ? '<div class="cardsl">' + Array.from({ length: sockets }, (_, i) => cardButton(slot, it, i)).join("") + "</div>" : "";
    const pots = "soul_of" in d ? "" : [0, 1, 2].map((i) => potRow(slot, lines, i)).join("");
    const desc = d.desc || ("soul_of" in d ? (DB.ITEMS[d.soul_of] || {}).desc : "");
    return `<div class="sub">
        <div class="row">
        ${ctl[0]}
        ${ctl[1]}
        ${ctl[2]}
        ${ctl[3]}
        ${ctl[4]}
        ${ctl[5]}
        ${ctl[6]}
        </div>
        ${cards}
        ${pots}
        <p class="desc">${esc(desc)} ${lib("items", it.id, "→ item page")}</p>
        <p class="desc">Now: ${esc(modsInline(E.itemMods(it)))}</p>${growth}</div>`;
  }
  function slotHtml(slot) {
    const it = B.gear[slot];
    const d = it ? DB.ITEMS[it.id] || {} : null;
    const worn = it && d;
    const extra = worn ? slotExtra(slot, it, d) : "";
    const label = worn ? "<b>" + esc(itemLabel(d)) + '</b><br><small class="desc">' + esc(infoOf("item", it.id)) + "</small>" : '<span class="desc">— none — (click to choose)</span>';
    return `<div class="slot"><div class="row" style="margin:0"><div class="name">${slot}</div>
      <div class="grow"><button class="pickbtn" data-pkopen="item" data-slot2="${slot}">${label}</button></div></div>${extra}</div>`;
  }
  function growthTable(it) {
    const rows = [];
    for (let r = 0; r <= K.MAX_REFINE; r++) rows.push([r, E.itemMods({ ...it, refine: r, cards: [] })]);
    const keys = [...new Set(rows.flatMap(([, m]) => Object.keys(m)))];
    const head = keys.map((k) => "<th>" + esc(sname(k)) + "</th>").join("");
    const body = rows.map(([r, m]) => '<tr class="' + (r === (it.refine || 0) ? "sel" : "") + '"><td>+' + r + "</td>" + keys.map((k) => '<td class="num">' + sval(k, m[k]) + "</td>").join("") + "</tr>").join("");
    return `<div class="scroll"><table><thead><tr><th>Refine</th>${head}</tr></thead><tbody>${body}</tbody></table></div><p class="desc">Includes tier, potentials, two-hand bonus and grade; cards excluded.</p>`;
  }

  // ---------- render: right ----------
  function renderRight() {
    const sh = E.sheet(B);
    const t = B.target;
    if (!B.skills[selSkill]) selSkill = ""; // the damage table picks the top skill row then
    $("#right").innerHTML = `
    ${targetHtml(sh, t)}

    ${sheetHtml(sh, t)}

    ${damageTableHtml(sh, t)}

    ${analysisHtml(sh)}`;
  }
  // ---------- target ----------
  const BOSS_STATES = [["", "none"], ["stun", "Broken (Poise full, stunned)"], ["freeze", "Frost mark (wind hits as vs water)"], ["stone", "Stone mark (fire hits as vs earth)"]];
  const MOB_STATES = [["", "none"], ["stun", "Stun"], ["freeze", "Frozen (→ water)"], ["stone", "Stone curse (→ earth)"], ["sleep", "Sleep (sure crit)"]];
  const dangerLabel = (d) => (d ? "D" + d + " (+" + DB.EARLY_DANGER_DMG[d] * 100 + "% yours)" : "4+ / Hell");
  function debuffCell([k, label, how, fmtv], dv, t) {
    const v = dv[k], has = v > 0 && !(k === "lex" && v <= 1);
    const input = k === "prey" ? '<input type="number" min="0" max="' + K.PREY_MAX + '" data-t="prey" value="' + (t.prey || 0) + '">' : '<input type="checkbox" data-t="' + k + '" ' + checked(t[k]) + ">";
    return '<div><label title="' + esc(how) + '">' + label + ' <span class="' + (has ? "good" : "desc") + '">' + (has ? fmtv(v) : "") + "</span></label>" + input + "</div>";
  }
  function drowsyHtml(t) {
    if (!t.boss) return "";
    return `<div><label title="Poise at least ${(EN_DROWSY() * 100).toFixed(0)}% full: your dream_vuln applies (if no other status)">Drowsy (Poise ½+)</label><input type="checkbox" data-t="drowsy" ${checked(t.drowsy)}></div>`;
  }
  function targetHtml(sh, t) {
    const dv = E.debuffValues(sh, t);
    return `<section><h2>Target</h2>
      <div class="tgrid">
        <div><label title="Pick a monster of the game: its element and kind fill in (the meter for the damage table)">Monster</label><select data-t="monster">${opt("", "— any —", t.monster || "")}${MONSTER_OPTS.map(([id, m]) => opt(id, m.name + monsterTag(m), t.monster || "")).join("")}</select></div>
        <div><label>Monster kind</label><select data-t="kind">${Object.entries(KINDS).map(([k, l]) => opt(k, l, kindOf(t))).join("")}</select></div>
        <div><label>Element</label><select data-t="element">${DB.ELEMENT_ORDER.map((e) => opt(e, e, t.element)).join("")}</select></div>
        <div><label>${t.boss ? "Boss state" : "Hard status (one at a time)"}</label><select data-t="status">${(t.boss ? BOSS_STATES : MOB_STATES).map(([v, l]) => opt(v, l, t.status)).join("")}</select></div>
        <div><label>Danger</label><select data-t="danger">${[0, 1, 2, 3].map((d) => opt(d, dangerLabel(d), +t.danger)).join("")}</select></div>
      </div>
      <div class="tgrid">
        <div><label title="Poison corrosion: every stack makes all your hits stronger">Poison stacks</label><input type="number" min="0" max="999" data-t="poison_stacks" value="${t.poison_stacks || 0}"></div>
        <div><label>Burning</label><input type="checkbox" data-t="burning" ${checked(t.burning)}></div>
        <div><label>Bleeding</label><input type="checkbox" data-t="bleeding" ${checked(t.bleeding)}></div>
        <div><label title="Fire/wind... hits on webbed targets">Spider Web</label><input type="checkbox" data-t="web" ${checked(t.web)}></div>
        <div><label title="Caught in a trap: your trap_vuln applies">Trapped</label><input type="checkbox" data-t="trapped" ${checked(t.trapped)}></div>
        <div><label title="Holy hits +${K.JUDGMENT_PER * 100}% per stack">Judgment stacks</label><input type="number" min="0" max="99" data-t="judgment" value="${t.judgment || 0}"></div>
        <div><label title="Tower runs ignore the early-danger bonus">Tower run</label><input type="checkbox" data-t="tower" ${checked(t.tower)}></div>
        ${drowsyHtml(t)}
      </div>
      <label>Debuffs on the target (the value shows when this build has a source for it)</label>
      <div class="tgrid">${DEBUFFS.map((d) => debuffCell(d, dv, t)).join("")}</div>
      <details><summary>What do these mean?</summary><p class="desc">
        <b>Normal</b>: a horde monster. <b>Elite</b>: a stronger monster from map events; your "vs boss/elite" bonuses hit it, boss-only rules don't.
        <b>Boss</b>: anything with boss AI — field bosses such as Angeling or Eddga and every MVP; skills' boss multipliers and vs-boss bonuses apply, Coma does not, and a stunned boss is <b>Broken</b> (+${EN_BROKEN() * 100}% damage, + your wing bonus; "punish" skills ×${1 + K.PUNISH_DMG}).
        <b>MVP</b>: the map's final boss (it is also a boss); adds your "vs MVP" bonus.<br>
        Bosses never take a status: stun, freeze, stone and sleep fill their Poise, a full Poise makes them Broken (stunned), and freeze/stone leave a mark instead. Asleep monsters always take a critical hit (not DoTs). A normal monster has one hard status at a time. Frozen counts as <b>water</b> and Stone curse as <b>earth</b> for your element, and both take at least ×${K.STATUS_SHATTER}. Any hard status triggers your status_vuln. Poison, burn and bleed run on their own and stack with it (Pact of Agony counts them).</p></details>
    </section>`;
  }
  function sheetHtml(sh, t) {
    const dd = E.defence(sh, t || {}); // player.gd:4464 _take_damage, a plain hit of this target at its hit cap
    const ddTip = dd.steps.map(([l, v]) => l + " ×" + v.toFixed(3)).join("; ") + "; " + pct(1 - dd.through) + " parried / dodged / blocked";
    return `<section><h2>Character sheet</h2><div class="cols2">
      <div class="kv">
        <span title="Each stat's effective value is in Build analysis">Stat cap (full value)</span><span>${sh.statCap}</span><span>Max HP</span><span>${fmt(sh.maxHp)}</span><span>Regen /s</span><span>${sh.regen.toFixed(2)}</span>
        <span>Move</span><span>${sh.move.toFixed(2)} (cap ${sh.moveCap})${sh.gallop > 0 ? " · gallop +" + pct(sh.gallop) : ""}</span>
        <span>Def / damage cut</span><span>${fmt(sh.armor)} / ${pct(Math.max(0, sh.armor) / (Math.max(0, sh.armor) + K.DEF_K))}</span>
        <span title="${esc(ddTip)}">Taken per hit / hits to go down</span><span>${fmt(dd.perHit)} / ${dd.hitsToGoDown.toFixed(1)}</span>
        <span>Flee / Lucky</span><span>${pct(Math.min(K.FLEE_CAP, sh.dodgeRaw))} / ${pct(Math.min(K.PERFECT_DODGE_CAP, sh.pdodgeRaw))}</span>
        <span>Job</span><span>${esc(sh.job.name || "—")}</span>
      </div>
      <div class="kv">
        <span>Damage multiplier</span><span>×${fmt(sh.dmgMult)}</span><span>Skill damage amp</span><span>×${fmt(sh.skillAmp)}</span>
        <span>Skill base (overflow)</span><span>×${fmt(sh.skillBase)}</span><span>Crit</span><span>${pct(sh.crit)} · ×${fmt(sh.critDmg)}${sh.ultra ? " ultra" : ""}</span>
        <span>Area</span><span>×${fmt(sh.areaMult)}</span><span>Haste (soft)</span><span>${pct(sh.softHaste)}</span>
        <span>Attacks/s · hits</span><span>${(1 / sh.attackDelay).toFixed(2)} · ×${sh.swing.toFixed(2)}</span>
        <span>Basic / proc mult</span><span>×${fmt(sh.basicMult)} / ×${fmt(sh.procMult)}</span>
        <span>Sets · harmony</span><span>${sh.setIds.map((s) => esc(E.setPart(s).name)).join(", ") || "—"}${sh.harmony ? " · Lv" + sh.harmony : ""}</span>
      </div></div>
      ${sh.notes.map((n) => '<p class="warn">' + esc(n) + "</p>").join("")}
    </section>`;
  }
  // ---------- skill table + breakdown of the selected skill ----------
  const stepRow = ([l, v], i) => "<tr><td>" + esc(l) + "</td><td>" + (i ? "×" + fmt(v) : fmt(v)) + "</td></tr>";
  function dragonTailHtml(sh, sel, t) {
    const dt = E.dragonTail(sh, sel.id, B.skills[sel.id], t);
    if (!dt) return "";
    return `<h3>Dragon Tail (Gunslinger marks)</h3><table><tbody><tr><td>Blast per marked enemy (fire, area)</td><td class="num">${fmt(dt.perMark)}</td></tr><tr><td>Marked boss at ${K.CRIMSON_BOSS_STACKS} stacks</td><td class="num">${fmt(dt.boss)}</td></tr></tbody></table><p class="desc">Gun skills mark what they hit (up to ${dt.max} marks); the next gun skill cast at least ${dt.gap}s later detonates every mark for ${K.DRAGON_TAIL_MULT} × its damage.</p>`;
  }
  function reactionsHtml(sh, sel, t) {
    if (!sel.comboOn) return "";
    const list = E.reactions(sh, sel.id, B.skills[sel.id], t).map((r) => "<tr><td>" + esc(r.name) + ' <span class="desc">' + esc(r.shape) + '</span></td><td class="num">' + fmt(r.hit) + "</td></tr>").join("");
    return `<h3>Elemental reactions after ${esc(DB.SKILLS[sel.id].name)}</h3><table><tbody>${list}</tbody></table><p class="desc">Hit 1 marks the target, a different element detonates it: hit base ÷ boss-type mults × ${K.COMBO_MULT} × (1 + combo_dmg) × factor, then it hits again as neutral with your INT skill multiplier (expected, with crits). Max ${K.COMBO_CAP} reactions per 0.1 s.</p>`;
  }
  function extraSteps(sh, sel) { // the rows after "crit" in the breakdown
    const odin = sel.odin;
    return {
      after: sel.after === 1 ? "" : "<tr><td>early danger bonus</td><td>×" + fmt(sel.after) + "</td></tr>",
      coma: sel.coma > 1 ? "<tr><td>Coma (u_coma) expected on non-bosses</td><td>×" + fmt(sel.coma) + " (in Expected)</td></tr>" : "",
      echo: sel.echo ? "<tr><td>Encyclopedia echo 0.5 s later</td><td>+" + sel.echo * 100 + "% of each hit (in DPS)</td></tr>" : "",
      odin: odin ? "<tr><td>Judgement of Odin (Gungnir): skill damage ×" + K.GUNGNIR_MULT + ", radius " + K.GUNGNIR_RADIUS + " × √area, " + odin.per + " per cast</td><td>" + fmt(odin.hit) + " expected (in DPS)</td></tr>" : "",
      notes: (sel.notes || []).map(([l, v]) => "<tr><td>" + esc(l) + "</td><td>" + esc(v) + "</td></tr>").join(""),
      combo: sel.comboOn ? "<tr><td>elemental reaction (other element after this one)</td><td>≈ hit ÷ boss-type mults × " + K.COMBO_MULT + " × (1 + combo_dmg " + pct(sh.effects.combo_dmg || 0) + ")</td></tr>" : "",
    };
  }
  function breakdownHtml(sh, t, sel) {
    if (!sel) return "";
    const x = extraSteps(sh, sel);
    return `<h3>${esc(DB.SKILLS[sel.id].name)} — breakdown${sel.comboOn ? ' <span class="tag">combo</span>' : ""}</h3>
      <table class="steps"><tbody>
        ${sel.steps.map(stepRow).join("")}
        <tr><td>damage multiplier (dmg_mult)</td><td>×${fmt(sel.dmgMult)}</td></tr>
        <tr><td>skill_mult_for (stats × skill amp × card bonus)</td><td>×${fmt(sel.kind)}</td></tr>
        <tr><td>element ${esc(sel.element)} → ${esc(t.element)}</td><td>×${fmt(sel.el)}</td></tr>
        ${x.after}
        <tr><td><b>normal hit</b></td><td><b>${fmt(sel.normal)}</b></td></tr>
        <tr><td>crit ×${fmt(sh.critDmg)}${sh.ultra ? " ×1.25 ultra" : ""}, chance ${pct(sh.crit)}</td><td>${fmt(sel.crit)}</td></tr>
        ${x.coma}
        ${x.echo}
        ${x.odin}
        ${x.notes}
        ${x.combo}
        <tr><td>cooldown</td><td>${sel.cd == null ? "—" : sel.cd.toFixed(2) + " s"}</td></tr>
        <tr><td>multi-cast chance</td><td>${pct(sel.double)}</td></tr>
      </tbody></table>
      ${dotRows(E.dots(sh, sel.id, B.skills[sel.id], t))}
      ${dragonTailHtml(sh, sel, t)}
      ${reactionsHtml(sh, sel, t)}
      <p class="desc">${esc(DB.SKILLS[sel.id].desc)} · how it hits: <b>${esc(window.Library.typeLabel(DB.SKILLS[sel.id].type))}</b> ${lib("skills", sel.id, "→ skill page")}</p>`;
  }
  // ---------- build analysis: computed caps first, then every other key present in mods/effects ----------
  const effKey = (k) => { if (k === "max_hp_pct") return "max_hp"; return k === "aspd" ? "aspd_val" : k; };
  function sourcesHtml(k, sources) {
    if (!sources.length) return '<span class="desc">from stats</span>';
    return "<details><summary>" + sources.length + " source" + (sources.length === 1 ? "" : "s") + "</summary>" + sources.map(([s, v]) => '<div class="src"><span>' + esc(s) + "</span><span>" + sval(k, v) + "</span></div>").join("") + "</details>";
  }
  function analysisRow(sh, marg, k) {
    const a = sh.analysis[k], info = DB.STAT_INFO[k] || {};
    const total = a ? a.value : (sh.mods[k] ?? sh.effects[k]);
    const st = STATUS_LABEL[a ? a.status : "ok"];
    const sources = Object.entries({ ...(sh.src.m[k] || {}), ...(sh.src.f[k] || {}) }).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
    return `<tr><td>${lib("stats", k, sname(k))}<br><small class="desc">${esc(info.category || (a ? "Derived" : ""))}</small></td>
        <td class="num">${sval(k, total)}</td><td class="num">${a ? sval(effKey(k), a.effective) : "—"}</td>
        <td><span class="${st[1]}">${a ? st[0] : "—"}</span><br><small class="desc">${esc(a ? a.note : info.cap || "")}</small></td>
        <td class="num">${marg[k] == null ? "" : (marg[k] * 100).toFixed(2) + "%"}</td>
        <td>${sourcesHtml(k, sources)}</td></tr>`;
  }
  function analysisHtml(sh) {
    const marg = selSkill ? E.marginal(B, selSkill, MARGINAL) : {};
    const an = sh.analysis;
    const keys = [...new Set([...Object.keys(an), ...Object.keys(sh.mods), ...Object.keys(sh.effects)])].filter((k) => an[k] || (sh.mods[k] || sh.effects[k]));
    return `<section><h2>Build analysis <span class="tag">marginal = +% damage on ${esc(selSkill ? name("SKILLS", selSkill) : "—")} for +10% (stats +10)</span></h2>
      <div class="scroll"><table class="analysis"><thead><tr><th>Stat</th><th>Total</th><th>Effective</th><th>Cap / returns</th><th>Marginal</th><th>Sources</th></tr></thead><tbody>${keys.map((k) => analysisRow(sh, marg, k)).join("")}</tbody></table></div>
    </section>`;
  }

  const dotRow = (d) => "<tr><td>" + d.kind + ' <span class="desc">' + pct(d.chance) + ' chance</span></td><td class="num">' + fmt(d.total) + (d.perSec ? "/s" : "") + '</td></tr><tr><td colspan="2" class="desc">' + esc(d.note) + "</td></tr>";
  function dotRows(list) {
    if (!list.length) return "";
    return `<h3>Damage over time</h3><table><tbody>${list.map(dotRow).join("")}</tbody></table>`;
  }
  function basicDetail(sh, t) {
    const ba = E.basicAttack(sh, t);
    const cleave = ba.cleaveN ? ba.cleaveN + " extra targets × " + fmt(ba.cleavePer) : "—";
    return `<h3>Basic attack — breakdown <span class="tag">${ba.ranged ? "ranged" : "melee"} · ${esc(ba.element)}</span></h3>
      <div class="cols2"><div class="kv">
        <span>Basic attack ATK</span><span>${fmt(ba.atk)}</span><span>Per hit (no crit)</span><span>${fmt(ba.per)}</span>
        <span>Swings/s · hits per swing</span><span>${fmt(ba.swingsPerSec)} · ${ba.hits.toFixed(2)}${ba.power > 1 ? " ×" + ba.power.toFixed(2) + " power" : ""}</span>
        <span>Extra hits (count) · double</span><span>${fmt(ba.extra)} × ${K.BASIC_EXTRA_DMG} · ${fmt(ba.dbl)}</span></div>
      <div class="kv"><span>Cleave (AGI)</span><span>${cleave}</span>
        <span>Proc checks/s</span><span>${fmt(ba.procChecksPerSec)}</span></div></div>
      ${dotRows(E.dots(sh, null, 0, t))}
      <p class="desc">Hits above ${K.MAX_SWING_HITS} per swing turn into power on the ${K.MAX_SWING_HITS} hits (player.gd:3388). Each hit runs damage_enemy with basic_mult; crits averaged.</p>`;
  }
  function summonDetail(sh) {
    const pace = E.summonPace(sh);
    return `<p class="desc">Summons attack faster with your attack speed (interval ×${pace.share.toFixed(2)}, min ${K.SUMMON_ASPD_MIN}; past that ×${pace.hits.toFixed(2)} damage). Damage × (1 + summon_dmg) × ${K.SUMMON_POWER}, then the normal hit chain with +${K.SUMMON_BOSS_DMG * 100}% vs bosses/elites and × swing_hits^${K.SUMMON_OVERFLOW_POW}.</p>`;
  }
  // every damage source in one table (engine damageTable): single expected hit and theoretical DPS on the chosen target
  const crowdX = (r) => (r.crowd == null ? "" : '<br><small class="desc">×' + r.crowd.toFixed(2) + "</small>");
  function engValue(el, v) { // a checkbox keeps true / false, a select its text (horde: inside / edge), a number box a number
    if (el.type === "checkbox") return v;
    return el.tagName === "SELECT" ? el.value : nonNeg(v);
  }
  // what each pact, dish, power and stat does to one row of THIS build (E.whatIf: the relations' measure, on the open build)
  const WI_KINDS = [["pact", "Pacts"], ["dish", "Food"], ["power", "Powers"], ["key", "Stats (at the largest value something gives; open the stat for who gives it)"]];
  function wiLabel(id) {
    const [kind, k] = id.split(":");
    if (kind === "pact") return esc(DB.PACTS[k].name) + (B.pacts.includes(k) ? " (taken)" : "");
    if (kind === "dish") return esc(DB.RECIPES[k].name) + ((B.dishes || []).includes(k) ? " (taken)" : "");
    if (kind === "power") return esc((E.powerDef(k) || {}).name || k);
    return esc((DB.STAT_INFO[k] || {}).name || k);
  }
  const wiX = (x) => "×" + x.toFixed(2);
  function whatIfHtml(t) {
    if (!whatIfRow) return "";
    const list = E.whatIf(B, t, whatIfRow);
    const parts = WI_KINDS.map(([kind, title]) => {
      const rows = list.filter((x) => x.id.startsWith(kind + ":"));
      return rows.length ? "<tr><th colspan=\"3\">" + title + "</th></tr>" + rows.map((x) => "<tr><td>" + wiLabel(x.id) + '</td><td class="num">' + wiX(x.hit) + '</td><td class="num">' + wiX(x.dps) + "</td></tr>").join("") : "";
    }).join("");
    return `<h3>What changes "${esc(whatIfRow)}" in this build</h3><p class="desc">Each pact, dish and power added to this build, and each stat at the largest value something gives, measured with the engine on this build and target (hit / DPS ratio). Anything not listed leaves this row unchanged.</p>
      <div class="scroll"><table class="lib"><tr><th>Changed by</th><th>Hit</th><th>DPS</th></tr>${parts || '<tr><td colspan="3">nothing changes it</td></tr>'}</table></div>`;
  }
  function damageTableHtml(sh, t) {
    const list = E.damageTable(sh, t);
    const text = dtSort === "name" || dtSort === "group";
    list.sort((x, y) => (text ? String(x[dtSort]).localeCompare(String(y[dtSort])) : (y[dtSort] ?? -1) - (x[dtSort] ?? -1)));
    const cur = selectedRow(list);
    if (cur && cur.group === "Skill" && B.skills[cur.id]) selSkill = cur.id; // Build analysis measures this skill
    const total = list.reduce((acc, r) => acc + (r.dps || 0), 0), crowd = list.some((r) => r.crowd != null), crowdTotal = list.reduce((acc, r) => acc + (r.crowdDps || 0), 0);
    const crowdCell = (r) => (crowd ? '<td class="num" title="' + esc(r.crowdRule || "no crowd rule for this row yet: one monster") + '">' + dash(r.crowdDps, fmt) + crowdX(r) + "</td>" : "");
    const th = (k, label) => '<th data-dtsort="' + k + '" class="' + (dtSort === k ? "on" : "") + '">' + label + "</th>";
    const row = (r) => {
      const el = r.element ? ' <span class="tag">' + esc(r.element) + "</span>" : "";
      const note = r.note ? '<br><small class="desc">' + esc(r.note) + "</small>" : "";
      const share = total > 0 && r.dps ? pct(r.dps / total) : "";
      const key = r.group + "|" + (r.id || E.stripNumbers(r.name)); // tools/relations.js rowKey
      const rel = (window.RELATIONS || { sources: {} }).sources[key] ? ' · <a href="#/lib/sources/' + encodeURIComponent(key) + '">what changes it in any build</a>' : "";
      const wi = '<br><button class="link" data-whatif="' + esc(r.name) + '">' + (whatIfRow === r.name ? "hide what changes it" : "what changes it in this build") + "</button>" + rel;
      return '<tr data-dtrow="' + esc(r.name) + '" class="' + (r === cur ? "sel" : "") + '" title="Click for its breakdown"><td><span class="tag">' + esc(r.group) + "</span></td><td>" + esc(r.name) + el + note + wi + '</td><td class="num"><b>' + fmt(r.hit) + '</b></td><td class="num">' + fmt(r.hits)
        + '</td><td class="num">' + dash(r.every, (v) => v.toFixed(2)) + '</td><td class="num">' + dash(r.dps, fmt) + "</td>" + crowdCell(r) + '<td class="num">' + share + "</td></tr>";
    };
    return `<section><h2>Damage table <span class="tag">vs ${esc(targetLabel(t))} · single hit + theoretical DPS</span></h2>
      <div class="scroll"><table class="dmg"><thead><tr>${th("group", "Source")}${th("name", "Damage")}${th("hit", "Single hit")}${th("hits", "Hits")}${th("every", "Every s")}${th("dps", "DPS")}${crowd ? th("crowdDps", "Crowd DPS") : ""}<th>Share</th></tr></thead><tbody>
      ${list.map(row).join("")}
      <tr><td></td><td><b>Total theoretical DPS</b></td><td></td><td></td><td></td><td class="num"><b>${fmt(total)}</b></td>${crowd ? '<td class="num"><b>' + fmt(crowdTotal) + "</b></td>" : ""}<td></td></tr>
      </tbody></table></div>${skippedProcs(sh, t)}${whatIfHtml(t)}
      <p class="desc">Single hit = one expected hit (crits averaged, the target's element, status and debuffs). DPS = hit × hits per cast × casts per second (cooldown, multi-casts, procs' chance and banking, uptime), all on one target; click a row for its breakdown; "—" = no steady rate (reactions need the other element, kill-paced or per-revive effects). Sources run at the same time, so the total is their sum; rows that hit other monsters only are notes.</p>${rowDetail(sh, t, cur)}</section>`;
  }
  const procName = (p) => p.from + " → " + (p.smite ? p.smite + " on " : "") + name("SKILLS", p.skill) + " Lv" + p.lv; // engine procRow's row name
  function procDetail(p) {
    return `<h3>${esc(p.from)} → ${lib("skills", p.skill, name("SKILLS", p.skill))} Lv${p.lv} — breakdown</h3>
      <div class="kv"><span>Chance per ${p.whenHit ? "hit taken (" + (B.engine.hits_taken ?? 2) + " hits taken/s)" : "basic attack hit"}</span><span>${pct(p.odds)}</span>
        <span>Casts/s</span><span>${fmt(p.castsPerSec)}</span><span>Held power (banked triggers)</span><span>×${fmt(p.held)}</span></div>
      <p class="desc">Each skill casts at most once per ${K.PROC_GAP_MS} ms (${K.PROC_GROUND_GAP_MS} ms ground zones); extra triggers are banked and the next cast hits ×(1 + banked)^${K.PROC_HELD_POW}. Proc multiplier = (basic mult + proc_dmg (+ INT part for magic)) × level mult × ${K.PROC_DMG} × (1 + proc_power); owned skills use the better of that and your skill multiplier.</p>`;
  }
  function skippedProcs(sh, t) {
    const list = E.procs(sh, t).filter((p) => p.skipped);
    if (!list.length) return "";
    return '<p class="desc"><b>Procs that do not fire in this build:</b> ' + list.map((p) => esc(p.from) + " → " + lib("skills", p.skill, name("SKILLS", p.skill)) + " (" + esc(p.note) + ")").join("; ") + "</p>";
  }
  // the breakdown of the selected damage-table row (default: your first damaging skill)
  const selectedRow = (list) => list.find((x) => x.name === selRow) || list.find((x) => x.group === "Skill" && x.id === selSkill) || list.find((x) => x.group === "Skill") || list[0];
  function rowDetail(sh, t, r) {
    if (!r) return "";
    const pick = (html) => '<div class="rowdetail" data-of="' + esc(r.name) + '">' + html + "</div>";
    if (r.group === "Skill" && r.id && B.skills[r.id]) { return pick(breakdownHtml(sh, t, E.skillHit(sh, r.id, B.skills[r.id], t))); }
    if (r.group === "Basic" && r.name === "Basic attack") return pick(basicDetail(sh, t));
    if (r.group === "Summon") return pick("<h3>" + esc(r.name) + " — breakdown</h3>" + summonDetail(sh));
    const p = r.group.startsWith("Proc") && E.procs(sh, t).find((x) => !x.skipped && procName(x) === r.name);
    if (p) return pick(procDetail(p));
    return pick("<h3>" + esc(r.name) + '</h3><p class="desc">This row has no breakdown of its own; its rule is in the table.</p>');
  }
  function render() {
    const route = location.hash.startsWith("#/lib") ? "lib" : "builder";
    $("#builder").hidden = route !== "builder"; $("#library").hidden = route !== "lib"; $("#bar").hidden = route !== "builder";
    document.querySelectorAll("[data-route]").forEach((a) => a.classList.toggle("on", a.dataset.route === route));
    if (route === "lib") { const p = location.hash.split("/"); window.Library.render(p[2] || "classes", p[3]); return; }
    renderLeft(); renderRight();
  }
  function loadLink() { // a #b= link (Copy link, or "Open in Builder" on a library page) opens that build
    try { B = fresh(JSON.parse(decodeURIComponent(escape(atob(location.hash.slice(3)))))); selRow = ""; selSkill = ""; } catch { /* bad link */ }
    history.replaceState(null, "", "#/builder");
  }
  window.addEventListener("hashchange", () => { if (location.hash.startsWith("#b=")) loadLink(); render(); });

  // ---------- events ----------
  const nonNeg = (x) => Math.max(0, +x || 0);
  const NUM_KEYS = ["level", "tower_top", "coins", "hel_marks", "class_level", "bank", "run_zeny", "soul_bonds", "valhalla", "hel_pacts", "feathers", "oath_unlucky"];
  const toggled = (list, id, on) => (on ? [...list, id] : list.filter((x) => x !== id));
  function setPot(ds, v) {
    const it = B.gear[ds.pot]; const i = +ds.i; const ls = it.pot.lines;
    ls[i] = ls[i] || { k: "", t: 3, p: true };
    if (ds.f === "k") ls[i].k = v; else { ls[i].t = Math.min(3, +v); ls[i].p = +v === 4; }
    for (let j = 0; j < 3; j++) ls[j] = ls[j] || { k: "", t: 3, p: true };
  }
  function setTarget(ds, v, el) {
    if (ds.t === "monster") { B.target = E.monsterTarget(v, B.target); return; }
    if (ds.t === "kind") {
      B.target.monster = ""; Object.assign(B.target, { boss: v === "boss" || v === "mvp", mvp: v === "mvp", elite: v === "elite" });
      if (B.target.boss && B.target.status === "sleep") B.target.status = "";
      return;
    }
    if (ds.t === "element") B.target.monster = "";
    const numeric = ["danger", "poison_stacks", "judgment", "prey"].includes(ds.t) ? nonNeg(v) : v;
    B.target[ds.t] = el.type === "checkbox" ? v : numeric;
  }
  function setKey(ds, v) {
    B[ds.k] = NUM_KEYS.includes(ds.k) ? nonNeg(v) : v;
    if (ds.k === "class") { B.job = ""; B.skills = {}; B.plagiarized = []; B.gear = {}; }
  }
  // [does this control match, apply its value] in the order the old if / else chain had
  const CHANGES = [
    [(ds) => ds.k, (ds, v) => setKey(ds, v)],
    [(ds) => ds.stat, (ds, v) => { B.stats[ds.stat][ds.f] = nonNeg(v); }],
    [(ds) => ds.skill, (ds, v) => { B.skills[ds.skill] = Math.max(1, nonNeg(v)); }],
    [(ds, v, el) => el.id === "addskill" && v, (ds, v) => { B.skills[v] = 1; }],
    [(ds, v, el) => el.id === "addplag" && v, (ds, v) => { B.skills[v] = 1; B.plagiarized.push(v); }],
    [(ds, v, el) => el.id === "addalbum" && v, (ds, v) => { B.album.push(v); }],
    [(ds) => ds.slot, (ds, v) => { B.gear[ds.slot] = v ? freshItem(v) : null; }],
    [(ds) => ds.g, (ds, v) => { const it = B.gear[ds.g]; it[ds.f] = ["trait", "hel", "endow"].includes(ds.f) ? v : nonNeg(v); }],
    [(ds) => ds.card, (ds, v) => { B.gear[ds.card].cards[+ds.i] = v; }],
    [(ds) => ds.pot, (ds, v) => setPot(ds, v)],
    [(ds) => ds.list, (ds, v) => { B[ds.list][+ds.i] = v; }],
    [(ds) => ds.up, (ds, v, el) => { B.upgrades[ds.up] = Math.min(+el.max, nonNeg(v)); }],
    [(ds) => ds.sage, (ds, v, el) => { B.sage[ds.sage] = Math.min(+el.max, nonNeg(v)); }],
    [(ds) => ds.upon, (ds, v) => { B.upgrades_off = toggled(B.upgrades_off, ds.upon, !v); }],
    [(ds) => ds.sageon, (ds, v) => { B.sage_off = toggled(B.sage_off, ds.sageon, !v); }],
    [(ds) => ds.altar, (ds, v) => { B.altars[ds.altar] = nonNeg(v); }],
    [(ds) => ds.eng, (ds, v, el) => { B.engine[ds.eng] = engValue(el, v); }],
    [(ds) => ds.bless, (ds, v) => { B.blessings[ds.bless] = nonNeg(v); }],
    [(ds) => ds.toy, (ds, v, el) => { B.toys = { ...B.toys, [ds.toy]: Math.min(+el.max, nonNeg(v)) }; }],
    [(ds) => ds.party, (ds, v) => { const pb = { ...(B.party_buffs || {})[ds.party] }; pb[ds.f] = v === "" ? null : nonNeg(v); B.party_buffs = { ...B.party_buffs, [ds.party]: pb }; }],
    [(ds) => ds.power, (ds, v) => { B.powers = toggled(B.powers || [], ds.power, v); }],
    [(ds) => ds.title, (ds, v) => { B.titles = toggled(B.titles, ds.title, v); }],
    [(ds) => ds.t, (ds, v, el) => setTarget(ds, v, el)],
  ];
  function onChange(e) {
    const el = e.target, v = el.type === "checkbox" ? el.checked : el.value;
    if (el.closest("#library")) return;
    const ds = el.dataset, hit = CHANGES.find(([test]) => test(ds, v, el));
    if (!hit) return;
    hit[1](ds, v, el);
    if (ds.k === "tower_top" || ds.up || ds.sage || ds.upon || ds.sageon) saveAccount();
    tidy(); render();
  }
  function tidy() {
    for (const it of Object.values(B.gear)) if (it) it.cards = (it.cards || []).slice(0, E.sockets(it)).map((c) => c || "");
    B.pacts = [...new Set(B.pacts.filter(Boolean))]; B.dishes = [...new Set(B.dishes.filter(Boolean))];
    if (!E.homunAllowed(B)) B.homunculus = "";
  }
  function pickChosen(id) {
    if (pick.kind === "item") B.gear[pick.slot] = id ? freshItem(id) : null;
    else if (pick.kind === "card") B.gear[pick.slot].cards[pick.i] = id;
    else if (id) B.album.push(id);
    pick = null; renderPicker(); tidy(); render();
  }
  function evolve(id) { const lv = B.skills[id]; const to = DB.EVOLUTIONS[id].to; delete B.skills[id]; B.skills[to] = 1 + Math.max(0, lv - K.MAX_SKILL_LEVEL); }
  function accountPreset(kind) { const a = accountDefault(); if (kind === "none") { a.upgrades = {}; a.sage = {}; a.tower_top = 0; } Object.assign(B, a); saveAccount(); }
  function clickAction(e, ds) { // false = not a builder control
    const rowEl = e.target.closest("tr[data-dtrow]");
    if (ds.rmskill) { delete B.skills[ds.rmskill]; B.plagiarized = B.plagiarized.filter((x) => x !== ds.rmskill); }
    else if (ds.rmalbum) B.album.splice(+ds.rmalbum, 1);
    else if (ds.evolve) evolve(ds.evolve);
    else if (ds.dtsort) dtSort = ds.dtsort;
    else if (ds.whatif != null) whatIfRow = whatIfRow === ds.whatif ? "" : ds.whatif;
    else if (ds.acc) accountPreset(ds.acc);
    else if (rowEl && e.target.tagName !== "A") selRow = rowEl.dataset.dtrow;
    else return false;
    return true;
  }
  function onClick(e) {
    const pkb = e.target.closest("[data-pkopen]"), row = e.target.closest("[data-pkid]");
    if (pkb && !e.target.closest("a")) { openPicker(pkb.dataset.pkopen, pkb.dataset.slot2, pkb.dataset.i); return; }
    if (e.target.dataset.pkclose || e.target.id === "picker") { pick = null; renderPicker(); return; }
    if (row && pick) { pickChosen(row.dataset.pkid); return; }
    if (e.target.closest("#library")) return;
    if (clickAction(e, e.target.dataset)) render();
  }
  document.addEventListener("change", onChange);
  document.addEventListener("click", onClick);
  document.addEventListener("input", (e) => { if (e.target.id === "pkq" && pick) { pick.q = e.target.value; renderPicker(); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pick) { pick = null; renderPicker(); } });

  // ---------- saved builds (localStorage = this browser only; Export for backups) ----------
  const fresh = (o) => { const b = Object.assign(blank(), o, readAccount());
    // imported or old builds: drop ids this data version does not know
    b.skills = Object.fromEntries(Object.entries(b.skills || {}).filter(([id]) => DB.SKILLS[id])); b.plagiarized = (b.plagiarized || []).filter((id) => b.skills[id]);
    b.album = (b.album || []).filter((c) => DB.CARDS[c]); for (const k of Object.keys(b.gear || {})) if (b.gear[k] && !DB.ITEMS[b.gear[k].id]) b.gear[k] = null; else if (b.gear[k] && b.gear[k].slots == null) b.gear[k] = freshItem(b.gear[k].id); // a library link names the item only
    for (const s of E.STATS) { const st = b.stats[s] || {}; b.stats[s] = { bought: +(st.bought ?? 0), run: +(st.run ?? 0) }; }
    if (!DB.CLASSES[b.class]) b.class = blank().class;
    const c = DB.CLASSES[b.class]; // the job picker knows "", "main", "alt": a job id (wizard) maps to its slot, anything else to none
    if (!["", "main", "alt"].includes(b.job)) b.job = [["main", c.job2], ["alt", c.job2_alt]].find(([, j]) => j && [j.id, j.trans && j.trans.id].includes(b.job))?.[0] || "";
    return b; };
  const readStore = () => { try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { return {}; } };
  const writeStore = (o) => { try { localStorage.setItem(STORE, JSON.stringify(o)); return true; } catch { return false; } };
  const flash = (m) => { $("#ver").textContent = m; setTimeout(() => ($("#ver").textContent = "data v" + DB.version), 4000); };
  function refreshSaved() { $("#saved").innerHTML = options(Object.keys(readStore()).sort().map((k) => [k, k]), "", "— saved builds —"); }
  $("#save").onclick = () => { const nm = (B.name || "").trim() || DB.CLASSES[B.class].name + " " + new Date().toISOString().slice(0, 16).replace("T", " "); B.name = nm; const s = readStore(); s[nm] = B; flash(writeStore(s) ? "Saved: " + nm : "Could not save here — use Export"); refreshSaved(); };
  $("#load").onclick = () => { const s = readStore(); const k = $("#saved").value; if (s[k]) { B = fresh(s[k]); location.hash = "#/builder"; render(); } };
  $("#del").onclick = () => { const s = readStore(); const k = $("#saved").value; if (s[k]) { delete s[k]; writeStore(s); refreshSaved(); flash("Deleted: " + k); } };
  $("#reset").onclick = () => { B = blank(); location.hash = "#/builder"; render(); };
  $("#bname").onchange = (e) => { B.name = e.target.value; };
  $("#export").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(B, null, 1)], { type: "application/json" })); a.download = (B.name || B.class) + ".build.json"; a.click(); };
  $("#share").onclick = () => { const url = location.href.split("#")[0] + "#b=" + btoa(unescape(encodeURIComponent(JSON.stringify(B)))); navigator.clipboard && navigator.clipboard.writeText(url).then(() => flash("Link copied"), () => flash("Copy failed")); };
  $("#import").onclick = () => { const i = document.createElement("input"); i.type = "file"; i.accept = ".json"; i.onchange = async () => { try { B = fresh(JSON.parse(await i.files[0].text())); location.hash = "#/builder"; render(); } catch { flash("Not a build file."); } }; i.click(); };

  if (location.hash.startsWith("#b=")) loadLink();
  $("#ver").textContent = "data v" + DB.version;
  refreshSaved();
  render();
})();
