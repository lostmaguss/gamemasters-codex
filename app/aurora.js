// Import Aurora Builder element files (.xml) that the GM owns or wrote: homebrew and their own content packs.
// Nothing is downloaded and nothing ships with the app: the GM picks files from their own computer.
// Spells go to the Codex (Spells), companions and monsters to the Bestiary, items to the Codex (Items),
// and other character options (races, classes, feats, backgrounds...) to the Codex as reference pages.
import { $, $$, esc, icon, toast, uid } from "./util.js";
import { C, save } from "./store.js";
import { systemById } from "./systems.js";

const SPELL = new Set(["Spell"]);
const CREATURE = new Set(["Companion", "Monster", "Creature"]);
const PARTS = new Set(["Companion Trait", "Companion Action", "Companion Reaction", "Companion Legendary Action"]);
const ITEM = new Set(["Magic Item", "Item", "Weapon", "Armor"]);
// character options imported by default; everything else is offered but left unticked
const OPTIONS = ["Race", "Sub Race", "Race Variant", "Class", "Archetype", "Feat", "Background", "Deity", "Condition"];
const SKIP = new Set(["Source", "Information", "Grants", "Support", "Internal"]);

const set = (el, name) => el.querySelector(`:scope > setters > set[name="${name}"]`)?.textContent.trim() || "";

