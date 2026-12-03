// Actions on a character sheet: attacks, abilities and spells with their dice as roll buttons.
// Works for every system: the tabs, the "+5" check roll and advantage all follow the campaign's sheet layout.
import { $, $$, esc, icon, toast, uid } from "./util.js";
import { C, save } from "./store.js";
import { weaponActs } from "./inventory.js";

// action tabs per game system (the Sheet layout can change them)
const TABS = {
  dnd5e: ["Attacks", "Abilities", "Spells"], pf2e: ["Strikes", "Actions", "Spells"], pf1e: ["Attacks", "Abilities", "Spells"], osr: ["Attacks", "Abilities", "Spells"],
  cairn: ["Attacks", "Spellbooks & relics"], daggerheart: ["Weapons", "Domain cards", "Abilities"], coc: ["Weapons", "Skills", "Spells"], pbta: ["Moves", "Gear"],
  blades: ["Actions", "Special abilities"], vtm5: ["Attacks", "Disciplines", "Rituals"], savage: ["Attacks", "Powers", "Edges"], fate: ["Stunts", "Actions"], fae: ["Stunts", "Actions"],
  cpred: ["Weapons", "Cyberware", "Abilities"], shadowrun: ["Weapons", "Spells", "Abilities"], mothership: ["Weapons", "Abilities"], traveller: ["Weapons", "Abilities"],
  starwars: ["Weapons", "Force powers", "Abilities"], homebrew: ["Attacks", "Abilities", "Spells"],
};
const SLOT_SYSTEMS = new Set(["dnd5e", "pf2e", "pf1e", "osr"]);
export const defaultActionTabs = id => TABS[id] || ["Attacks", "Abilities", "Spells"];
export const defaultSpellSlots = id => SLOT_SYSTEMS.has(id);
export const actionTabs = (c = C(), L = c.sheet || {}) => L.actions?.length ? L.actions : TABS[c.system] || ["Attacks", "Abilities", "Spells"];
export const hasSpellSlots = (c = C(), L = c.sheet || {}) => L.spellSlots ?? SLOT_SYSTEMS.has(c.system);
// advantage only makes sense where a check is one d20
export const usesAdv = (L = C().sheet || {}) => /^\s*1d20/i.test(L.roll || "1d20");
export function withAdv(expr, adv, L = C().sheet || {}) {
  if (!adv || !/^\s*1d20(?!\d)/i.test(expr)) return expr;
  const under = /<=/.test(L.roll || "");           // roll-under games keep the lower die on advantage
  return expr.replace(/^\s*1d20/i, "2d20" + ((adv > 0) !== under ? "kh1" : "kl1"));
}
// a "+5" on an entry becomes the system's check roll with 5 as the value: 1d20+5, 2d6+5, 1d10+5...
export const checkExpr = (n, L = C().sheet || {}) => (L.roll || "1d20+{value}").replace(/\{value\}/g, n).replace(/\+-/g, "-").replace(/\+\+/g, "+");

const DICE = /\b\d*d(?:\d+|F|%)(?:(?:kh|kl|dh|dl|r)\d+|!)*(?:\s*[+\-−]\s*\d+\b(?!\s*d))*(?:\s*(?:>=|<=)\s*\d+)?/gi;
const DICE1 = new RegExp("^(?:" + DICE.source + ")$", "i");
const clean = s => s.replace(/\s+/g, "").replace(/−/g, "-");
export const diceIn = text => [...new Set([...String(text || "").matchAll(DICE)].map(m => clean(m[0])))];

