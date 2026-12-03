// Equipment on a character sheet: items with quantity, weight, equipped and attuned, coins,
// armor class from what is worn (D&D 5e rules), and equipped weapons as ready attacks.
// Items come from typed lines or from Codex item pages (Aurora imports carry their weapon and armor data).
import { $, $$, esc, icon, toast, uid } from "./util.js";
import { C, save } from "./store.js";

const EQ_SYSTEMS = new Set(["dnd5e", "pf2e", "pf1e", "osr", "homebrew"]);
export const equipOn = (c = C(), L = c.sheet || {}) => !L.slots?.n && (L.equipment ?? EQ_SYSTEMS.has(c.system));
export const defaultEquip = id => EQ_SYSTEMS.has(id);
// armor class, weapon attack bonuses and carrying capacity follow the 5e rules
const dnd = c => c.system === "dnd5e";
const COINS = ["cp", "sp", "ep", "gp", "pp"];
export const invOf = m => (m.inv ||= []);
const KINDS = { gear: "Gear", weapon: "Weapon", armor: "Armor", shield: "Shield" };

// a stat as a modifier: "+3", "-1" or a score like "16"
export function modOf(m, names) {
  for (const k of names) {
    const raw = String(m.stats?.[k] ?? "").trim(); if (!raw) continue;
    const v = parseInt(raw.replace("−", "-")); if (isNaN(v)) continue;
    return /^[+\-−]/.test(raw) || Math.abs(v) <= 5 ? v : Math.floor((v - 10) / 2);
  }
  return 0;
}
const sign = n => (n >= 0 ? "+" : "") + n;
const lbOf = it => (Number(it.lb) || 0) * (Number(it.qty) || 1);
export const totalWeight = m => Math.round(invOf(m).reduce((a, it) => a + lbOf(it), 0) * 100) / 100;
// 5e: Strength score × 15 pounds
export function capacity(m) {
  const raw = String(m.stats?.STR ?? m.stats?.Str ?? "").trim(), v = parseInt(raw.replace("−", "-"));
  if (isNaN(v)) return null;
  return (/^[+\-−]/.test(raw) || Math.abs(v) <= 5 ? 10 + 2 * v : v) * 15;
}
const live = it => it.eq && (!it.d?.attune || it.att);

// armor class from equipped armor, shield and magic items (5e)
export function armorClass(m, c = C()) {
  if (!dnd(c)) return null;
  const dex = modOf(m, ["DEX", "Dex"]), worn = invOf(m).filter(it => it.eq);
  const armor = worn.find(it => it.d?.kind === "armor" && Number(it.d.ac) > 0), parts = [];
  let ac;
  if (armor) {
    const t = String(armor.d.armor || "").toLowerCase(), d = t.startsWith("heavy") ? 0 : t.startsWith("medium") ? Math.min(2, dex) : dex;
    ac = Number(armor.d.ac) + (Number(armor.d.enh) || 0) + d; parts.push(`${armor.name} ${Number(armor.d.ac) + (Number(armor.d.enh) || 0)}`); if (d) parts.push(`DEX ${sign(d)}`);
  } else { ac = 10 + dex; parts.push(`10 + DEX ${sign(dex)}`); }
  for (const s of worn.filter(it => it.d?.kind === "shield")) { const b = (Number(s.d.ac) || 2) + (Number(s.d.enh) || 0); ac += b; parts.push(`${s.name} +${b}`); }
  for (const it of invOf(m).filter(live)) if (Number(it.d?.acBonus)) { ac += Number(it.d.acBonus); parts.push(`${it.name} ${sign(Number(it.d.acBonus))}`); }
  return { ac, parts, stealth: !!armor?.d.stealth, str: Number(armor?.d.str) || 0 };
}