// Aurora description HTML -> Markdown, with dice as roll buttons and embedded elements written out
export function toMarkdown(node, byId, depth = 0) {
  if (!node) return "";
  const walk = n => {
    if (n.nodeType === 3) return n.textContent.replace(/\s+/g, " ");
    if (n.nodeType !== 1) return "";
    const tag = n.tagName.toLowerCase(), kids = () => [...n.childNodes].map(walk).join("");
    switch (tag) {
      case "p": return "\n\n" + kids().trim() + "\n\n";
      case "br": return "\n";
      case "b": case "strong": { const t = kids().trim(); return t ? `**${t}** ` : ""; }
      case "i": case "em": { const t = kids().trim(); return t ? `*${t}* ` : ""; }
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": return `\n\n### ${kids().trim()}\n\n`;
      case "ul": case "ol": return "\n\n" + [...n.children].map((li, i) => (tag === "ol" ? `${i + 1}. ` : "- ") + walk(li).trim()).join("\n") + "\n\n";
      case "li": return kids();
      case "table": {
        const rows = [...n.querySelectorAll("tr")].map(tr => [...tr.children].map(td => walk(td).trim().replace(/\|/g, "/").replace(/\n+/g, " ")));
        if (!rows.length) return "";
        const w = Math.max(...rows.map(r => r.length)), pad = r => [...r, ...Array(w - r.length).fill("")];
        return "\n\n" + [pad(rows[0]), Array(w).fill("---"), ...rows.slice(1).map(pad)].map(r => `| ${r.join(" | ")} |`).join("\n") + "\n\n";
      }
      case "div": {
        // <div element="ID_..."/> pulls another element's text in, as Aurora shows it
        const ref = n.getAttribute("element"), sub = ref && byId.get(ref);
        if (sub && depth < 2) return `\n\n### ${sub.getAttribute("name")}\n\n` + toMarkdown(sub.querySelector(":scope > description"), byId, depth + 1) + "\n\n";
        return "\n\n" + kids() + "\n\n";
      }
      default: return kids();
    }
  };
  return dice(walk(node).replace(/ {2,}/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\*\* ([.,:;)])/g, "**$1").replace(/\* ([.,:;)])/g, "*$1").replace(/\n{3,}/g, "\n\n").trim());
}
// "takes 8d6 fire damage" -> "takes `8d6` fire damage"
const dice = s => s.replace(/`[^`]*`|\b(\d*d\d+(?:\s*[+\-−]\s*\d+)?)\b/g, (m, d) => d ? "`" + d.replace(/\s+/g, "").replace("−", "-") + "`" : m);

const ord = n => n + ({ 1: "st", 2: "nd", 3: "rd" }[n] || "th");
const lead = s => (String(s).match(/-?\d+/) || [""])[0];
const crNum = s => { const t = String(s).trim(); if (t.includes("/")) { const [a, b] = t.split("/").map(Number); return a / b; } return Number(t) || 0; };
const threatOf = cr => cr <= 0.25 ? 1 : cr <= 2 ? 2 : cr <= 5 ? 3 : cr <= 10 ? 4 : 5;

function spellNote(el, byId, sysName) {
  const lvl = Number(set(el, "level")) || 0, school = set(el, "school");
  const comps = [set(el, "hasVerbalComponent") === "true" && "V", set(el, "hasSomaticComponent") === "true" && "S",
    set(el, "hasMaterialComponent") === "true" && ("M" + (set(el, "materialComponent") ? ` (${set(el, "materialComponent")})` : ""))].filter(Boolean).join(", ");
  const conc = set(el, "isConcentration") === "true", ritual = set(el, "isRitual") === "true";
  const head = lvl ? `${ord(lvl)}-level ${school.toLowerCase()}` : `${school} cantrip`;
  const tags = [head, set(el, "range"), set(el, "time"), conc && "concentration", ritual && "ritual"].filter(Boolean).join(" · ");
  const facts = [["Casting time", set(el, "time") + (ritual ? " (ritual)" : "")], ["Range", set(el, "range")], ["Components", comps],
    ["Duration", (conc ? "Concentration, " : "") + set(el, "duration")], ["Classes", (el.querySelector(":scope > supports")?.textContent || "").split(",").map(x => x.trim()).filter(x => x && !/spell|attack|melee|ranged|saving|\$/i.test(x)).join(", ")]]
    .filter(([, v]) => v).map(([k, v]) => `**${k}:** ${v}`).join("  \n");
  return { title: el.getAttribute("name"), cat: "Spells", tags: [sysName, tags, el.getAttribute("source")].filter(Boolean).join(", "),
    body: `*${head}*\n\n${facts}\n\n${toMarkdown(el.querySelector(":scope > description"), byId)}` };
}

// an attack line -> [attack roll, damage roll]
function attackRolls(text) {
  const hit = text.match(/([+\-−]\s*\d+)\s*to hit/i), dmg = text.match(/Hit:\s*\d+\s*\(\s*(\d+d\d+(?:\s*[+\-−]\s*\d+)?)\s*\)/i) || text.match(/(\d+d\d+(?:\s*[+\-−]\s*\d+)?)/);
  return [hit ? "1d20" + hit[1].replace(/\s+/g, "").replace("−", "-").replace(/^(\d)/, "+$1") : "", dmg ? dmg[1].replace(/\s+/g, "").replace("−", "-") : ""];
}

function creature(el, byId, sys) {
  const s = n => set(el, n), cr = s("challenge"), mod = v => { const n = Number(v); return Number.isFinite(n) && v !== "" ? `${v} (${n >= 10 ? "+" : ""}${Math.floor((n - 10) / 2)})` : v; };
  const vals = { HP: lead(s("hp")), Defense: lead(s("ac")), Speed: s("speed"), STR: mod(s("strength")), DEX: mod(s("dexterity")), CON: mod(s("constitution")),
    INT: mod(s("intelligence")), WIS: mod(s("wisdom")), CHA: mod(s("charisma")), CR: cr };
  const stats = {}; for (const k of sys.monster) if (vals[k]) stats[k] = vals[k];
  const abilities = [];
  for (const [key, label] of [["traits", ""], ["actions", ""], ["reactions", "Reaction: "], ["legendaryActions", "Legendary: "]]) {
    for (const id of s(key).split(",").map(x => x.trim()).filter(Boolean)) {
      const p = byId.get(id); if (!p) continue;
      const text = toMarkdown(p.querySelector(":scope > description"), byId).replace(/`/g, ""), name = label + p.getAttribute("name");
      const [atk, dmg] = key === "traits" ? ["", ""] : attackRolls(text);
      abilities.push({ id: uid(), name, roll: atk || (key === "traits" ? "" : dmg), text });
      if (atk && dmg) abilities.push({ id: uid(), name: `${name} damage`, roll: dmg, text: "" });
    }
  }
  const facts = [["Armor Class", s("ac")], ["Hit Points", s("hp")], ["Skills", s("skills")], ["Saving throws", s("saves")], ["Vulnerabilities", s("vulnerabilities")],
    ["Resistances", s("resistances")], ["Immunities", s("immunities")], ["Condition immunities", s("conditionImmunities")], ["Senses", s("senses")], ["Languages", s("languages")]]
    .filter(([, v]) => v).map(([k, v]) => `**${k}:** ${v}`).join("  \n");
  return { id: uid(), name: el.getAttribute("name"), kind: [s("size"), s("type").toLowerCase()].filter(Boolean).join(" ") + (s("alignment") ? `, ${s("alignment")}` : ""),
    tags: ["Aurora", el.getAttribute("source")].filter(Boolean).join(", "), threat: threatOf(crNum(cr)), hp: stats.HP || "", stats, abilities,
    notes: [facts, toMarkdown(el.querySelector(":scope > description"), byId)].filter(Boolean).join("\n\n"), loot: "" };
}