// "Waraxe +5, 2d8+3 slashing" / "Punch arm: 2d8" / "Explosion: 2d8 to everyone in 10ft"
export function parseLine(line) {
  let s = String(line).trim(); if (!s) return null;
  let name = "", rest = s;
  const colon = s.indexOf(":");
  if (colon > 0) { name = s.slice(0, colon).trim(); rest = s.slice(colon + 1).trim(); }
  const rolls = diceIn(rest);
  let body = rest.replace(DICE, " ");
  let hit = "";
  const hm = body.match(/(^|[\s,(])([+\-−]\s?\d+)\b(?!\s*d)(\s*to hit)?/i);
  if (hm) { hit = clean(hm[2]); body = body.replace(hm[0], hm[1] || " "); }
  if (!name) {
    // no colon: the name is what comes before the first number or dice
    const cut = rest.search(/[+\-−]?\s?\d/); name = (cut > 0 ? rest.slice(0, cut) : rest).replace(/[\s,;:·-]+$/, "").trim();
    body = body.replace(name, " ");
  }
  const note = body.replace(/\(\s*\)/g, "").replace(/\s{2,}/g, " ").replace(/^[\s,;:·.\-]+|[\s,;:·\-]+$/g, "").trim();
  return { id: uid(), name: name || "Unnamed", hit, rolls, note, uses: null, ref: null };
}

const ord = n => n + ({ 1: "st", 2: "nd", 3: "rd" }[n] || "th");
// a linked Codex page (an imported spell, an item...): its dice, level and short tags
export function linked(a, c = C()) {
  const n = a.ref && c.notes.find(x => x.id === a.ref); if (!n) return null;
  const body = n.body || "", lv = body.match(/\b(\d)(?:st|nd|rd|th)-level\b/i) || String(n.tags).match(/\b(\d)(?:st|nd|rd|th)-level\b/i);
  const sub = String(n.tags || "").split(",").slice(1).map(s => s.trim()).filter(s => s.includes("·") || /level|cantrip/i.test(s))[0] || "";
  return { note: n, level: /cantrip/i.test(body.slice(0, 200) + n.tags) ? 0 : lv ? +lv[1] : null, sub, rolls: [...new Set([...body.matchAll(/`([^`]+)`/g)].map(m => clean(m[1])).filter(x => DICE1.test(x)))].slice(0, 4) };
}
// every roll button of an entry: [{ text on the button, expression, label for the dice log }]
export function rollsOf(a, c = C(), L = c.sheet || {}) {
  const out = [], name = a.name || "Roll";
  if (a.hit) out.push({ text: a.hit, expr: checkExpr(parseInt(a.hit), L), label: name, check: true });
  const dice = [...(a.rolls || []), ...(linked(a, c)?.rolls || [])];
  [...new Set(dice)].forEach((e, i) => out.push({ text: e, expr: e, label: name + (a.hit && i === 0 ? " damage" : "") }));
  return out;
}
export const actsOf = m => (m.acts ||= []);
// stored entries plus equipped weapons (those live on the item, in the first tab)
export const allActs = (m, c = C()) => [...weaponActs(m, c), ...actsOf(m)];
export function slotsOf5(m) { m.spellSlots ||= {}; return m.spellSlots; }

// ---------- the desk sheet ----------
export function actionsHtml(m, L, c = C()) {
  const tabs = actionTabs(c, L), cur = Math.min(m._atab ?? 0, tabs.length - 1), tab = tabs[cur];
  const list = allActs(m, c).filter(a => (a.tab || tabs[0]) === tab || (!tabs.includes(a.tab) && cur === 0));
  const spellish = /spell|power|discipline|ritual|domain|relic/i.test(tab) || (!tabs.some(t => /spell|power/i.test(t)) && cur === tabs.length - 1);
  const slots = hasSpellSlots(c, L) && spellish ? slotRow(m) : "";
  const advBtns = usesAdv(L) ? `<div class="adv-seg" title="Advantage or disadvantage for the next d20 roll from this sheet">${[[-1, "Dis"], [0, "Normal"], [1, "Adv"]].map(([v, t]) => `<button data-adv="${v}" class="${(m.adv || 0) === v ? "on" : ""}">${t}</button>`).join("")}</div>` : "";
  const textDice = L.fields.some(f => diceIn(m.text?.[f]).length);
  return `<div class="acts">
    <div class="tabs-row">${tabs.map((t, i) => `<button class="${i === cur ? "on" : ""}" data-atab="${i}">${esc(t)} <span class="n">${allActs(m, c).filter(a => (a.tab || tabs[0]) === t || (!tabs.includes(a.tab) && i === 0)).length || ""}</span></button>`).join("")}</div>
    <div class="acts-tools">${slots}<span style="flex:1"></span>${advBtns}<button class="btn sm ghost" data-arest title="Refill every use${hasSpellSlots(c, L) ? " and spell slot" : ""}">${hasSpellSlots(c, L) ? "Long rest" : "Refill uses"}</button></div>
    <ul class="act-list">${list.map(a => actRow(a, c, L)).join("") || `<li class="act-empty">Nothing here yet. Type a line below, like Punch arm: 2d8, or link a spell with From Codex.</li>`}</ul>
    <div class="act-add"><input type="text" data-anew placeholder="Add: Waraxe +5, 2d8+3 slashing" aria-label="Add an entry"><button class="btn sm" data-acodex title="Link a spell, item or any Codex page: its dice become buttons">${icon("book")} From Codex</button>${textDice ? `<button class="btn sm ghost" data-afrom title="Make entries from the lines with dice in this character's text tabs">Make buttons from text</button>` : ""}</div>
  </div>`;
}
function slotRow(m) {
  const S = slotsOf5(m), lv = Object.keys(S).map(Number).filter(k => S[k]?.max > 0).sort((a, b) => a - b);
  return `<div class="sp-slots"><span class="eyebrow">Spell slots</span>${lv.map(k => `<span class="sp-lv"><b>${ord(k)}</b>${Array.from({ length: S[k].max }, (_, i) => `<button class="pip ${i < S[k].used ? "used" : ""}" data-slot5="${k}" data-i="${i}" title="${ord(k)} level: ${S[k].max - S[k].used} left"></button>`).join("")}</span>`).join("") || `<span class="md-help" style="margin:0">none set</span>`}<button class="btn sm ghost" data-slotedit>${lv.length ? "Edit" : "Set slots"}</button></div>`;
}
function actRow(a, c, L) {
  const ln = linked(a, c), rolls = rollsOf(a, c, L);
  const sub = [ln?.sub, a.note].filter(Boolean).join(" · ");
  const uses = a.uses?.max > 0 ? `<span class="uses">${Array.from({ length: a.uses.max }, (_, i) => `<button class="pip ${i < (a.uses.used || 0) ? "used" : ""}" data-use="${a.id}" data-i="${i}" title="${a.uses.max - (a.uses.used || 0)} of ${a.uses.max} left"></button>`).join("")}</span>` : "";
  const cast = hasSpellSlots(c, L) && ln?.level > 0 ? `<button class="btn sm ghost" data-cast="${a.id}" title="Spend a ${ord(ln.level)}-level slot">Cast</button>` : "";
  return `<li class="act" data-act="${a.id}"><div class="act-main"><button class="act-name" data-aopen="${a.id}" title="${ln ? "Read the full text" : "Edit"}">${esc(a.name)}${ln ? ` ${icon("book")}` : ""}</button>${sub ? `<span class="act-sub">${esc(sub)}</span>` : ""}</div>
    <div class="act-rolls">${rolls.map((r, i) => `<button class="rollchip sm ${r.check ? "hit" : ""}" data-aroll="${a.id}" data-k="${i}" title="${esc(r.expr)}">${icon("dice")} ${esc(r.text)}</button>`).join("")}${cast}</div>${uses}
    ${a.auto ? `<span class="tb auto" title="From equipment: change it there">${icon("check")}</span>` : `<button class="tb" data-aedit="${a.id}" title="Edit">${icon("gear")}</button>`}</li>`;
}

export function bindActions(card, m, L, App, render, after = () => {}) {
  const c = C(), tabs = actionTabs(c, L), tab = tabs[Math.min(m._atab ?? 0, tabs.length - 1)], who = m.character || m.player;
  const done = () => { save(); render(); after(); };
  const find = id => allActs(m, c).find(a => a.id === id);
  $$("[data-atab]", card).forEach(b => b.onclick = () => { m._atab = +b.dataset.atab; render(); });
  $$("[data-adv]", card).forEach(b => b.onclick = () => { m.adv = +b.dataset.adv; save(); render(); });
  $$("[data-aroll]", card).forEach(b => b.onclick = e => {
    const a = find(b.dataset.aroll), r = rollsOf(a, c, L)[+b.dataset.k]; if (!r) return;
    const expr = withAdv(r.expr, m.adv, L);
    App.roll(expr, r.label + (expr !== r.expr ? (m.adv > 0 ? " (advantage)" : " (disadvantage)") : ""), { secret: e.shiftKey, who });
    if (expr !== r.expr) { m.adv = 0; save(); render(); }
  });
  $("[data-anew]", card).onkeydown = e => {
    if (e.key !== "Enter" || !e.target.value.trim()) return;
    const a = parseLine(e.target.value); a.tab = tab; actsOf(m).push(a); done();
    setTimeout(() => card.isConnected ? $("[data-anew]", card)?.focus() : document.querySelector(`[data-m="${m.id}"] [data-anew]`)?.focus(), 30);
  };
  $$("[data-aedit]", card).forEach(b => b.onclick = () => editModal(App, m, find(b.dataset.aedit), L, done));
  $$("[data-aopen]", card).forEach(b => b.onclick = () => { const a = find(b.dataset.aopen); if (a.auto) return card.querySelector(`[data-iedit="${a.inv}"]`)?.click(); linked(a, c) ? readModal(App, m, a, L) : editModal(App, m, a, L, done); });
  $$("[data-use]", card).forEach(b => b.onclick = () => { const a = find(b.dataset.use), i = +b.dataset.i; a.uses.used = i < (a.uses.used || 0) ? i : i + 1; done(); });
  $$("[data-slot5]", card).forEach(b => b.onclick = () => { const s = slotsOf5(m)[b.dataset.slot5], i = +b.dataset.i; s.used = i < s.used ? i : i + 1; done(); });
  $$("[data-cast]", card).forEach(b => b.onclick = () => {
    const a = find(b.dataset.cast), lv = linked(a, c).level, S = slotsOf5(m);
    const k = Object.keys(S).map(Number).sort((x, y) => x - y).find(k => k >= lv && S[k].max - S[k].used > 0);
    if (k == null) return toast(`No ${ord(lv)}-level slot left`);
    S[k].used++; done(); toast(`${a.name}: ${ord(k)}-level slot spent${k > lv ? " (upcast)" : ""}`);
  });
  $("[data-slotedit]", card) && ($("[data-slotedit]", card).onclick = () => slotModal(App, m, done));
  $("[data-arest]", card).onclick = () => {
    let n = 0; for (const a of actsOf(m)) if (a.uses?.used) { a.uses.used = 0; n++; }
    for (const s of Object.values(slotsOf5(m))) if (s.used) { s.used = 0; n++; }
    done(); toast(n ? `${who || "They"} rested: uses${hasSpellSlots(c, L) ? " and spell slots" : ""} refilled` : "Nothing to refill");
  };
  $("[data-acodex]", card).onclick = () => codexPicker(App, m, tab, done);
  $("[data-afrom]", card) && ($("[data-afrom]", card).onclick = () => {
    const have = new Set(actsOf(m).map(a => a.name.toLowerCase())); let n = 0;
    for (const f of L.fields) for (const line of String(m.text?.[f] || "").split("\n")) {
      if (!diceIn(line).length) continue;
      const a = parseLine(line.replace(/^\s*[-*•]\s*/, "")); if (!a || have.has(a.name.toLowerCase())) continue;
      a.tab = tabs.find(t => t.toLowerCase() === f.toLowerCase()) || (/spell|power|ritual|relic|book/i.test(f) ? tabs.find(t => /spell|power|ritual|relic|discipline/i.test(t)) : null) || tabs[0];
      actsOf(m).push(a); have.add(a.name.toLowerCase()); n++;
    }
    done(); toast(n ? `${n} entr${n === 1 ? "y" : "ies"} made from the text. The text stays as it was` : "Those lines are already entries");
  });
}

function editModal(App, m, a, L, done) {
  const tabs = actionTabs(C(), L), ln = linked(a);
  App.modal(`<h2>${esc(a.name)}</h2>
    <div class="grid3" style="grid-template-columns:1fr 160px"><label class="f"><span>Name</span><input type="text" id="aeN" value="${esc(a.name)}"></label>
      <label class="f"><span>Tab</span><select id="aeT">${tabs.map(t => `<option ${t === (a.tab || tabs[0]) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label></div>
    <div class="grid3" style="grid-template-columns:140px 1fr 110px"><label class="f"><span>Check bonus</span><input type="text" id="aeH" class="mono" value="${esc(a.hit || "")}" placeholder="+5" title="Rolled with this system's check: ${esc(checkExpr("5", L))} for +5"></label>
      <label class="f"><span>Rolls (comma between)</span><input type="text" id="aeR" class="mono" value="${esc((a.rolls || []).join(", "))}" placeholder="2d8+3, 1d6"></label>
      <label class="f"><span>Uses</span><input type="number" id="aeU" min="0" max="20" value="${a.uses?.max || ""}" placeholder="–"></label></div>
    <label class="f"><span>Note</span><textarea id="aeNo" rows="3" placeholder="to everyone in 10 ft · DC 14 DEX save">${esc(a.note || "")}</textarea></label>
    ${ln ? `<p class="md-help">Linked to the Codex page <b>${esc(ln.note.title)}</b>: its dice (${ln.rolls.map(esc).join(", ") || "none"}) are buttons too.</p>` : ""}
    <p class="md-help" style="margin:0">The check bonus rolls ${esc(checkExpr("{bonus}", L).replace("{bonus}", "the bonus"))}. Rolls take any dice: <code>2d8+3</code>, <code>3d6!</code>, <code>4dF</code>, <code>6d10&gt;=6</code>.</p>
    <div class="foot"><button class="btn ghost" data-del>${icon("trash")} Delete</button><div style="flex:1"></div><button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-ok>Save</button></div>`, (mm, close) => {
    $("[data-x]", mm).onclick = close;
    $("[data-del]", mm).onclick = () => { m.acts = actsOf(m).filter(x => x !== a); close(); done(); };
    $("[data-ok]", mm).onclick = async () => {
      const rolls = $("#aeR", mm).value.split(",").map(s => clean(s)).filter(Boolean), { parseRoll } = await import("./roll.js");
      for (const r of rolls) { try { parseRoll(r); } catch (e) { return toast(`${r}: ${e.message}`); } }
      const hit = clean($("#aeH", mm).value); if (hit && !/^[+-]?\d+$/.test(hit)) return toast("Check bonus is a number, like +5");
      const u = Math.max(0, Math.min(20, parseInt($("#aeU", mm).value) || 0));
      Object.assign(a, { name: $("#aeN", mm).value.trim() || a.name, tab: $("#aeT", mm).value, hit: hit && !/^[+-]/.test(hit) ? "+" + hit : hit, rolls, note: $("#aeNo", mm).value.trim(), uses: u ? { max: u, used: Math.min(a.uses?.used || 0, u) } : null });
      close(); done();
    };
  });
}

async function readModal(App, m, a, L) {
  const { md } = await import("./codex.js"), c = C(), ln = linked(a, c);
  App.modal(`<h2>${esc(ln.note.title)}</h2><div class="md" style="max-height:60vh;overflow:auto">${md(ln.note.body, c.notes, { rolls: true })}</div>
    <div class="foot"><button class="btn ghost" data-open>${icon("book")} Open in the Codex</button><div style="flex:1"></div><button class="btn primary" data-x>Close</button></div>`, (mm, close) => {
    $("[data-x]", mm).onclick = close;
    $("[data-open]", mm).onclick = () => { close(); App.go("codex", ln.note.id); };
    $$("[data-mdroll]", mm).forEach(b => b.onclick = () => App.roll(withAdv(b.dataset.mdroll, 0, L), ln.note.title, { who: m.character || m.player }));
  });
}

function slotModal(App, m, done) {
  const S = slotsOf5(m);
  App.modal(`<h2>Spell slots</h2><p class="md-help" style="margin:0">How many slots of each level ${esc(m.character || "this character")} has. Leave a level empty for none.</p>
    <div class="grid3" style="grid-template-columns:repeat(9,1fr)">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<label class="f"><span>${ord(k)}</span><input type="number" min="0" max="9" data-lv="${k}" value="${S[k]?.max || ""}"></label>`).join("")}</div>
    <div class="foot"><div style="flex:1"></div><button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-ok>Save</button></div>`, (mm, close) => {
    $("[data-x]", mm).onclick = close;
    $("[data-ok]", mm).onclick = () => {
      $$("[data-lv]", mm).forEach(i => { const k = i.dataset.lv, n = Math.max(0, Math.min(9, parseInt(i.value) || 0)); if (n) S[k] = { max: n, used: Math.min(S[k]?.used || 0, n) }; else delete S[k]; });
      close(); done();
    };
  });
}

function codexPicker(App, m, tab, done) {
  const c = C(), cats = [...new Set(c.notes.map(n => n.cat))];
  const st = { cat: cats.includes("Spells") && /spell|power|ritual|discipline|relic|domain/i.test(tab) ? "Spells" : cats.includes("Items") && /weapon|attack|gear|strike/i.test(tab) ? "Items" : "All", q: "" };
  App.modal(`<h2>Add from the Codex</h2><p class="md-help" style="margin:0">Link a page to ${esc(m.character || "this character")}'s <b>${esc(tab)}</b>. Its dice become roll buttons and its full text is one click away.</p>
    <div class="row" style="gap:8px"><select id="cpC" style="width:auto">${["All", ...cats].map(k => `<option ${k === st.cat ? "selected" : ""}>${esc(k)}</option>`).join("")}</select><input type="search" id="cpQ" placeholder="Search name or tags (3rd-level, wizard…)" style="flex:1"></div>
    <div class="lib-list" id="cpL" style="max-height:52vh"></div>
    <div class="foot"><div style="flex:1"></div><button class="btn primary" data-x>Done</button></div>`, (mm, close) => {
    const draw = () => {
      const have = new Set(actsOf(m).map(a => a.ref).filter(Boolean));
      const terms = st.q.split(/\s+/).filter(Boolean);
      const list = c.notes.filter(n => (st.cat === "All" || n.cat === st.cat) && terms.every(t => `${n.title} ${n.tags} ${String(n.body || "").slice(0, 400)}`.toLowerCase().includes(t)))
        .sort((a, b) => String(a.title).localeCompare(String(b.title))).slice(0, 200);
      $("#cpL", mm).innerHTML = list.map(n => { const got = have.has(n.id); return `<div class="lib-row"><div class="lib-txt"><b>${esc(n.title)}</b><span>${esc(n.cat)}${n.tags ? " · " + esc(String(n.tags).slice(0, 90)) : ""}</span></div><button class="btn sm ${got ? "ghost" : ""}" data-pick="${n.id}" ${got ? "disabled" : ""}>${got ? "Added" : `${icon("plus")} Add`}</button></div>`; }).join("")
        || `<p style="color:var(--faint);padding:12px">Nothing matches. Import spells with Library → Import Aurora files, or write a Codex page.</p>`;
      $$("[data-pick]", mm).forEach(b => b.onclick = () => {
        const n = c.notes.find(x => x.id === b.dataset.pick);
        actsOf(m).push({ id: uid(), tab, name: n.title, hit: "", rolls: [], note: "", uses: null, ref: n.id }); save(); draw(); done();
        toast(`${n.title} added to ${m.character || m.player || "their"}'s sheet`);
      });
    };
    $("#cpC", mm).onchange = e => { st.cat = e.target.value; draw(); };
    $("#cpQ", mm).oninput = e => { st.q = e.target.value.toLowerCase(); draw(); };
    $("[data-x]", mm).onclick = close;
    draw();
  });
}