// equipped weapons as attack entries (not stored: they follow the item)
export function weaponActs(m, c = C()) {
  const prof = modOf(m, ["Proficiency", "Prof"]), str = modOf(m, ["STR", "Str"]), dex = modOf(m, ["DEX", "Dex"]);
  return invOf(m).filter(it => it.eq && it.d?.kind === "weapon" && it.d.damage).map(it => {
    const d = it.d, props = (d.props || []).map(p => p.toLowerCase()), enh = Number(d.enh) || 0;
    const mod = props.includes("finesse") ? Math.max(str, dex) : d.ranged && !props.includes("thrown") ? dex : str;
    const dmg = e => dnd(c) && (mod + enh) ? `${e}${sign(mod + enh)}` : e;
    const rolls = [dmg(d.damage)]; if (d.versatile) rolls.push(dmg(d.versatile));
    return { id: "inv:" + it.id, inv: it.id, auto: true, tab: null, name: it.name, hit: dnd(c) ? sign(mod + (it.prof === false ? 0 : prof) + enh) : "", rolls,
      note: [d.dtype, d.versatile && `two hands ${dmg(d.versatile)}`, d.range && `range ${d.range}`, props.filter(p => p !== "versatile").join(", ")].filter(Boolean).join(" · "), uses: null, ref: null };
  });
}

// "Rope, hempen (50 feet) x2 10 lb" / "Dagger 1d4 piercing 1 lb finesse"
export function parseItem(line) {
  let s = String(line).trim(); if (!s) return null;
  let qty = 1, lb = 0;
  const q = s.match(/(?:^|\s)(?:[x×](\d+)|(\d+)\s*[x×])(?=\s|$)/i); if (q) { qty = +(q[1] || q[2]); s = s.replace(q[0], " "); }
  const w = s.match(/(\d+(?:[.,]\d+)?)\s*(?:lb|lbs|pound)s?\.?/i); if (w) { lb = parseFloat(w[1].replace(",", ".")); s = s.replace(w[0], " "); }
  const dm = s.match(/\b\d*d\d+\b/i), d = { kind: "gear" };
  if (dm) {
    const props = ["finesse", "light", "heavy", "thrown", "reach", "two-handed", "loading", "ammunition", "versatile"].filter(p => new RegExp("\\b" + p + "\\b", "i").test(s));
    const dt = (s.match(/\b(slashing|piercing|bludgeoning|fire|cold|acid|poison|lightning|thunder|necrotic|radiant|force|psychic)\b/i) || [])[1] || "";
    Object.assign(d, { kind: "weapon", damage: dm[0].toLowerCase(), dtype: dt.toLowerCase(), props, ranged: /\b(bow|crossbow|sling|dart|ranged)\b/i.test(s) });
    s = s.replace(dm[0], " ").replace(dt, " "); props.forEach(p => s = s.replace(new RegExp("\\b" + p + "\\b", "i"), " "));
  }
  const name = s.replace(/\s{2,}/g, " ").replace(/^[\s,;:·-]+|[\s,;:·-]+$/g, "").trim();
  return { id: uid(), name: name || "Item", qty, lb, eq: false, att: false, ref: null, d, note: "" };
}
// an item from a Codex page (Aurora imports carry item data; others are read from their text)
export function fromNote(n) {
  const d = n.item ? JSON.parse(JSON.stringify(n.item)) : { kind: "gear" };
  if (!n.item) { const w = String(n.body || "").match(/\*\*Weight:\*\*\s*([\d.]+)/); if (w) d.lb = +w[1]; if (/requires attunement/i.test(n.tags + n.body)) d.attune = true; }
  return { id: uid(), name: n.title, qty: 1, lb: d.lb || 0, eq: false, att: false, ref: n.id, d, note: "" };
}