// weapon, armor and gear numbers, kept with the Codex page so a character sheet can equip the item
export function itemData(el) {
  const s = n => set(el, n), at = (n, a) => el.querySelector(`:scope > setters > set[name="${n}"]`)?.getAttribute(a) || "";
  const type = el.getAttribute("type"), sub = s("type"), sup = el.querySelector(":scope > supports")?.textContent || "";
  const props = [...sup.matchAll(/WEAPON_PROPERTY_([A-Z_]+)/g)].map(m => m[1].toLowerCase().replace(/_/g, " ").replace("twohanded", "two-handed")).filter(p => !p.startsWith("special"));
  const kind = type === "Weapon" || (/^weapon/i.test(sub) && type !== "Armor") ? "weapon" : s("armor") === "Shield" || sub === "Shield" ? "shield" : type === "Armor" || /^armor/i.test(sub) ? "armor" : "gear";
  const d = { kind, category: s("category"), cost: s("cost") && s("cost") !== "0" ? `${s("cost")} ${at("cost", "currency") || "gp"}` : "", lb: parseFloat(at("weight", "lb") || s("weight")) || 0 };
  if (s("stackable") === "true") d.stack = true;
  if (s("rarity")) d.rarity = s("rarity");
  if (s("attunement") === "true") d.attune = true;
  const enh = parseInt(s("enhancement")); if (enh) d.enh = enh;
  if (kind === "weapon") Object.assign(d, { damage: s("damage"), dtype: at("damage", "type"), versatile: s("versatile"), range: s("range"), props,
    ranged: /RANGED/.test(sup) || (!!s("range") && !props.includes("thrown")), martial: /MARTIAL/.test(sup) });
  if (kind === "armor") Object.assign(d, { ac: parseInt(s("armorClass")) || 0, armor: s("armor").replace(/^ID_INTERNAL_ARMOR_GROUP_.*/, ""), str: parseInt(s("strength")) || 0, stealth: /disadv/i.test(s("stealth")) });
  if (kind === "shield") d.ac = parseInt(s("armorClass")) || 2;
  // armor class from worn magic items (ring or cloak of protection)
  if (kind === "gear") { const b = [...el.querySelectorAll(":scope > rules > stat")].filter(x => /^ac(:|$)/.test(x.getAttribute("name")) && !x.getAttribute("requirements") && /^-?\d+$/.test(x.getAttribute("value") || "")).reduce((a, x) => a + +x.getAttribute("value"), 0); if (b) d.acBonus = b; }
  for (const k of Object.keys(d)) if (d[k] === "" || (Array.isArray(d[k]) && !d[k].length)) delete d[k];
  return d;
}
function itemNote(el, byId, sysName) {
  const s = n => set(el, n), type = el.getAttribute("type"), d = itemData(el);
  const sub = [s("type") || (d.kind === "gear" ? s("category") || type : type), s("rarity"), d.attune ? "requires attunement" : ""].filter(Boolean).join(" · ");
  const facts = [["Cost", d.cost], ["Weight", d.lb && `${d.lb} lb.`], ["Damage", d.damage && `\`${d.damage}\` ${d.dtype || ""}`.trim()], ["Two hands", d.versatile && `\`${d.versatile}\``], ["Range", d.range],
    ["Properties", d.props?.join(", ")], ["Armor Class", d.kind === "armor" ? `${d.ac}${d.armor ? ` (${d.armor.toLowerCase()})` : ""}` : d.kind === "shield" ? `+${d.ac}` : d.acBonus ? `+${d.acBonus} while worn` : ""],
    ["Strength", d.str && `${d.str}`], ["Stealth", d.stealth && "disadvantage"]].filter(([, v]) => v).map(([k, v]) => `**${k}:** ${v}`).join("  \n");
  return { title: el.getAttribute("name"), cat: "Items", tags: [sysName, sub, el.getAttribute("source")].filter(Boolean).join(", "), item: d,
    body: [sub && `*${sub}*`, facts, toMarkdown(el.querySelector(":scope > description"), byId)].filter(Boolean).join("\n\n") };
}