// ---------- the phone: what a player sees and can tap ----------
const plain = s => String(s || "").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(^|[^*])\*([^*]+)\*/g, "$1$2").replace(/^#{1,3}\s+/gm, "").replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, "$1");
export function phoneActions(m, c = C(), L = c.sheet || {}) {
  const tabs = actionTabs(c, L);
  const items = allActs(m, c).map(a => {
    const ln = linked(a, c);
    return { id: a.id, tab: tabs.includes(a.tab) ? a.tab : tabs[0], name: a.name, sub: [ln?.sub, a.note].filter(Boolean).join(" · "),
      rolls: rollsOf(a, c, L).map(r => ({ text: r.text, expr: r.expr, label: r.label })), uses: a.uses?.max ? { max: a.uses.max, used: a.uses.used || 0 } : null,
      level: ln?.level ?? null, text: ln ? plain(ln.note.body).slice(0, 2500) : "" };
  });
  const S = slotsOf5(m), slots = hasSpellSlots(c, L) ? Object.keys(S).map(Number).filter(k => S[k]?.max > 0).sort((a, b) => a - b).map(k => ({ lv: k, max: S[k].max, used: S[k].used })) : null;
  return { tabs: tabs.filter(t => items.some(x => x.tab === t)), items, slots, adv: usesAdv(L), under: /<=/.test(L.roll || "") };
}
// a player ticks a use or a spell slot on their phone
export function phoneUse(m, a) {
  if (a.type === "use") { const x = actsOf(m).find(y => y.id === a.act); if (!x?.uses?.max) return false; x.uses.used = Math.max(0, Math.min(x.uses.max, (x.uses.used || 0) + (a.d > 0 ? 1 : -1))); return true; }
  if (a.type === "slot") { const s = slotsOf5(m)[a.lv]; if (!s?.max) return false; s.used = Math.max(0, Math.min(s.max, s.used + (a.d > 0 ? 1 : -1))); return true; }
  return false;
}

// ---------- combat: the acting character's buttons ----------
export function combatActions(m, c = C()) {
  const L = c.sheet || {}, list = allActs(m, c).filter(a => rollsOf(a, c, L).length);
  if (!list.length) return "";
  return `<div class="cb-acts"><span class="eyebrow">${esc(m.character || m.player)}</span>${list.map(a => `<span class="cb-act"><b>${esc(a.name)}</b>${rollsOf(a, c, L).map((r, i) => `<button class="rollchip sm" data-cbroll="${a.id}" data-k="${i}" title="${esc(r.expr)}">${esc(r.text)}</button>`).join("")}</span>`).join("")}</div>`;
}
export function bindCombatActions(box, m, App) {
  const c = C(), L = c.sheet || {};
  $$("[data-cbroll]", box).forEach(b => b.onclick = e => { const a = allActs(m, c).find(x => x.id === b.dataset.cbroll), r = rollsOf(a, c, L)[+b.dataset.k]; if (r) App.roll(r.expr, r.label, { secret: e.shiftKey, who: m.character || m.player }); });
}

// ---------- print ----------
export function printActions(m, c = C()) {
  const L = c.sheet || {}, tabs = actionTabs(c, L), S = slotsOf5(m);
  const parts = tabs.map(t => [t, allActs(m, c).filter(a => (tabs.includes(a.tab) ? a.tab : tabs[0]) === t)]).filter(([, l]) => l.length);
  const slots = hasSpellSlots(c, L) ? Object.keys(S).filter(k => S[k]?.max > 0).map(k => `${ord(+k)}: ${"☐".repeat(S[k].max)}`).join("   ") : "";
  if (!parts.length && !slots) return "";
  return parts.map(([t, l]) => `<div class="full"><h2>${esc(t)}</h2><table class="acts-p">${l.map(a => { const ln = linked(a, c); return `<tr><td><b>${esc(a.name)}</b>${a.uses?.max ? ` <span class="eb">${"☐".repeat(a.uses.max)}</span>` : ""}</td><td class="mono">${rollsOf(a, c, L).map(r => esc(r.text)).join(" · ")}</td><td>${esc([ln?.sub, a.note].filter(Boolean).join(" · "))}</td></tr>`; }).join("")}</table></div>`).join("")
    + (slots ? `<div class="full"><h2>Spell slots</h2><div>${esc(slots)}</div></div>` : "");
}