// ---------- the desk sheet ----------
export function invHtml(m, L, c = C()) {
  if (!equipOn(c, L)) return "";
  const list = invOf(m), A = armorClass(m, c), w = totalWeight(m), cap = dnd(c) ? capacity(m) : null, att = list.filter(it => it.att).length;
  const coins = m.coins ||= {};
  return `<div class="inv">
    <div class="inv-h"><span class="eyebrow">Equipment</span>
      ${A ? `<span class="inv-ac" title="${esc(A.parts.join(" · "))}${A.stealth ? " · stealth at disadvantage" : ""}${A.str ? ` · needs STR ${A.str}` : ""}"><b>AC ${A.ac}</b></span>` : ""}
      <span class="inv-w ${cap && w > cap ? "over" : ""}" title="${cap ? "Carrying capacity: STR score × 15" : "Total weight"}">${w} lb${cap ? ` / ${cap}` : ""}</span>
      ${list.some(it => it.d?.attune) ? `<span class="inv-w ${att > 3 ? "over" : ""}" title="A character can be attuned to three items at once">Attuned ${att}/3</span>` : ""}
      <span style="flex:1"></span><span class="coins">${COINS.map(k => `<label title="${k}"><input type="text" inputmode="numeric" data-coin="${k}" value="${esc(coins[k] ?? "")}" placeholder="0"><span>${k}</span></label>`).join("")}</span></div>
    <ul class="inv-list">${list.map(it => itemRow(it, c)).join("") || `<li class="act-empty">No equipment yet. Type an item below, or add one from the Codex (Aurora imports carry damage, armor and weight).</li>`}</ul>
    <div class="act-add"><input type="text" data-inew placeholder="Add: Rope, hempen x1 10 lb" aria-label="Add an item"><button class="btn sm" data-icodex title="Weapons, armor and gear from the Codex">${icon("book")} From Codex</button></div>
  </div>`;
}
function itemRow(it, c) {
  const d = it.d || {}, tags = [KINDS[d.kind] !== "Gear" && KINDS[d.kind], d.kind === "weapon" && d.damage && `${d.damage} ${d.dtype || ""}`.trim(), d.kind === "armor" && d.ac && `AC ${d.ac}${d.armor ? " " + String(d.armor).toLowerCase() : ""}`,
    d.kind === "shield" && `+${d.ac || 2} AC`, d.enh && `+${d.enh}`, d.acBonus && `${sign(+d.acBonus)} AC`, d.rarity, it.note].filter(Boolean).join(" · ");
  const canEquip = d.kind !== "gear" || d.attune || d.acBonus;
  return `<li class="inv-it ${it.eq ? "on" : ""}" data-it="${it.id}">
    ${canEquip ? `<button class="eqb ${it.eq ? "on" : ""}" data-eq="${it.id}" title="${it.eq ? "Equipped. Click to take it off" : "Equip"}">${it.eq ? "✓" : ""}</button>` : `<span class="eqb none"></span>`}
    <div class="act-main"><button class="act-name" data-iedit="${it.id}">${esc(it.name)}${it.ref ? ` ${icon("book")}` : ""}</button>${tags ? `<span class="act-sub">${esc(tags)}</span>` : ""}</div>
    ${d.attune ? `<button class="btn sm ${it.att ? "" : "ghost"}" data-att="${it.id}" title="Requires attunement">${it.att ? "Attuned" : "Attune"}</button>` : "<span></span>"}
    <span class="qty"><button data-q="${it.id}" data-d="-1">−</button><b>${it.qty}</b><button data-q="${it.id}" data-d="1">+</button></span>
    <span class="inv-lb mono">${lbOf(it) ? lbOf(it) + " lb" : ""}</span></li>`;
}
export function bindInv(card, m, L, App, render, after = () => {}) {
  if (!$(".inv", card)) return;
  const done = () => { save(); render(); after(); }, find = id => invOf(m).find(x => x.id === id);
  $$("[data-coin]", card).forEach(i => i.oninput = () => { (m.coins ||= {})[i.dataset.coin] = i.value.trim(); save(); after(); });
  $$("[data-eq]", card).forEach(b => b.onclick = () => {
    const it = find(b.dataset.eq); it.eq = !it.eq;
    // one suit of armor at a time
    if (it.eq && it.d?.kind === "armor") invOf(m).forEach(x => { if (x !== it && x.d?.kind === "armor") x.eq = false; });
    done();
  });
  $$("[data-att]", card).forEach(b => b.onclick = () => {
    const it = find(b.dataset.att); if (!it.att && invOf(m).filter(x => x.att).length >= 3) toast("That makes more than three attuned items");
    it.att = !it.att; if (it.att) it.eq = true; done();
  });
  $$("[data-q]", card).forEach(b => b.onclick = () => {
    const it = find(b.dataset.q), n = (Number(it.qty) || 1) + +b.dataset.d;
    if (n <= 0) return App.confirm(`Remove ${it.name}?`, "It comes off this character's equipment.", "Remove", () => { m.inv = invOf(m).filter(x => x !== it); done(); });
    it.qty = n; done();
  });
  $$("[data-iedit]", card).forEach(b => b.onclick = () => itemModal(App, m, find(b.dataset.iedit), done));
  $("[data-inew]", card).onkeydown = e => {
    if (e.key !== "Enter" || !e.target.value.trim()) return;
    const it = parseItem(e.target.value);
    // a Codex page with the same name brings its data along
    const n = C().notes.find(x => x.cat === "Items" && String(x.title).toLowerCase() === it.name.toLowerCase());
    if (n) { const f = fromNote(n); f.qty = it.qty; if (it.lb) f.lb = it.lb; invOf(m).push(f); } else invOf(m).push(it);
    done(); setTimeout(() => document.querySelector(`[data-m="${m.id}"] [data-inew]`)?.focus(), 30);
  };
  $("[data-icodex]", card).onclick = () => itemPicker(App, m, done);
}