const optionNote = (el, byId, sysName) => ({ title: el.getAttribute("name"), cat: "Other", tags: [sysName, el.getAttribute("type"), el.getAttribute("source")].filter(Boolean).join(", "),
  body: toMarkdown(el.querySelector(":scope > description"), byId) || "*(No description in the file.)*" });

// read the files: every <element>, by id, and grouped by type
export async function readAurora(files) {
  const byId = new Map(), all = [], bad = [];
  for (const f of files) {
    const doc = new DOMParser().parseFromString(await f.text(), "application/xml");
    if (doc.querySelector("parsererror") || !doc.querySelector("element")) { bad.push(f.name); continue; }
    for (const el of doc.querySelectorAll("element[name][type]")) { all.push(el); if (el.getAttribute("id")) byId.set(el.getAttribute("id"), el); }
  }
  const types = {};
  for (const el of all) { const t = el.getAttribute("type"); if (PARTS.has(t) || SKIP.has(t)) continue; (types[t] ||= []).push(el); }
  return { byId, types, bad, files: files.length - bad.length };
}

const where = t => SPELL.has(t) ? "Codex · Spells" : CREATURE.has(t) ? "Bestiary" : ITEM.has(t) ? "Codex · Items" : "Codex · Other";
const onByDefault = t => SPELL.has(t) || CREATURE.has(t) || ITEM.has(t) || OPTIONS.includes(t);

// add the chosen types to the campaign; returns counts
export function importAurora({ byId, types }, chosen) {
  const c = C(), sys = systemById("dnd5e"), sysName = sys.name;
  const notes = new Map(c.notes.map(n => [`${n.cat}|${String(n.title).toLowerCase()}`, n])), beasts = new Set(c.bestiary.map(b => String(b.name).toLowerCase()));
  const out = { notes: 0, creatures: 0, skipped: 0, updated: 0 };
  for (const t of chosen) for (const el of types[t] || []) {
    if (CREATURE.has(t)) {
      const k = el.getAttribute("name").toLowerCase(); if (beasts.has(k)) { out.skipped++; continue; }
      c.bestiary.push(creature(el, byId, sys)); beasts.add(k); out.creatures++; continue;
    }
    const n = SPELL.has(t) ? spellNote(el, byId, sysName) : ITEM.has(t) ? itemNote(el, byId, sysName) : optionNote(el, byId, sysName);
    const k = `${n.cat}|${n.title.toLowerCase()}`, old = notes.get(k);
    // an item imported before 1.40 gets its weapon and armor data, without touching its text
    if (old) { if (n.item && !old.item) { old.item = n.item; out.updated++; } else out.skipped++; continue; }
    const fresh = { id: uid(), ...n, updated: Date.now() }; c.notes.push(fresh); notes.set(k, fresh); out.notes++;
  }
  if (out.creatures) for (const k of sys.monster) if (!c.statTemplate.includes(k)) c.statTemplate.push(k);
  save(); return out;
}