function itemModal(App, m, it, done) {
  const d = it.d ||= { kind: "gear" };
  App.modal(`<h2>${esc(it.name)}</h2>
    <div class="grid3" style="grid-template-columns:1fr 90px 90px 130px"><label class="f"><span>Name</span><input type="text" id="iN" value="${esc(it.name)}"></label>
      <label class="f"><span>Quantity</span><input type="number" id="iQ" min="1" value="${esc(it.qty)}"></label><label class="f"><span>Weight (lb)</span><input type="number" id="iW" min="0" step="0.1" value="${esc(it.lb || "")}"></label>
      <label class="f"><span>Kind</span><select id="iK">${Object.entries(KINDS).map(([k, n]) => `<option value="${k}" ${d.kind === k ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>
    <div class="grid3 ik-weapon" style="grid-template-columns:1fr 1fr 1fr 1fr"><label class="f"><span>Damage</span><input type="text" id="iD" class="mono" value="${esc(d.damage || "")}" placeholder="1d8"></label>
      <label class="f"><span>Two hands</span><input type="text" id="iV" class="mono" value="${esc(d.versatile || "")}" placeholder="1d10"></label><label class="f"><span>Damage type</span><input type="text" id="iT" value="${esc(d.dtype || "")}" placeholder="slashing"></label>
      <label class="f"><span>Range</span><input type="text" id="iR" value="${esc(d.range || "")}" placeholder="80/320"></label></div>
    <label class="f ik-weapon"><span>Properties (finesse, light, thrown…)</span><input type="text" id="iP" value="${esc((d.props || []).join(", "))}"></label>
    <div class="grid3 ik-armor" style="grid-template-columns:1fr 1fr 1fr"><label class="f"><span>Armor class</span><input type="number" id="iA" value="${esc(d.ac || "")}"></label>
      <label class="f"><span>Armor type</span><select id="iAT">${["", "Light", "Medium", "Heavy"].map(t => `<option ${String(d.armor || "").toLowerCase() === t.toLowerCase() ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="f"><span>Needs STR</span><input type="number" id="iS" value="${esc(d.str || "")}"></label></div>
    <div class="grid3" style="grid-template-columns:1fr 1fr 1fr"><label class="f"><span>Magic bonus (+1, +2…)</span><input type="number" id="iE" value="${esc(d.enh || "")}"></label>
      <label class="f"><span>AC bonus while worn</span><input type="number" id="iB" value="${esc(d.acBonus || "")}" title="Ring or cloak of protection: 1"></label>
      <label class="f"><span>Rarity</span><input type="text" id="iRa" value="${esc(d.rarity || "")}"></label></div>
    <div class="row" style="gap:16px;flex-wrap:wrap"><label class="toggle"><input type="checkbox" id="iAt" ${d.attune ? "checked" : ""}> Requires attunement</label>
      <label class="toggle ik-weapon"><input type="checkbox" id="iPr" ${it.prof === false ? "" : "checked"}> Proficient (adds Proficiency to hit)</label>
      <label class="toggle ik-weapon"><input type="checkbox" id="iRg" ${d.ranged ? "checked" : ""}> Ranged (uses DEX)</label>${d.kind === "armor" ? `<label class="toggle"><input type="checkbox" id="iSt" ${d.stealth ? "checked" : ""}> Stealth disadvantage</label>` : ""}</div>
    <label class="f"><span>Note</span><input type="text" id="iNo" value="${esc(it.note || "")}"></label>
    <div class="foot"><button class="btn ghost" data-del>${icon("trash")} Remove</button>${it.ref ? `<button class="btn ghost" data-open>${icon("book")} Codex page</button>` : ""}<div style="flex:1"></div><button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-ok>Save</button></div>`, (mm, close) => {
    const kind = () => { const k = $("#iK", mm).value; $$(".ik-weapon", mm).forEach(x => x.hidden = k !== "weapon"); $$(".ik-armor", mm).forEach(x => x.hidden = k !== "armor" && k !== "shield"); };
    $("#iK", mm).onchange = kind; kind();
    $("[data-x]", mm).onclick = close;
    $("[data-del]", mm).onclick = () => { m.inv = invOf(m).filter(x => x !== it); close(); done(); };
    $("[data-open]", mm) && ($("[data-open]", mm).onclick = () => { close(); App.go("codex", it.ref); });
    $("[data-ok]", mm).onclick = async () => {
      const v = id => $(id, mm)?.value.trim() || "", num = id => Number(v(id)) || 0, { parseRoll } = await import("./roll.js");
      for (const r of [v("#iD"), v("#iV")].filter(Boolean)) { try { parseRoll(r); } catch (e) { return toast(`${r}: ${e.message}`); } }
      Object.assign(it, { name: v("#iN") || it.name, qty: Math.max(1, num("#iQ") || 1), lb: num("#iW"), note: v("#iNo"), prof: $("#iPr", mm).checked });
      const k = v("#iK");
      Object.assign(d, { kind: k, enh: num("#iE") || undefined, acBonus: num("#iB") || undefined, rarity: v("#iRa") || undefined, attune: $("#iAt", mm).checked });
      if (k === "weapon") Object.assign(d, { damage: v("#iD"), versatile: v("#iV"), dtype: v("#iT"), range: v("#iR"), props: v("#iP").split(",").map(s => s.trim()).filter(Boolean), ranged: $("#iRg", mm).checked });
      if (k === "armor" || k === "shield") Object.assign(d, { ac: num("#iA"), armor: k === "armor" ? v("#iAT") : "Shield", str: num("#iS") || undefined, stealth: !!$("#iSt", mm)?.checked });
      if (!d.attune) it.att = false;
      close(); done();
    };
  });
}

function itemPicker(App, m, done) {
  const c = C(), st = { q: "", kind: "all" };
  App.modal(`<h2>Add equipment from the Codex</h2><p class="md-help" style="margin:0">Item pages, from Library → Import Aurora files or written by hand. Weapons bring their damage and properties, armor its AC.</p>
    <div class="row" style="gap:8px"><select id="ipK" style="width:auto"><option value="all">All items</option>${Object.entries(KINDS).map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select><input type="search" id="ipQ" placeholder="Search: longsword, potion, rare…" style="flex:1"></div>
    <div class="lib-list" id="ipL" style="max-height:52vh"></div>
    <div class="foot"><div style="flex:1"></div><button class="btn primary" data-x>Done</button></div>`, (mm, close) => {
    const draw = () => {
      const terms = st.q.split(/\s+/).filter(Boolean);
      const list = c.notes.filter(n => n.cat === "Items" && (st.kind === "all" || (n.item?.kind || "gear") === st.kind) && terms.every(t => `${n.title} ${n.tags}`.toLowerCase().includes(t)))
        .sort((a, b) => String(a.title).localeCompare(String(b.title))).slice(0, 250);
      $("#ipL", mm).innerHTML = list.map(n => { const d = n.item || {}, sub = [d.damage && `${d.damage} ${d.dtype || ""}`, d.ac && `AC ${d.ac}`, d.lb && `${d.lb} lb`, d.cost, d.rarity].filter(Boolean).join(" · ") || String(n.tags || "").slice(0, 90);
        return `<div class="lib-row"><div class="lib-txt"><b>${esc(n.title)}</b><span>${esc(sub)}</span></div><button class="btn sm" data-pick="${n.id}">${icon("plus")} Add</button></div>`; }).join("")
        || `<p style="color:var(--faint);padding:12px">No item pages${st.q ? " match" : " yet"}. Import weapons, armor and gear with Library → Import Aurora files.</p>`;
      $$("[data-pick]", mm).forEach(b => b.onclick = () => {
        const n = c.notes.find(x => x.id === b.dataset.pick), have = invOf(m).find(x => x.ref === n.id && x.d?.kind === "gear");
        if (have) have.qty++; else invOf(m).push(fromNote(n));
        done(); toast(`${n.title} added to ${m.character || m.player || "their"}'s sheet`);
      });
    };
    $("#ipK", mm).onchange = e => { st.kind = e.target.value; draw(); };
    $("#ipQ", mm).oninput = e => { st.q = e.target.value.toLowerCase(); draw(); };
    $("[data-x]", mm).onclick = close;
    draw();
  });
}

// ---------- phone and print ----------
export function phoneInv(m, c = C(), L = c.sheet || {}) {
  if (!equipOn(c, L) || (!invOf(m).length && !Object.values(m.coins || {}).some(Boolean))) return null;
  const A = armorClass(m, c);
  return { ac: A?.ac ?? null, acParts: A?.parts.join(" · ") || "", lb: totalWeight(m), cap: dnd(c) ? capacity(m) : null,
    coins: COINS.filter(k => m.coins?.[k]).map(k => `${m.coins[k]} ${k}`).join(" · "),
    items: invOf(m).map(it => ({ name: it.name, qty: it.qty, eq: !!it.eq, att: !!it.att, sub: [it.d?.kind === "weapon" && it.d.damage, it.d?.kind === "armor" && it.d.ac && `AC ${it.d.ac}`, it.d?.kind === "shield" && `+${it.d.ac || 2} AC`, it.d?.rarity].filter(Boolean).join(" · ") })) };
}
export function printInv(m, c = C()) {
  if (!equipOn(c) || !invOf(m).length) return "";
  const A = armorClass(m, c), coins = COINS.filter(k => m.coins?.[k]).map(k => `${m.coins[k]} ${k}`).join(" · ");
  return `<div class="full"><h2>Equipment${A ? ` · AC ${A.ac}` : ""} · ${totalWeight(m)} lb${coins ? ` · ${esc(coins)}` : ""}</h2><table class="acts-p">${invOf(m).map(it => `<tr><td>${it.eq ? "☑" : "☐"} <b>${esc(it.name)}</b>${it.qty > 1 ? ` ×${it.qty}` : ""}</td><td>${esc([it.d?.damage, it.d?.ac && `AC ${it.d.ac}`, it.d?.rarity, it.att && "attuned", it.note].filter(Boolean).join(" · "))}</td><td class="mono">${lbOf(it) ? lbOf(it) + " lb" : ""}</td></tr>`).join("")}</table></div>`;
}