export function auroraModal(App, { onAdd } = {}) {
  App.modal(`<h2>Import Aurora files</h2>
    <p class="md-help">Pick Aurora Builder element files (.xml) from your computer: your homebrew, or content you own. Spells and items go to the Codex, companions and monsters to the Bestiary, and races, classes, feats and backgrounds to the Codex as reference pages. Nothing is downloaded and nothing leaves your computer.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="auFiles">${icon("plus")} Choose files</button><button class="btn" id="auDir">${icon("plus")} Choose a folder</button>
      <input type="file" id="auIn" accept=".xml" multiple hidden><input type="file" id="auInDir" webkitdirectory multiple hidden></div>
    <div id="auOut"></div>
    <div class="foot"><div style="flex:1"></div><button class="btn" data-x>Close</button><button class="btn primary" id="auGo" disabled>Import</button></div>`, (m, close) => {
    let data = null;
    const pick = async list => {
      const files = [...list].filter(f => /\.xml$/i.test(f.name));
      if (!files.length) { $("#auOut", m).innerHTML = `<p class="md-help">No .xml files there.</p>`; return; }
      $("#auOut", m).innerHTML = `<p class="md-help">Reading ${files.length} file${files.length > 1 ? "s" : ""}…</p>`;
      data = await readAurora(files);
      const ts = Object.entries(data.types).sort((a, b) => onByDefault(b[0]) - onByDefault(a[0]) || b[1].length - a[1].length);
      $("#auOut", m).innerHTML = (ts.length ? `<p class="md-help" style="margin:10px 0 6px">Found in ${data.files} file${data.files === 1 ? "" : "s"}. Tick what to add; anything already in the campaign with the same name is skipped.</p>
        <div class="lib-list" style="max-height:300px">${ts.map(([t, els]) => `<label class="lib-row" style="cursor:pointer"><input type="checkbox" data-t="${esc(t)}" ${onByDefault(t) ? "checked" : ""}>
          <div class="lib-txt"><b>${esc(t)} · ${els.length}</b><span>${where(t)}</span><p>${els.slice(0, 6).map(e => esc(e.getAttribute("name"))).join(", ")}${els.length > 6 ? "…" : ""}</p></div></label>`).join("")}</div>`
        : `<p class="md-help">No Aurora elements in these files.</p>`)
        + (data.bad.length ? `<p class="md-help">Not Aurora element files, skipped: ${data.bad.map(esc).join(", ")}</p>` : "");
      $("#auGo", m).disabled = !ts.length;
    };
    $("#auFiles", m).onclick = () => $("#auIn", m).click();
    $("#auDir", m).onclick = () => $("#auInDir", m).click();
    $("#auIn", m).onchange = e => pick(e.target.files);
    $("#auInDir", m).onchange = e => pick(e.target.files);
    $("[data-x]", m).onclick = close;
    $("#auGo", m).onclick = () => {
      const chosen = $$("[data-t]", m).filter(b => b.checked).map(b => b.dataset.t);
      if (!chosen.length) return toast("Tick at least one type");
      const r = importAurora(data, chosen);
      toast(`Added ${r.notes} Codex page${r.notes === 1 ? "" : "s"} and ${r.creatures} creature${r.creatures === 1 ? "" : "s"}` + (r.updated ? ` · ${r.updated} item${r.updated === 1 ? "" : "s"} given equipment data` : "") + (r.skipped ? ` · ${r.skipped} already there` : ""));
      onAdd?.(); close();
    };
  });
}
