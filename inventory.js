// BILGON — Inventory: raw material stock, models (BOM + ready stock + kitne bana sakte), orders estimate, history
import { F, db, $, esc, num, r2, r3, fmt, rs, today, byName, byModel, sizeOf, alive, docs, toast, loading, fail, S, isOwner, isMgr, openModal, val, trash, partyField, partyNames } from './core.js';

const I = {}; window.I = I;
const st = {items: [], models: [], orders: [], txns: [], q: '', iq: '', cat: '', sort: 'name', catList: []};
try { const v = JSON.parse(localStorage.getItem('bilgon_inv_view') || '{}'); if (v.sort) st.sort = v.sort; if (typeof v.cat === 'string') st.cat = v.cat; } catch (e) {}
const saveView = () => { try { localStorage.setItem('bilgon_inv_view', JSON.stringify({cat: st.cat, sort: st.sort})); } catch (e) {} };
export const INV = st;
const item = id => st.items.find(x => x.id === id);
const model = id => st.models.find(x => x.id === id);
const isLow = i => i.stock <= 0 || (num(i.min) > 0 && i.stock <= num(i.min));

/* Bundle mein aata hai, piece mein lagta hai (nut bolt, screw…): item.sub = {unit:'pcs', per:500}.
   Stock, rate, PO sab kharid ki unit (bundle) mein hi rehta hai; BOM mein sq = kitne piece, qty = wahi bundle mein (sq / per). */
const r6 = x => Math.round(x * 1e6) / 1e6;
const subOf = i => i && i.sub && num(i.sub.per) > 1 && i.sub.unit ? {unit: i.sub.unit, per: num(i.sub.per)} : null;
const qtyU = (it, q) => { const u = subOf(it); return u ? `${fmt(r2(q * u.per))} ${esc(u.unit)}` : `${fmt(q)} ${esc(it?.unit || '')}`; };
const subTxt = (it, q = it.stock) => subOf(it) ? ` <span class="small muted" style="font-weight:500">= ${qtyU(it, q)}</span>` : '';
function watch(after){
  F.getDoc(F.doc(db, 'meta', 'inv_cats')).then(d => { st.catList = (d.exists() && d.data().list) || []; renderStock(); }).catch(() => {});
  let a = false, b = false;
  S.unsubs.push(F.onSnapshot(F.collection(db, 'inv_items'), s => { st.items = docs(s).filter(alive).map(i => ({...i, stock: r6(num(i.stock))})).sort(byName); a = true; if (a && b) after(); }, fail));
  S.unsubs.push(F.onSnapshot(F.collection(db, 'models'), s => { st.models = docs(s).filter(alive).map(m => ({...m, stock: num(m.stock), bom: m.bom || []})).sort(byModel); b = true; if (a && b) after(); }, fail));
}
function canMake(m){
  if (!m.bom || !m.bom.length) return {n: null, bottleneck: null};
  let n = Infinity, bottleneck = null;
  for (const b of m.bom) { const it = item(b.itemId); const s = it ? it.stock : 0; const k = b.qty > 0 ? Math.floor(s / b.qty + 1e-6) : Infinity; if (k < n) { n = k; bottleneck = it; } }
  return {n: n === Infinity ? 0 : n, bottleneck};
}
const addTxn = (b, t) => b.set(F.doc(F.collection(db, 'inv_txns')), {...t, by: S.role, at: F.serverTimestamp(), deleted: false});

/* ================= RAW MATERIAL STOCK (owner + head) ================= */
const value = i => r2(num(i.stock) * num(i.rate));
I.isearch = v => { st.iq = v; renderStock(); };
// saari categories: owner ki banayi list (khaali bhi) + materials mein jo likhi hain
function allCatNames(){
  const out = [], seen = new Set(), add = c => { const k = (c || '').trim(); if (k && !seen.has(k.toLowerCase())) { seen.add(k.toLowerCase()); out.push(k); } };
  st.catList.forEach(add); st.items.forEach(i => add(i.cat)); return out;
}
I.icat = c => { st.cat = st.cat === c ? '' : c; saveView(); renderStock(); };
I.isort = v => { st.sort = v; saveView(); renderStock(); };
const SORTS = {name: 'Naam (A→Z)', code: 'Code', low: 'Sabse kam stock pehle', high: 'Sabse zyada stock pehle', value: 'Sabse zyada value', rack: 'Rack / jagah'};
const cmpNat = (a, b) => String(a || '').localeCompare(String(b || ''), 'en', {numeric: true, sensitivity: 'base'});
// stock kitna "bacha" hai reorder level ke hisaab se: 0 = khatam, 1 = reorder pe, zyada = theek
const health = i => num(i.min) > 0 ? i.stock / num(i.min) : (i.stock > 0 ? 99 : 0);
function sortItems(list){
  const by = {
    name: (a, b) => cmpNat(a.name, b.name),
    code: (a, b) => (!a.code - !b.code) || cmpNat(a.code, b.code) || cmpNat(a.name, b.name),
    low: (a, b) => health(a) - health(b) || cmpNat(a.name, b.name),
    high: (a, b) => b.stock - a.stock || cmpNat(a.name, b.name),
    value: (a, b) => value(b) - value(a) || cmpNat(a.name, b.name),
    rack: (a, b) => (!a.rack - !b.rack) || cmpNat(a.rack, b.rack) || cmpNat(a.name, b.name)}[st.sort] || ((a, b) => cmpNat(a.name, b.name));
  return list.slice().sort(by);
}
function renderStock(){
  if (S.tab !== 'inv:stock') return;
  const own = isMgr(), boss = isOwner(), q = st.iq.toLowerCase();
  if (st.sort === 'value' && !boss) st.sort = 'name';
  const allCats = {}; allCatNames().forEach(c => allCats[c] = 0); st.items.forEach(i => { const c = i.cat || 'Baaki'; allCats[c] = (allCats[c] || 0) + 1; });
  if (st.cat && st.cat !== '__low' && !(st.cat in allCats)) st.cat = '';
  const list = sortItems(st.items.filter(i => (!q || `${i.name} ${i.cat || ''} ${i.code || ''} ${i.rack || ''}`.toLowerCase().includes(q))
    && (!st.cat || (st.cat === '__low' ? isLow(i) : (i.cat || 'Baaki') === st.cat))));
  const low = st.items.filter(isLow), total = st.items.reduce((s, i) => s + value(i), 0);
  // naam/code: category ke dibbe · rack: rack ke dibbe · baaki sort: ek hi list (taaki sort poori list pe dikhe)
  const gk = st.sort === 'rack' ? (i => i.rack ? '📍 ' + i.rack : '📍 Rack nahi likha') : (st.sort === 'name' || st.sort === 'code') ? (i => i.cat || 'Baaki') : (() => SORTS[st.sort]);
  const cats = {}; list.forEach(i => (cats[gk(i)] = cats[gk(i)] || []).push(i));
  const gorder = Object.keys(cats).sort((a, b) => (a === '📍 Rack nahi likha') - (b === '📍 Rack nahi likha') || cmpNat(a, b));
  const had = document.activeElement?.id === 'iq';
  const chip = (k, label, n, cls = '') => `<button class="fchip ${cls} ${st.cat === k ? 'on' : ''}" onclick="I.icat('${esc(k).replace(/'/g, '&#39;')}')">${label} <span>${n}</span></button>`;
  $('#view').innerHTML = `
  <div class="bar"><h2>Raw Material Stock</h2><span>${boss ? '<button onclick="I.catModal()">🗂 Categories</button> <button onclick="I.importModal()">⬆ Excel se import</button> ' : ''}${own ? '<button class="primary" onclick="I.itemModal()">+ Naya material</button>' : ''}</span></div>
  <div class="kpis"><div><b>${st.items.length}</b><span>Materials</span></div><div><b class="${low.length ? 'bad' : ''}">${low.length}</b><span>Reorder level pe / khatam</span></div>
    ${boss ? `<div><b>${rs(total)}</b><span>Stock ki value (last rate se)</span></div>` : ''}<div><b>${fmt(st.models.reduce((s, m) => s + m.stock, 0))}</b><span>Final goods (ready)</span></div></div>
  ${low.length && own ? `<div class="alert r" onclick="BILGON.open('inv:reorder')"><span class="ic">🛒</span><div><b>${low.length} material reorder level pe hain</b><span class="small muted">Kharidne ki list dekho →</span></div></div>` : ''}
  <div class="ifilt"><input id="iq" placeholder="🔍 Naam, code ya rack se dhoondo…" value="${esc(st.iq)}" oninput="I.isearch(this.value)">
    <select onchange="I.isort(this.value)" title="Sort">${Object.keys(SORTS).filter(k => k !== 'value' || boss).map(k => `<option value="${k}" ${st.sort === k ? 'selected' : ''}>↕ ${SORTS[k]}</option>`).join('')}</select></div>
  <div class="fchips">${chip('', 'Sab', st.items.length)}${Object.keys(allCats).sort(cmpNat).map(c => chip(c, esc(c), allCats[c])).join('')}${low.length ? chip('__low', '⚠ Kam stock', low.length, 'lowc') : ''}</div>
  ${gorder.length ? gorder.map(c => `<div class="box"><h3>${esc(c)} <span class="chip">${cats[c].length}</span></h3><div class="elist">${cats[c].map(i => `<div class="ei ${isLow(i) ? 'lowi' : ''}"><div class="l1"><b>${i.code ? `<span class="icode">${esc(i.code)}</span> ` : ''}${esc(i.name)}${i.rack ? ` <span class="irack">📍 ${esc(i.rack)}</span>` : ''}</b><b>${fmt(i.stock)} ${esc(i.unit)}${subTxt(i)}</b></div>
    <div class="l2"><span>${i.stock <= 0 ? '<span class="pill p-bad">Khatam</span>' : isLow(i) ? '<span class="pill p-warn">Reorder</span>' : '<span class="pill p-ok">OK</span>'}${num(i.min) ? ' Reorder at ' + fmt(i.min) : ''}</span><span>${own && num(i.rate) ? rs(i.rate) + '/' + esc(i.unit) + (boss ? ' · ' + rs(value(i)) : '') : ''}</span></div>
    <div class="acts"><button class="sm okb" onclick="I.move('${i.id}','IN')">+ IN</button><button class="sm warnb" onclick="I.move('${i.id}','OUT')">− OUT</button>${own ? `<button class="sm del" onclick="I.damage('${i.id}')">🗑 Kharab</button>` : ''}
    ${own ? `<button class="sm" onclick="I.adjust('${i.id}')">Physical count</button><button class="sm" onclick="I.itemModal('${i.id}')">Edit</button>${boss ? `<button class="sm del" onclick="I.delItem('${i.id}')">Delete</button>` : ''}` : ''}</div></div>`).join('')}</div></div>`).join('')
    : `<div class="box"><div class="empty">${st.items.length ? (st.cat ? 'Is filter mein kuch nahi. Upar "Sab" dabao.' : 'Kuch nahi mila.') : 'Abhi koi material nahi.' + (own ? ' "+ Naya material" se current stock daalo.' : '')}</div></div>`}`;
  if (had) { const el = $('#iq'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  const on = document.querySelector('.fchip.on'), row = on?.parentElement; if (row) row.scrollLeft = Math.max(0, on.offsetLeft - row.offsetLeft - 40);
}
/* ================= EXCEL / CSV SE IMPORT (owner) =================
   Koi bhi Excel chalega: app khud column pehchanta hai (naam, unit, category, stock, rate, reorder),
   galat pehchana toh dropdown se badal lo. Pehle preview, phir import. Jo naam pehle se hai uska stock "ginti" ki tarah set hota hai. */
const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
export const loadXLSX = () => window.XLSX ? Promise.resolve(window.XLSX) : new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = XLSX_URL; sc.onload = () => ok(window.XLSX); sc.onerror = () => no(new Error('Excel reader load nahi hua — internet check karo.')); document.head.appendChild(sc); });
const FIELDS = [
  ['name', 'Material ka naam *', ['name', 'item', 'item name', 'material', 'material name', 'particular', 'particulars', 'description', 'product', 'saman', 'maal', 'naam', 'item description']],
  ['unit', 'Unit', ['unit', 'uom', 'units', 'ikai', 'unit of measure']],
  ['cat', 'Category', ['category', 'group', 'cat', 'type', 'item group', 'section']],
  ['stock', 'Stock (abhi kitna hai)', ['stock', 'qty', 'quantity', 'balance', 'closing', 'closing stock', 'current stock', 'in hand', 'stock in hand', 'available', 'bal qty', 'closing qty']],
  ['rate', 'Rate ₹', ['rate', 'price', 'cost', 'unit price', 'purchase rate', 'rate rs', 'mrp', 'per unit']],
  ['min', 'Reorder level', ['min', 'minimum', 'reorder', 'reorder level', 'min stock', 'minimum stock', 'alert']],
  ['rq', 'Kitna mangwana', ['reorder qty', 'order qty', 'reorder quantity', 'mangwana']],
  ['code', 'Item code', ['code', 'item code', 'sku', 'part no', 'part number', 'item no', 'sr code']],
  ['rack', 'Rack / jagah', ['rack', 'location', 'bin', 'shelf', 'jagah', 'place', 'rack no']]];
const norm = v => String(v ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const numOf = v => { if (typeof v === 'number') return v; const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : 0; };
const unitOf = v => { const m = String(v ?? '').match(/[\d.,]+\s*([a-zA-Z]{1,6})\s*$/); return m ? m[1].toLowerCase() : ''; };
const imp = {wb: null, sheet: '', rows: [], head: 0, map: {}};
I.importModal = () => openModal({title: '⬆ Excel / CSV se material import',
  body: `<p class="small muted" style="margin-top:0">Store ki Excel file chuno (.xlsx, .xls ya .csv). Columns app khud pehchanega, preview dekh ke hi import hoga.</p>
    <label>File<input type="file" id="impFile" accept=".xlsx,.xls,.csv" onchange="I.impRead(this.files[0])"></label>
    <div id="impBox"></div>`,
  onSubmit: async () => I.impRun()});
I.impRead = async file => {
  if (!file) return; const box = $('#impBox'); box.innerHTML = '<p class="muted">Padh rahe hain…</p>';
  try {
    const X = await loadXLSX(); imp.wb = X.read(await file.arrayBuffer(), {type: 'array'});
    imp.sheet = imp.wb.SheetNames[0]; I.impSheet(imp.sheet);
  } catch (e) { box.innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
};
I.impSheet = name => {
  imp.sheet = name; const X = window.XLSX;
  const rows = X.utils.sheet_to_json(imp.wb.Sheets[name], {header: 1, defval: '', raw: true}).filter(r => r.some(c => String(c).trim() !== ''));
  // header = pehli row jisme 2+ shabd waale cells hon aur koi naam jaisa column ho
  let h = rows.findIndex(r => r.filter(c => /[a-z]/i.test(String(c))).length >= 2 && r.some(c => FIELDS[0][2].includes(norm(c))));
  if (h < 0) h = rows.findIndex(r => r.filter(c => /[a-z]/i.test(String(c))).length >= 2); if (h < 0) h = 0;
  imp.rows = rows; imp.head = h; imp.map = {};
  const hdr = rows[h] || [];
  FIELDS.forEach(([k, , syn]) => { let i = hdr.findIndex(c => syn.includes(norm(c))); if (i < 0) i = hdr.findIndex(c => syn.some(x => x.length > 3 && norm(c).includes(x))); if (i >= 0 && !Object.values(imp.map).includes(i)) imp.map[k] = i; });
  I.impShow();
};
I.impMap = (k, v) => { if (v === '') delete imp.map[k]; else imp.map[k] = Number(v); I.impShow(); };
function impParse(){
  const m = imp.map, out = new Map(), dup = [];
  if (m.name === undefined) return {list: [], dup};
  imp.rows.slice(imp.head + 1).forEach(r => {
    const name = String(r[m.name] ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!name || /^(total|grand total|sub total)$/i.test(name)) return;
    const stockCell = m.stock !== undefined ? r[m.stock] : '';
    const d = {name, unit: (m.unit !== undefined ? String(r[m.unit]).trim().toLowerCase().slice(0, 12) : '') || unitOf(stockCell) || 'pcs',
      cat: m.cat !== undefined ? String(r[m.cat]).trim().slice(0, 40) : '', stock: m.stock !== undefined ? r3(Math.max(0, numOf(stockCell))) : null,
      rate: m.rate !== undefined ? r2(Math.max(0, numOf(r[m.rate]))) : null, min: m.min !== undefined ? Math.max(0, numOf(r[m.min])) : null, rq: m.rq !== undefined ? Math.max(0, numOf(r[m.rq])) : null,
      code: m.code !== undefined ? String(r[m.code] ?? '').trim().toUpperCase().replace(/\s+/g, '-').slice(0, 20) : '', rack: m.rack !== undefined ? String(r[m.rack] ?? '').trim().slice(0, 30) : ''};
    const key = name.toLowerCase(); if (out.has(key)) dup.push(name); out.set(key, d);
  });
  const list = [...out.values()].map(d => ({...d, ex: st.items.find(i => i.name.toLowerCase() === d.name.toLowerCase())}));
  return {list, dup};
}
I.impShow = () => {
  const hdr = imp.rows[imp.head] || [], {list, dup} = impParse(), nw = list.filter(d => !d.ex).length, up = list.length - nw;
  const opt = k => `<select onchange="I.impMap('${k}',this.value)" style="width:auto"><option value="">— nahi hai —</option>${hdr.map((c, i) => `<option value="${i}" ${imp.map[k] === i ? 'selected' : ''}>${esc(String(c) || 'Column ' + (i + 1))}</option>`).join('')}</select>`;
  $('#impBox').innerHTML = `
    ${imp.wb.SheetNames.length > 1 ? `<label>Sheet<select onchange="I.impSheet(this.value)">${imp.wb.SheetNames.map(n => `<option ${n === imp.sheet ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
    <div class="box" style="margin:8px 0"><h3 style="margin-top:0">Kaunsa column kya hai</h3><table>${FIELDS.map(([k, l]) => `<tr><td>${l}</td><td>${opt(k)}</td></tr>`).join('')}</table></div>
    ${imp.map.name === undefined ? '<p class="bad">Material ke naam wala column chuno.</p>' : `
    <p><b>${list.length}</b> material mile: <b class="ok">${nw} naye</b> · <b>${up} pehle se hain</b> (unka stock Excel wale number pe set hoga${imp.map.rate !== undefined ? ', rate bhi' : ''})${dup.length ? ` · <span class="bad">${dup.length} naam do baar the, aakhri wala liya</span>` : ''}</p>
    <div class="box" style="max-height:260px;overflow:auto;margin:0"><table><tr><th>Naam</th><th>Unit</th><th>Category</th><th class="num">Stock</th><th class="num">Rate</th><th></th></tr>
      ${list.slice(0, 60).map(d => `<tr><td>${esc(d.name)}</td><td>${esc(d.unit)}</td><td>${esc(d.cat)}</td><td class="num">${d.stock === null ? '—' : fmt(d.stock)}</td><td class="num">${d.rate === null ? '—' : rs(d.rate)}</td><td>${d.ex ? '<span class="pill p-grey">update</span>' : '<span class="pill p-ok">naya</span>'}</td></tr>`).join('')}
    </table>${list.length > 60 ? `<p class="small muted">…aur ${list.length - 60}</p>` : ''}</div>`}`;
  const ok = $('#dlgOk'); if (ok) ok.textContent = list.length ? `Import (${list.length})` : 'Import';
};
I.impRun = async () => {
  if (!imp.wb) return 'Pehle file chuno.';
  const {list} = impParse(); if (!list.length) return 'Import karne ko kuch nahi mila. Naam wala column check karo.';
  let b = F.writeBatch(db), n = 0;
  const flush = async () => { if (n) { await b.commit(); b = F.writeBatch(db); n = 0; } };
  for (const d of list) {
    if (d.ex) {
      const patch = {}; if (d.rate !== null && d.rate > 0) patch.rate = d.rate; if (d.min !== null) patch.min = d.min; if (d.rq !== null) patch.reorderQty = d.rq; if (d.cat && !d.ex.cat) patch.cat = d.cat; if (d.code) patch.code = d.code; if (d.rack) patch.rack = d.rack;
      if (d.stock !== null && r3(d.stock - num(d.ex.stock)) !== 0) { patch.stock = d.stock; addTxn(b, {itemId: d.ex.id, name: d.ex.name, unit: d.ex.unit, qty: r3(d.stock - num(d.ex.stock)), type: 'ADJUST', date: today(), note: 'Excel import'}); n++; }
      if (Object.keys(patch).length) { b.update(F.doc(db, 'inv_items', d.ex.id), patch); n++; }
    } else {
      const ref = F.doc(F.collection(db, 'inv_items')), stock = d.stock || 0;
      b.set(ref, {name: d.name, code: d.code, rack: d.rack, unit: d.unit, cat: d.cat, min: d.min || 0, reorderQty: d.rq || 0, rate: d.rate || 0, stock, deleted: false}); n++;
      if (stock) { addTxn(b, {itemId: ref.id, name: d.name, unit: d.unit, qty: stock, type: 'OPENING', date: today(), note: 'Excel import'}); n++; }
    }
    if (n >= 400) await flush();
  }
  await flush(); imp.wb = null; toast(`✓ ${list.length} material import ho gaye`);
};

// Models ka order: ↑↓ dabao → sab models ko 1,2,3… number mil jata hai (thekedar ki list mein bhi yahi order)
I.moveModel = async (id, d) => {
  const list = st.models.slice(), i = list.findIndex(m => m.id === id), j = i + d;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  const b = F.writeBatch(db); list.forEach((m, k) => { if (m.order !== k + 1) b.update(F.doc(db, 'models', m.id), {order: k + 1}); });
  try { await b.commit(); } catch (e) { toast(e.message, true); }
};
// Code apne aap: category ke pehle 2-3 akshar + agla number (Copper → CU-03, Electronics → EL-05)
const PREF = {copper: 'CU', electronics: 'EL', cabinet: 'CB', body: 'CB', core: 'CR', lamination: 'CR', hardware: 'HW', packing: 'PK', wire: 'WR'};
function codePrefix(cat, name){
  const t = `${cat || ''} ${name || ''}`.toLowerCase();
  for (const k in PREF) if (t.includes(k)) return PREF[k];
  const w = (cat || name || 'IT').replace(/[^a-zA-Z ]/g, '').trim().split(/\s+/);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || 'IT').slice(0, 2)).toUpperCase();
}
I.autoCode = () => {
  const f = $('#dlgForm'), pre = codePrefix(f.elements.cat.value, f.elements.nm.value);
  const used = st.items.map(i => (i.code || '').toUpperCase()).filter(c => c.startsWith(pre + '-')).map(c => parseInt(c.slice(pre.length + 1)) || 0);
  f.elements.code.value = pre + '-' + String((used.length ? Math.max(...used) : 0) + 1).padStart(2, '0');
};
/* ---- Categories (owner): nayi banao, naam badlo, do ko milao, khaali hatao ---- */
const catCount = c => st.items.filter(i => (i.cat || '').toLowerCase() === c.toLowerCase()).length;
function catRow(c){
  const n = catCount(c);
  return `<div class="row catrow"><input class="cn" data-old="${esc(c)}" value="${esc(c)}" maxlength="40"><span class="chip">${n} material</span>
    ${n ? '<span style="width:34px"></span>' : `<button type="button" class="x" title="Hatao" onclick="this.parentElement.remove()">✕</button>`}</div>`;
}
I.catAdd = () => {
  const el = $('#catNew'), v = el.value.trim().slice(0, 40); if (!v) { el.focus(); return; }
  const have = [...document.querySelectorAll('#catRows .cn')].map(x => x.value.trim().toLowerCase());
  if (have.includes(v.toLowerCase())) { $('#dlgErr').textContent = '"' + v + '" pehle se hai.'; return; }
  $('#catRows').insertAdjacentHTML('beforeend', catRow(v)); el.value = ''; el.focus(); $('#dlgErr').textContent = '';
};
I.catModal = () => {
  const cats = allCatNames().sort(cmpNat);
  openModal({title: '🗂 Categories', ok: 'Save',
    body: `<p class="small muted" style="margin-top:0">Naam badlo toh us category ke saare material apne aap nayi naam mein chale jayenge. Kisi ka naam badal ke <b>doosri category ka naam</b> likh doge toh dono <b>mil jayengi</b>. ✕ sirf khaali category pe aata hai.</p>
      <div id="catRows">${cats.map(catRow).join('') || '<p class="muted">Abhi koi category nahi.</p>'}</div>
      <div class="row" style="margin-top:10px"><input id="catNew" placeholder="Nayi category, jaise Hardware" maxlength="40" onkeydown="if(event.key==='Enter'){event.preventDefault();I.catAdd()}"><button type="button" class="sm" onclick="I.catAdd()">+ Banao</button></div>`,
    onSubmit: async f => {
      const rows = [...f.querySelectorAll('#catRows .cn')].map(x => ({old: x.dataset.old || '', name: x.value.trim().slice(0, 40)}));
      if (rows.some(r => !r.name)) return 'Category ka naam khaali nahi ho sakta.';
      // naya naam pehle se kisi aur ka ho toh wahi spelling (merge)
      const finalOf = {}, list = [];
      rows.sort((x, y) => (x.name !== x.old) - (y.name !== y.old));   // jo naam nahi badle unki spelling pehle (milane pe wahi rahe)
      rows.forEach(r => { const hit = list.find(x => x.toLowerCase() === r.name.toLowerCase()); const nm = hit || r.name; if (!hit) list.push(nm); if (r.old) finalOf[r.old.toLowerCase()] = nm; });
      const moves = st.items.filter(i => i.cat && finalOf[i.cat.toLowerCase()] !== undefined && finalOf[i.cat.toLowerCase()] !== i.cat);
      const merged = rows.length - list.length;
      let b = F.writeBatch(db), n = 0;
      for (const i of moves) { b.update(F.doc(db, 'inv_items', i.id), {cat: finalOf[i.cat.toLowerCase()]}); if (++n >= 400) { await b.commit(); b = F.writeBatch(db); n = 0; } }
      if (n) await b.commit();
      await F.setDoc(F.doc(db, 'meta', 'inv_cats'), {list});
      st.catList = list; if (st.cat && finalOf[st.cat.toLowerCase()]) st.cat = finalOf[st.cat.toLowerCase()]; saveView();
      toast('✓ Saved' + (moves.length ? ` · ${moves.length} material ki category badli` : '') + (merged ? ` · ${merged} category mila di` : '')); renderStock();
    }});
};
I.itemModal = id => {
  const it = id ? item(id) : null, cats = allCatNames();
  openModal({title: it ? 'Edit — ' + it.name : 'Naya raw material',
    body: `<label>Material ka naam<input name="nm" required value="${esc(it?.name)}" placeholder="e.g. Copper wire 22 SWG"></label>
      <div class="two"><label>Item code <a href="#" class="small" onclick="event.preventDefault();I.autoCode()">(apne aap banao)</a><input name="code" value="${esc(it?.code || '')}" placeholder="e.g. CU-01" style="text-transform:uppercase"></label>
        <label>Rack / jagah (kahan rakha hai)<input name="rack" list="iracks" value="${esc(it?.rack || '')}" placeholder="e.g. Rack A-3"></label></div>
      <datalist id="iracks">${[...new Set(st.items.map(i => i.rack).filter(Boolean))].sort(cmpNat).map(r => `<option value="${esc(r)}">`).join('')}</datalist>
      <div class="two"><label>Unit<input name="unit" list="iunits" required value="${esc(it?.unit || 'pcs')}"></label><label>Category<input name="cat" list="icats" value="${esc(it?.cat || '')}" placeholder="Copper, Electronics…"></label></div>
      <div class="subbox"><b class="small">🔩 Bundle / box mein aata hai par piece mein lagta hai? (nut, bolt, screw…)</b>
        <div class="two" style="margin-top:6px"><label>1 bundle / box mein kitne<input name="sper" type="number" step="any" min="0" inputmode="decimal" value="${subOf(it)?.per || ''}" placeholder="e.g. 500 (warna khaali)"></label><label>Andar ki unit<input name="sunit" list="iunits" value="${esc(subOf(it)?.unit || 'pcs')}"></label></div>
        <p class="small muted" style="margin:-4px 0 0">Upar <b>Unit</b> mein "bundle" likho. Phir BOM mein seedha pieces likh sakoge, jaise 10 bolt.</p></div>
      <div class="two"><label>Reorder level (itna bachne pe alert)<input name="min" type="number" step="any" min="0" value="${it ? num(it.min) : 0}"></label><label>Kitna mangwana (reorder qty)<input name="rq" type="number" step="any" min="0" value="${it ? num(it.reorderQty) : ''}"></label></div>
      <label>Rate ₹ per unit (supplier se maal aane pe apne aap update hota hai)<input name="rate" type="number" step="any" min="0" value="${it ? num(it.rate) : ''}"></label>
      ${it ? '<p class="small muted">Stock badalna ho toh IN / OUT / Physical count use karo.</p>' : '<label>Abhi kitna stock hai<input name="stock" type="number" step="any" min="0" value="0"></label>'}
      <p class="small muted">Tip: reorder level = roz ka kharch × supplier ko lagne wale din + thoda safety.</p>
      <datalist id="iunits"><option value="pcs"><option value="bundle"><option value="packet"><option value="kg"><option value="m"><option value="roll"><option value="set"><option value="ltr"><option value="box"></datalist>
      <datalist id="icats">${(cats.length ? cats : ['Copper / Winding', 'Electronics', 'Cabinet / Body', 'Core / Lamination', 'Hardware', 'Packing']).map(c => `<option value="${esc(c)}">`).join('')}</datalist>`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim().slice(0, 80); if (!name) return 'Naam daalo.';
      if (st.items.some(x => x.id !== it?.id && x.name.toLowerCase() === name.toLowerCase())) return 'Ye material pehle se hai.';
      const code = val(f, 'code').trim().toUpperCase().replace(/\s+/g, '-').slice(0, 20), rack = val(f, 'rack').trim().slice(0, 30);
      if (code) { const dup = st.items.find(x => x.id !== it?.id && (x.code || '').toUpperCase() === code); if (dup) return 'Code ' + code + ' pehle se "' + dup.name + '" ka hai.'; }
      const d = {code, rack, name, unit: val(f, 'unit').trim().slice(0, 12) || 'pcs', cat: val(f, 'cat').trim().slice(0, 40), min: Math.max(0, num(val(f, 'min'))), reorderQty: Math.max(0, num(val(f, 'rq'))), rate: r2(Math.max(0, num(val(f, 'rate'))))};
      const per = num(val(f, 'sper')), su = val(f, 'sunit').trim().slice(0, 12) || 'pcs';
      if (per && per <= 1) return '1 bundle mein kitne: 1 se zyada hona chahiye.';
      if (per && su.toLowerCase() === d.unit.toLowerCase()) return 'Unit aur andar ki unit alag honi chahiye. Jaise Unit: bundle, andar: pcs.';
      d.sub = per ? {unit: su, per} : null;
      if (it) {
        const was = subOf(it), b = F.writeBatch(db); b.update(F.doc(db, 'inv_items', it.id), d);
        const used = (was?.per || 0) !== per ? st.models.filter(m => m.bom.some(x => x.itemId === it.id)) : [], fix = used.filter(m => m.bom.some(x => x.itemId === it.id && x.sq));
        if (fix.length && !isOwner()) return 'Ye material BOM mein laga hai, isliye "1 bundle mein kitne" sirf owner badal sakta hai.';
        fix.forEach(m => b.update(F.doc(db, 'models', m.id), {bom: m.bom.map(x => { if (x.itemId !== it.id || !x.sq) return x; return per ? {...x, qty: x.sq / per} : {itemId: x.itemId, qty: r6(x.qty)}; })}));   // 10 bolt 10 hi rahe
        await b.commit();
        const chk = per && !was ? used : [];
        toast(chk.length ? 'Saved. Ab in models ke BOM mein pieces sahi karo: ' + chk.map(m => m.name).slice(0, 4).join(', ') + (chk.length > 4 ? '…' : '') : '✓ Saved', !!chk.length); return;
      }
      const stock = r3(Math.max(0, num(val(f, 'stock')))), ref = F.doc(F.collection(db, 'inv_items')), b = F.writeBatch(db);
      b.set(ref, {...d, stock, deleted: false});
      if (stock) addTxn(b, {itemId: ref.id, name, unit: d.unit, qty: stock, type: 'OPENING', date: today(), note: 'Starting stock'});
      await b.commit(); toast('✓ Saved');
    }});
};

/* ================= REORDER: kya kharidna hai (owner) ================= */
const suggest = i => r3(num(i.reorderQty) > 0 ? num(i.reorderQty) : Math.max(num(i.min) * 2 - i.stock, num(i.min), 1));
function renderReorder(){
  if (S.tab !== 'inv:reorder') return;
  const low = st.items.filter(isLow).sort((a, b) => (a.stock / (num(a.min) || 1)) - (b.stock / (num(b.min) || 1)));
  const est = low.reduce((s, i) => s + suggest(i) * num(i.rate), 0);
  $('#view').innerHTML = `
  <div class="bar"><h2>🛒 Kharidna hai</h2>${low.length ? '<button class="primary" onclick="I.makePO()">PO banao (chune hue)</button>' : ''}</div>
  <p class="small muted">Jo material apne reorder level pe ya usse neeche hai. Suggested qty = item ki "reorder qty", warna reorder level ka dugna. Tick karke supplier ko Purchase Order bhejo.</p>
  <div class="box">${low.length ? `<div class="elist">${low.map(i => `<div class="ei lowi"><div class="l1"><label style="margin:0;display:flex;gap:8px;align-items:center;font-weight:700"><input type="checkbox" class="ro" value="${i.id}" checked style="width:auto"> ${esc(i.name)}</label><b>${fmt(i.stock)} ${esc(i.unit)}${subTxt(i)}</b></div>
    <div class="l2"><span>Reorder level ${fmt(i.min)} · Mangwao <b>${fmt(suggest(i))} ${esc(i.unit)}</b></span><span>${num(i.rate) ? '≈ ' + rs(suggest(i) * num(i.rate)) : ''}</span></div></div>`).join('')}</div>
    <p class="small muted" style="margin-bottom:0">Andaazan kharcha: <b>${rs(est)}</b> (last rate se)</p>` : '<div class="empty">Sab material theek hai 👍 Kuch kharidna nahi.</div>'}</div>`;
}
I.makePO = () => {
  const ids = [...document.querySelectorAll('.ro:checked')].map(x => x.value);
  if (!ids.length) { toast('Kam se kam ek material chuno', true); return; }
  window.SP.poModal(null, ids.map(id => { const i = item(id); return {itemId: id, name: i.name, unit: i.unit, qty: suggest(i), rate: num(i.rate)}; }));
};
I.move = (id, type) => {
  const it = item(id);
  openModal({title: (type === 'IN' ? '+ Stock IN (aaya) — ' : '− Stock OUT (gaya) — ') + it.name,
    body: `<p class="muted" style="margin-top:0">Abhi stock: <b>${fmt(it.stock)} ${esc(it.unit)}</b>${subTxt(it)}</p>
      ${subOf(it) ? `<label>Kis mein likhoge<select name="u"><option value="">${esc(it.unit)} (1 = ${fmt(subOf(it).per)} ${esc(subOf(it).unit)})</option><option value="s" ${type === 'OUT' ? 'selected' : ''}>${esc(subOf(it).unit)}</option></select></label>` : ''}
      <div class="two"><label>Quantity${subOf(it) ? '' : ` (${esc(it.unit)})`}<input name="qty" type="number" inputmode="decimal" step="any" min="0" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}" required></label></div>
      <label>Note (party / reason)<input name="note"></label>`,
    onSubmit: async f => {
      const u = f.elements.u?.value ? subOf(it) : null, typed = r3(num(val(f, 'qty'))), q = u ? r6(typed / u.per) : typed; if (q <= 0) return 'Quantity daalo.';
      if (type === 'OUT' && q > it.stock + 1e-5) return `Stock sirf ${fmt(it.stock)} ${it.unit}${subOf(it) ? ' (' + fmt(r2(it.stock * subOf(it).per)) + ' ' + subOf(it).unit + ')' : ''} hai.`;
      const sign = type === 'IN' ? 1 : -1, b = F.writeBatch(db);
      b.update(F.doc(db, 'inv_items', id), {stock: F.increment(sign * q)});
      addTxn(b, {itemId: id, name: it.name, unit: u ? u.unit : it.unit, qty: sign * typed, type, date: val(f, 'date'), note: val(f, 'note').trim().slice(0, 120)});
      await b.commit(); toast('✓ ' + (type === 'IN' ? 'IN' : 'OUT') + ' ho gaya');
    }});
};
I.adjust = id => {
  const it = item(id);
  openModal({title: 'Physical count — ' + it.name,
    body: `<p class="muted" style="margin-top:0">App mein: <b>${fmt(it.stock)} ${esc(it.unit)}</b>${subTxt(it)}. Godown mein gin ke asli number daalo.</p>${subOf(it) ? `<div class="two"><label>Poore ${esc(it.unit)}<input name="qty" type="number" step="any" min="0" required></label><label>+ Khule ${esc(subOf(it).unit)}<input name="loose" type="number" step="any" min="0" placeholder="0"></label></div>` : '<label>Asli stock<input name="qty" type="number" step="any" min="0" required></label>'}`,
    onSubmit: async f => {
      const real = r6(num(val(f, 'qty')) + (subOf(it) ? num(val(f, 'loose')) / subOf(it).per : 0)), diff = r6(real - it.stock); if (!diff) return;
      const b = F.writeBatch(db);
      b.update(F.doc(db, 'inv_items', id), {stock: F.increment(diff)});
      addTxn(b, {itemId: id, name: it.name, unit: it.unit, qty: diff, type: 'ADJUST', date: today(), note: 'Physical count'});
      await b.commit(); toast('✓ Stock theek kiya');
    }});
};
export async function liveItems(){ return docs(await F.getDocs(F.collection(db, 'inv_items'))).filter(alive).sort(byName); }
I.delItem = async id => {
  const used = st.models.filter(m => m.bom.some(b => b.itemId === id));
  if (used.length) { toast('Ye material in models ke BOM mein hai: ' + used.map(m => m.name).join(', ') + '. Pehle BOM se hatao.', true); return; }
  try { await trash('inv_items', id, item(id).name); } catch (e) { toast(e.message, true); }
};

/* ================= MODELS: BOM + ready stock (owner) ================= */
const costOf = m => { let c = 0; for (const b of m.bom || []) { const it = item(b.itemId); if (!it || !num(it.rate)) return null; c += num(b.qty) * num(it.rate); } return m.bom?.length ? r2(c) : null; };
/* ================= KHARAB: raw material ya bana hua piece ================= */
const WHY = ['Toota', 'Jal gaya', 'Galat bana', 'Quality kharab', 'Zang / geela', 'Aur'];
I.damage = (id, kind = 'i') => {
  const isM = kind === 'm', x = isM ? model(id) : item(id), u0 = isM ? null : subOf(x), unit = isM ? 'pcs' : x.unit;
  openModal({title: '🗑 Kharab — ' + x.name, ok: 'Kharab mein daalo', danger: true,
    body: `<p class="muted" style="margin-top:0">Abhi: <b>${fmt(x.stock)} ${esc(unit)}</b>${isM ? '' : subTxt(x)}</p>
      ${u0 ? `<label>Kis mein likhoge<select name="u"><option value="s">${esc(u0.unit)}</option><option value="">${esc(unit)} (1 = ${fmt(u0.per)} ${esc(u0.unit)})</option></select></label>` : ''}
      <div class="two"><label>Kitna kharab${u0 ? '' : ` (${esc(unit)})`}<input name="qty" type="number" inputmode="decimal" step="${isM ? 1 : 'any'}" min="0" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}" required></label></div>
      <label>Wajah<select name="why">${WHY.map(w => `<option value="${w}">${w}</option>`).join('')}</select></label><label>Note<input name="note" maxlength="100" placeholder="optional"></label>`,
    onSubmit: async f => {
      const u = f.elements.u?.value ? u0 : null, typed = r3(num(val(f, 'qty'))), q = u ? r6(typed / u.per) : typed;
      if (q <= 0) return 'Kitna kharab hua, likho.'; if (isM && !Number.isInteger(typed)) return 'Poore pieces likho.'; if (q > x.stock + 1e-5) return `Sirf ${fmt(x.stock)} ${unit} hai.`;
      const b = F.writeBatch(db); b.update(F.doc(db, isM ? 'models' : 'inv_items', id), {stock: F.increment(-q)});
      addTxn(b, {...(isM ? {modelId: id} : {itemId: id}), name: x.name, unit: u ? u.unit : unit, qty: -typed, base: q, type: 'DAMAGE', date: val(f, 'date'), note: val(f, 'why') + (val(f, 'note').trim() ? ' — ' + val(f, 'note').trim() : '')});
      await b.commit(); toast('✓ Kharab mein likh diya, ' + (isM ? 'Final Goods' : 'stock') + ' se kam ho gaya');
    }});
};
let dmgYm = today().slice(0, 7);
I.dmgMonth = v => { if (v) { dmgYm = v; renderDamage(); } };
function watchDamage(){ st.dmg = null; watch(renderDamage); S.unsubs.push(F.onSnapshot(F.query(F.collection(db, 'inv_txns'), F.where('type', '==', 'DAMAGE')), s => { st.dmg = docs(s).filter(alive).sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.at?.seconds || 9e9) - (a.at?.seconds || 9e9)); renderDamage(); }, fail)); }
const dmgCost = t => { if (t.modelId) { const m = model(t.modelId), c = m && costOf(m); return c === null || c === undefined ? null : r2(c * num(t.base)); } const i = item(t.itemId); return i && num(i.rate) ? r2(num(i.rate) * num(t.base)) : null; };
function renderDamage(){
  if (S.tab !== 'inv:kharab' || !st.dmg) return;
  const boss = isOwner(), L = st.dmg.filter(t => String(t.date).startsWith(dmgYm)), loss = r2(L.reduce((a, t) => a + (dmgCost(t) || 0), 0)), no = L.filter(t => dmgCost(t) === null).length, W = {};
  L.forEach(t => { const w = String(t.note).split(' — ')[0]; W[w] = (W[w] || 0) + 1; });
  $('#view').innerHTML = `
  <div class="bar"><h2>🗑 Kharab maal</h2><input type="month" value="${dmgYm}" max="${today().slice(0, 7)}" onchange="I.dmgMonth(this.value)" style="width:auto"></div>
  <div class="kpis"><div><b>${L.length}</b><span>Baar kharab hua</span></div>${boss ? `<div><b class="${loss ? 'bad' : ''}">${rs(loss)}</b><span>Is mahine ka nuksaan</span></div>` : ''}</div>
  ${Object.keys(W).length ? `<p class="small">${Object.entries(W).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span class="pill p-grey">${esc(k)}: ${n}</span>`).join(' ')}</p>` : ''}
  <div class="box">${L.length ? `<div class="elist">${L.map(t => { const c = dmgCost(t); return `<div class="ei"><div class="l1"><b>${esc(t.name)}</b><b class="bad">${fmt(Math.abs(num(t.qty)))} ${esc(t.unit)}</b></div>
    <div class="l2"><span>${t.modelId ? '<span class="pill p-info">Final goods</span>' : '<span class="pill p-grey">Raw material</span>'} ${esc(t.note)}</span><span>${boss && c !== null ? rs(c) : ''}</span></div>
    <div class="l2"><span class="small muted">${esc(t.date)} · ${esc(t.by)}</span></div>${boss ? `<div class="acts"><button class="sm" onclick="I.undoDamage('${t.id}')">↩ Galti thi, wapas jodo</button></div>` : ''}</div>`; }).join('')}</div>` : '<div class="empty">Is mahine kuch kharab nahi likha.</div>'}</div>
  <p class="small muted">Naya likhne ke liye Stock ya Models mein us cheez pe <b>🗑 Kharab</b> dabao.${boss ? ` Nuksaan aaj ke material rate se nikala hai.${no ? ` ${no} entry ka rate ya BOM nahi, wo isme nahi judi.` : ''}` : ''}</p>`;
}
I.undoDamage = id => { const t = st.dmg.find(x => x.id === id), gone = !(t.modelId ? model(t.modelId) : item(t.itemId));
  openModal({title: 'Wapas jodo?', ok: 'Wapas jodo', body: `<p>${esc(t.name)}: <b>${fmt(Math.abs(num(t.qty)))} ${esc(t.unit)}</b> wapas ${t.modelId ? 'Final Goods' : 'stock'} mein jud jayega aur ye Kharab entry hat jayegi.</p>`,
    onSubmit: async () => { if (gone) return 'Ye cheez ab list mein nahi hai.'; const ref = F.doc(db, 'inv_txns', id), d = await F.getDoc(ref); if (!d.exists() || d.data().deleted) return 'Ye pehle hi wapas ho chuki hai.';
      const b = F.writeBatch(db); b.update(F.doc(db, t.modelId ? 'models' : 'inv_items', t.modelId || t.itemId), {stock: F.increment(num(t.base))}); b.delete(ref); await b.commit(); toast('✓ Wapas jud gaya'); }}); };
function renderModels(){
  if (S.tab !== 'inv:models') return;
  const tot = st.models.reduce((a, m) => a + m.stock, 0), val$ = st.models.reduce((a, m) => a + Math.max(0, m.stock) * (costOf(m) || 0), 0);
  $('#view').innerHTML = `
  <div class="bar"><h2>Models aur Final Goods</h2><span>${st.models.length ? '<button onclick="I.readyModal()">📦 Ready pieces bharo</button> ' : ''}${isOwner() ? '<button class="primary" onclick="I.modelModal()">+ Naya model</button>' : ''}</span></div>
  <div class="kpis"><div><b>${fmt(tot)}</b><span>Final goods (ready pieces)</span></div>${isOwner() ? `<div><b>${rs(val$)}</b><span>Lage material ki value (BOM se)</span></div>` : ''}</div>
  <p class="small muted">${isOwner() ? '↑ ↓ se order badlo — thekedar ki list mein bhi isi order mein dikhega. ' : ''}BOM = 1 stabilizer mein kitna material. <b>Produce</b> dabane pe material minus aur Final Goods plus. Yahi models thekedar ke kaam (job card) mein bhi aate hain.</p>
  <div class="box">${st.models.length ? `<div class="elist">${st.models.map(m => { const c = canMake(m); return `<div class="ei"><div class="l1"><b>${esc(m.name)}</b><span class="small muted">${m.active === false ? 'Inactive' : ''}</span></div>
    <div class="mnum"><div><b class="${m.stock > 0 ? 'ok' : 'bad'}">${fmt(m.stock)}</b><span>Ready hain</span></div><div>${c.n === null ? '<b class="muted">—</b><span>BOM daalo, tab pata chalega</span>' : `<b class="${c.n > 0 ? 'mk' : 'bad'}">${fmt(c.n)}</b><span>Aur bana sakte hain</span>`}</div></div>
    ${c.n !== null && c.bottleneck ? `<div class="small">${c.n > 0 ? 'Iske baad rukega' : 'Ruka hai'}: <b>${esc(c.bottleneck.name)}</b> kam hai</div>` : ''}
    ${m.bom.length ? `<div class="small muted">${m.bom.map(b => { const it = item(b.itemId); return `${esc(it?.name || '(hata diya)')} ${qtyU(it, b.qty)}`; }).join(' · ')}</div>` : ''}
    <div class="acts"><button class="sm okb" onclick="I.produce('${m.id}')">🛠 Produce</button><button class="sm warnb" onclick="I.sell('${m.id}')">− OUT</button><button class="sm del" onclick="I.damage('${m.id}','m')">🗑 Kharab</button><button class="sm" onclick="I.readyModal('${m.id}')">Ginti</button>
      ${isOwner() ? `</div><div class="acts"><button class="sm" title="Upar" onclick="I.moveModel('${m.id}',-1)">↑</button><button class="sm" title="Neeche" onclick="I.moveModel('${m.id}',1)">↓</button><button class="sm" onclick="I.modelModal('${m.id}')">Edit / BOM</button><button class="sm" onclick="I.toggleModel('${m.id}')">${m.active === false ? 'Activate' : 'Inactive'}</button><button class="sm del" onclick="I.delModel('${m.id}')">Delete</button>` : ''}</div></div>`; }).join('')}</div>`
    : '<div class="empty">Abhi koi model nahi. Jaise "5 kVA Mainline".</div>'}</div>`;
}
function bomRow(itemId, qty = ''){
  const it = item(itemId), u = subOf(it); if (u && qty !== '') qty = r3(qty * u.per);
  return `<div class="bomrow"><input type="hidden" class="bi" value="${esc(itemId)}"><div class="bn"><b>${esc(it?.name || '(hata diya)')}</b>${it?.code ? ` <span class="icode">${esc(it.code)}</span>` : ''}<div class="small muted">Stock: ${fmt(it?.stock || 0)} ${esc(it?.unit || '')}${u ? ` · 1 ${esc(it.unit)} = ${fmt(u.per)} ${esc(u.unit)}` : ''}</div></div>
    <input class="bq" type="number" inputmode="decimal" step="any" min="0" placeholder="kitna" value="${qty}"><span class="small muted bu">${esc(u ? u.unit : it?.unit || '')}</span><button type="button" class="x" title="Hatao" onclick="this.parentElement.remove();I.bpDraw()">✕</button></div>`;
}
/* BOM ka material chunna: category chips + search, tap karte hi jud jata hai */
const BP = {q: '', cat: ''};
const bomIds = () => [...document.querySelectorAll('#bomRows .bi')].map(x => x.value);
I.bpCat = k => { BP.cat = BP.cat === k ? '' : k; I.bpDraw(); };
I.bpQ = v => { BP.q = v; I.bpDraw(); };
const bpList = () => { const w = BP.q.toLowerCase().split(/\s+/).filter(Boolean);
  return st.items.filter(i => (!BP.cat || (i.cat || 'Baaki') === BP.cat) && w.every(x => `${i.name} ${i.code || ''} ${i.cat || ''} ${i.rack || ''}`.toLowerCase().includes(x))).sort((a, b) => cmpNat(a.name, b.name)); };
I.bpDraw = () => {
  const box = $('#bpBox'); if (!box) return;
  const used = new Set(bomIds()), n = {}; st.items.forEach(i => { const c = i.cat || 'Baaki'; n[c] = (n[c] || 0) + 1; });
  const list = bpList(), show = list.slice(0, 60), cats = Object.keys(n).sort(cmpNat), sc = $('#bpBox .fchips')?.scrollLeft || 0;
  if (!used.size) $('#bomEmpty').hidden = false; else $('#bomEmpty').hidden = true;
  box.innerHTML = `<div class="fchips"><button type="button" class="fchip ${BP.cat ? '' : 'on'}" data-c="">Sab <span>${st.items.length}</span></button>${cats.map(c => `<button type="button" class="fchip ${BP.cat === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)} <span>${n[c]}</span></button>`).join('')}</div>
    <div class="bplist">${show.map(i => `<button type="button" class="bpi ${used.has(i.id) ? 'on' : ''}" data-i="${i.id}"><span>${i.code ? `<span class="icode">${esc(i.code)}</span> ` : ''}${esc(i.name)}</span><span class="small muted">${used.has(i.id) ? '✓ juda hai' : fmt(i.stock) + ' ' + esc(i.unit)}</span></button>`).join('') || '<div class="empty small">Kuch nahi mila. Search ya category badlo.</div>'}
    ${list.length > show.length ? `<div class="small muted" style="padding:8px">Aur ${list.length - show.length} hain. Search karke chhota karo.</div>` : ''}</div>`;
  const ch = box.querySelector('.fchips'); ch.scrollLeft = sc;
  box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => b.dataset.c ? I.bpCat(b.dataset.c) : (BP.cat = '', I.bpDraw()));
  box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const top = box.querySelector('.bplist').scrollTop; I.addBom(b.dataset.i); box.querySelector('.bplist').scrollTop = top; });
};
I.addBom = id => {
  if (!bomIds().includes(id)) { $('#bomRows').insertAdjacentHTML('beforeend', bomRow(id)); I.bpDraw(); }
  const r = [...document.querySelectorAll('#bomRows .bomrow')].find(x => x.querySelector('.bi').value === id); r.querySelector('.bq').focus();
};
I.modelModal = id => {
  const m = id ? model(id) : null;
  openModal({title: m ? 'Edit — ' + m.name : 'Naya stabilizer model',
    body: `<label>Model ka naam<input name="nm" required value="${esc(m?.name)}" placeholder="e.g. 5 kVA Mainline / 1-300 Amp Dimmer"></label>
      ${m ? '' : '<label>Abhi kitne ready pieces hain<input name="stock" type="number" step="1" min="0" value="0"></label>'}
      <b>BOM — 1 piece mein kitna material</b>
      ${st.items.length ? `<div id="bomRows" style="margin-top:6px">${m ? m.bom.map(b => bomRow(b.itemId, b.qty)).join('') : ''}</div><div id="bomEmpty" class="small muted" style="padding:6px 0">Abhi koi material nahi. Neeche se chuno.</div>
        <div class="bp"><input id="bpQ" placeholder="🔍 Material dhoondo: naam ya code" autocomplete="off" oninput="I.bpQ(this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();const b=document.querySelector('#bpBox .bpi:not(.on)');if(b&&this.value)b.click()}"><div id="bpBox"></div></div>`
        : '<p class="small muted">Pehle Stock tab mein raw material daalo, phir BOM ban payega. Model abhi bhi save ho jayega.</p>'}`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim().slice(0, 60); if (!name) return 'Naam daalo.';
      if (st.models.some(x => x.id !== m?.id && x.name.toLowerCase() === name.toLowerCase())) return 'Ye model pehle se hai.';
      const noQ = [...f.querySelectorAll('.bomrow')].find(r => !(num(r.querySelector('.bq').value) > 0)); if (noQ) { noQ.querySelector('.bq').focus(); return noQ.querySelector('.bn b').textContent + ': 1 piece mein kitna lagta hai, likho. Nahi lagta toh ✕ dabao.'; }
      const merged = {};
      f.querySelectorAll('.bomrow').forEach(r => { const q = num(r.querySelector('.bq').value), iid = r.querySelector('.bi').value; if (q > 0 && iid) merged[iid] = r3((merged[iid] || 0) + q); });
      const bom = Object.keys(merged).map(k => { const u = subOf(item(k)); return u ? {itemId: k, qty: merged[k] / u.per, sq: merged[k]} : {itemId: k, qty: merged[k]}; });
      if (m) { await F.updateDoc(F.doc(db, 'models', m.id), {name, bom}); toast('✓ Saved'); return; }
      const stock = Math.max(0, Math.round(num(val(f, 'stock')))), ref = F.doc(F.collection(db, 'models')), b = F.writeBatch(db);
      b.set(ref, {name, bom, stock, active: true, deleted: false});
      if (stock) addTxn(b, {modelId: ref.id, name, unit: 'pcs', qty: stock, type: 'OPENING', date: today(), note: 'Starting ready stock'});
      await b.commit(); toast('✓ Saved');
    }});
  BP.q = ''; BP.cat = ''; I.bpDraw();
};
/* bana hua maal stock mein: raw material (BOM) kato, ready badhao */
const shortOf = (m, q) => m.bom.map(b => { const it = item(b.itemId), need = r6(b.qty * q); return (!it || it.stock + 1e-5 < need) ? `${it?.name || '?'}: chahiye ${qtyU(it, need)}, hai ${qtyU(it, it?.stock || 0)}` : null; }).filter(Boolean);
function addMade(b, m, q, date, note, cut = true){
  if (cut) m.bom.forEach(x => { const it = item(x.itemId), need = r6(x.qty * q), u = subOf(it);
    b.update(F.doc(db, 'inv_items', it.id), {stock: F.increment(-need)});
    addTxn(b, {itemId: it.id, name: it.name, unit: u ? u.unit : it.unit, qty: -(u ? r2(need * u.per) : need), type: 'USED', date, note: `${q} × ${m.name}` + (note ? ' — ' + note : '')}); });
  b.update(F.doc(db, 'models', m.id), {stock: F.increment(q)});
  addTxn(b, {modelId: m.id, name: m.name, unit: 'pcs', qty: q, type: 'PRODUCED', date, note});
}
export const invWatch = after => watch(after);
export function joinProd(l){   // head ki likhi production → stock
  const same = !l.modelId && st.models.find(x => x.name.trim().toLowerCase() === l.name.trim().toLowerCase()), fresh = !l.modelId && !same;
  if (fresh && !isOwner()) { toast('Naya model sirf owner bana sakta hai.', true); return; }
  const m = fresh ? {id: F.doc(F.collection(db, 'models')).id, name: l.name.trim(), stock: 0, bom: []} : same || model(l.modelId); if (!m) { toast('Ye model ab list mein nahi hai.', true); return; }
  const q = num(l.qty), has = m.bom.length > 0, sh = has ? shortOf(m, q) : [];
  openModal({title: '✅ Final Goods mein daalo — ' + m.name, ok: 'Daalo',
    body: `<p style="margin-top:0">Final Goods: ${fmt(m.stock)} → <b>${fmt(m.stock + q)}</b> pcs</p>${fresh ? '<p class="small">Ye naam Models list mein nahi hai. <b>Naya model ban jayega.</b> BOM baad mein Edit / BOM se bhar dena.</p>' : ''}
      ${has ? `<label class="tick"><input type="checkbox" name="cut" checked> Raw material bhi kato</label><div class="small muted">${m.bom.map(b => `${esc(item(b.itemId)?.name || '?')}: −${qtyU(item(b.itemId), r6(b.qty * q))}`).join('<br>')}</div>${sh.length ? `<p class="small bad" style="white-space:pre-line">⚠ App ke hisaab se material kam hai:\n${sh.map(esc).join('\n')}\nMaal toh ban chuka hai, isliye pehle stock ki ginti theek karo. Ya tick hata ke sirf Final Goods mein daalo.</p>` : ''}` : '<p class="small muted">Is model ka BOM nahi hai, isliye raw material nahi katega. Sirf Final Goods badhega.</p>'}`,
    onSubmit: async f => {
      const cut = has && f.elements.cut.checked; if (cut && shortOf(m, q).length) return 'Material kam hai. Stock theek karo, ya "Raw material bhi kato" ka tick hatao.';
      const ref = F.doc(db, 'prod_log', l.id), d = await F.getDoc(ref); if (!d.exists() || d.data().stocked || d.data().deleted) return 'Ye entry pehle hi jud chuki ya hat chuki hai.'; if (num(d.data().qty) !== q) return 'Head ne abhi number badla hai. Band karke dobara kholo.';
      const b = F.writeBatch(db); if (fresh) b.set(F.doc(db, 'models', m.id), {name: m.name, active: true, bom: [], stock: 0, deleted: false}); b.update(ref, {stocked: true, stockedAt: F.serverTimestamp(), ...(l.modelId ? {} : {modelId: m.id})}); addMade(b, m, q, l.date, 'Production', cut); await b.commit(); toast(`✓ ${fmt(q)} × ${m.name} Final Goods mein gaya`);
    }});
}
I.produce = id => {
  const m = model(id); if (!m.bom.length) { toast('Pehle is model ka BOM daalo (Edit / BOM).', true); return; }
  const c = canMake(m);
  openModal({title: '🛠 Produce — ' + m.name, ok: 'Produce',
    body: `<p class="muted" style="margin-top:0">Abhi ke material se max <b>${fmt(c.n)}</b> bana sakte ho.</p>
      <div class="two"><label>Kitne bane<input name="qty" type="number" step="1" min="1" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}" required></label></div><label>Note<input name="note"></label>`,
    onSubmit: async f => {
      const q = Math.floor(num(val(f, 'qty'))); if (q <= 0) return 'Quantity daalo.';
      const short = shortOf(m, q);
      if (short.length) return 'Material kam hai:\n' + short.join('\n');
      const date = val(f, 'date'), note = val(f, 'note').trim().slice(0, 120), b = F.writeBatch(db);
      addMade(b, m, q, date, note);
      await b.commit(); toast(`✓ ${q} × ${m.name} ban gaye`);
    }});
};
I.sell = id => {
  const m = model(id);
  openModal({title: '− Ready stock OUT — ' + m.name,
    body: `<p class="muted" style="margin-top:0">Ready: <b>${fmt(m.stock)}</b> pcs. (Order dispatch ke liye Orders tab use karo.)</p>
      <label>Kahan gaya<select name="why" onchange="const s=this.value==='sale';document.querySelector('#sellPk').hidden=!s;document.querySelector('#pkIn').required=s"><option value="sale">Party / dealer ko becha</option><option value="aur">Sample / replacement / aur kuch</option></select></label><div id="sellPk">${partyField('party')}</div>
      <div class="two"><label>Pieces<input name="qty" type="number" step="1" min="1" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}"></label></div><label>Note<input name="note" placeholder="Gaadi no., kuch bhi"></label>`,
    onSubmit: async f => {
      const q = Math.floor(num(val(f, 'qty'))); if (q <= 0) return 'Quantity daalo.'; if (q > m.stock) return `Ready sirf ${fmt(m.stock)} hain.`;
      const sale = val(f, 'why') === 'sale', party = val(f, 'party').trim().slice(0, 80), note = val(f, 'note').trim().slice(0, 120); if (sale && !party) return 'Party ka naam chuno ya likho.';
      const b = F.writeBatch(db), ref = F.doc(F.collection(db, 'inv_txns'));
      b.update(F.doc(db, 'models', id), {stock: F.increment(-q)});
      b.set(ref, {modelId: id, name: m.name, unit: 'pcs', qty: -q, type: 'SOLD', date: val(f, 'date'), note: sale ? party + (note ? ' — ' + note : '') : note, ...(sale ? {party, needBill: true} : {}), by: S.role, at: F.serverTimestamp(), deleted: false});
      await b.commit(); toast(sale ? '✓ OUT ho gaya · Sales mein aa gaya' : '✓ OUT ho gaya'); if (sale && isOwner()) setTimeout(() => SL.billFor('t', ref.id), 60);
    }});
  partyNames([]); loadParties();
};
/* Ready pieces ki ginti: pehle se bana hua maal daalo ya galat number theek karo. Raw material nahi katta. */
I.readyModal = id => {
  const list = (id ? [model(id)] : st.models.filter(m => m.active !== false)), was = Object.fromEntries(list.map(m => [m.id, m.stock]));
  openModal({title: '📦 Ready pieces ki ginti',
    body: `<p class="small muted" style="margin-top:0">Godown mein gin ke <b>asli kul number</b> likho. Isse raw material nahi katega. Khaali chhodoge toh wo model nahi badlega.</p>
      ${list.map(m => `<div class="rdy"><div><b>${esc(m.name)}</b><div class="small muted">Abhi app mein: ${fmt(m.stock)}</div></div><input data-mid="${m.id}" type="number" step="1" min="0" inputmode="numeric" placeholder="Kitne hain"></div>`).join('')}`,
    onSubmit: async f => {
      const ch = [];
      for (const i of f.querySelectorAll('input[data-mid]')) { if (i.value.trim() === '') continue; const v = Number(i.value), m = model(i.dataset.mid); if (!Number.isInteger(v) || v < 0) return m.name + ': poora number likho.'; if (v !== m.stock) ch.push([m, v]); }
      if (!ch.length) return 'Koi number nahi badla.';
      if (ch.some(([m]) => m.stock !== was[m.id])) return 'Is beech stock badal gaya. Band karke dobara kholo.';
      for (let k = 0; k < ch.length; k += 200) {
        const b = F.writeBatch(db);
        ch.slice(k, k + 200).forEach(([m, v]) => { const diff = v - m.stock; b.update(F.doc(db, 'models', m.id), {stock: F.increment(diff)}); addTxn(b, {modelId: m.id, name: m.name, unit: 'pcs', qty: diff, type: 'ADJUST', date: today(), note: 'Ready pieces ki ginti'}); });
        await b.commit();
      }
      toast(`✓ ${ch.length} model ke ready pieces update hue`);
    }});
};
I.toggleModel = async id => { try { await F.updateDoc(F.doc(db, 'models', id), {active: model(id).active === false}); } catch (e) { toast(e.message, true); } };
I.delModel = async id => { try { await trash('models', id, model(id).name); } catch (e) { toast(e.message, true); } };

/* ================= ORDERS (owner) ================= */
function watchOrders(){
  watch(renderOrders);
  S.unsubs.push(F.onSnapshot(F.collection(db, 'inv_orders'), s => { st.orders = docs(s).filter(alive); renderOrders(); }, fail));
}
function analyze(){
  const pending = st.orders.filter(o => o.status === 'Pending').sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
  const fg = {}; st.models.forEach(m => fg[m.id] = m.stock);
  const raw = {}; st.items.forEach(i => raw[i.id] = i.stock);
  const result = {}, totalNeed = {};
  for (const o of pending) {
    let fromStock = true, makeable = true; const toMake = [], noBom = [];
    for (const l of o.lines) { const have = Math.max(0, fg[l.modelId] || 0), use = Math.min(have, l.qty); fg[l.modelId] = have - use; if (l.qty - use > 0) { fromStock = false; toMake.push({modelId: l.modelId, qty: l.qty - use}); } }
    const need = {};
    for (const t of toMake) { const m = model(t.modelId); if (!m || !m.bom.length) { makeable = false; noBom.push(m ? m.name : '?'); continue; } m.bom.forEach(b => need[b.itemId] = (need[b.itemId] || 0) + b.qty * t.qty); }
    const shortItems = [];
    for (const id in need) { totalNeed[id] = (totalNeed[id] || 0) + need[id]; const av = raw[id] || 0; if (av + 1e-5 < need[id]) { makeable = false; shortItems.push({id, short: r6(need[id] - Math.max(0, av))}); } }
    if (makeable) for (const id in need) raw[id] -= need[id];
    result[o.id] = {fromStock, makeable, toMake, shortItems, noBom};
  }
  return {pending, result, totalNeed};
}
const linesTxt = o => o.lines.map(l => `${fmt(l.qty)} × ${esc(model(l.modelId)?.name || '(model hata diya)')}`).join('<br>');
function statusHtml(o, a){
  if (o.status === 'Dispatched') return `<span class="pill p-grey">Dispatched ${esc(o.dispatchDate || '')}</span>`;
  const r = a.result[o.id]; if (!r) return '';
  if (r.fromStock) return '<span class="pill p-ok">✅ Ready — Final Goods mein hai</span>';
  const mk = r.toMake.map(t => `${fmt(t.qty)} × ${esc(model(t.modelId)?.name)}`).join(', ');
  if (r.makeable) return `<span class="pill p-info">🛠 Bana sakte ho</span><div class="small muted">Banana hai: ${mk}</div>`;
  return `<span class="pill p-bad">⚠ Material short</span><div class="small muted">Banana hai: ${mk}</div>` +
    (r.shortItems.length ? '<div class="small">' + r.shortItems.map(x => `${esc(item(x.id)?.name)}: <b>${qtyU(item(x.id), x.short)}</b> kam`).join('<br>') + '</div>' : '') +
    (r.noBom.length ? `<div class="small">BOM nahi: ${r.noBom.map(esc).join(', ')}</div>` : '');
}
function renderOrders(){
  if (S.tab !== 'inv:orders') return;
  const a = analyze(), done = st.orders.filter(o => o.status !== 'Pending').sort((x, y) => (y.dispatchDate || '').localeCompare(x.dispatchDate || '')).slice(0, 30);
  const need = Object.keys(a.totalNeed).map(id => { const it = item(id), n = r6(a.totalNeed[id]), h = it ? it.stock : 0; return {it, n, h, short: r6(n - h)}; }).sort((x, y) => y.short - x.short);
  const card = o => `<div class="ei"><div class="l1"><b>${esc(o.customer)}</b><span class="small muted">Due: ${esc(o.dueDate || '—')}</span></div>
    <div class="l2"><span>${linesTxt(o)}</span><span>${o.status !== 'Pending' && isOwner() ? (o.billed ? '<span class="pill p-ok">🧾 Bill ho gaya</span>' : `<button class="sm okb" onclick="SL.billFor('o','${o.id}')">🧾 Bill banao</button>`) : ''}</span></div>${o.note ? `<div class="small muted">${esc(o.note)}</div>` : ''}<div style="margin-top:4px">${statusHtml(o, a)}</div>
    <div class="acts">${o.status === 'Pending' ? `<button class="sm okb" onclick="I.dispatch('${o.id}')">🚚 Dispatch</button>${isOwner() ? `<button class="sm" onclick="I.orderModal('${o.id}')">Edit</button>${o.sentProd ? '<span class="pill p-info">🏭 Head ko bheja</span>' : `<button class="sm" onclick="I.sendProd('${o.id}')">🏭 Head ko bhejo</button>`}` : ''}` : ''}${isOwner() ? `<button class="sm del" onclick="I.delOrder('${o.id}')">Delete</button>` : ''}</div></div>`;
  $('#view').innerHTML = `
  <div class="bar"><h2>Orders</h2>${isOwner() ? '<button class="primary" onclick="I.orderModal()">+ Naya order</button>' : ''}</div>
  <div class="box"><h3>Pending (${a.pending.length}) — due date ke hisaab se</h3>${a.pending.length ? `<div class="elist">${a.pending.map(card).join('')}</div>` : '<div class="empty">Koi pending order nahi.</div>'}</div>
  <div class="box"><h3>🧮 Pending orders ke liye material</h3>${need.length ? `<table><tr><th>Material</th><th class="num">Chahiye</th><th class="num">Hai</th><th class="num">Kharidna</th></tr>
    ${need.map(r => `<tr><td>${esc(r.it?.name || '?')}</td><td class="num">${qtyU(r.it, r.n)}</td><td class="num">${subOf(r.it) ? qtyU(r.it, r.h) : fmt(r.h)}</td><td class="num">${r.short > 0 ? `<b class="bad">${subOf(r.it) ? fmt(Math.ceil(r.short - 1e-6)) + ' ' + esc(r.it.unit) : fmt(r.short)}</b>` : '<span class="pill p-ok">Enough</span>'}</td></tr>`).join('')}</table>`
    : '<div class="empty">Kuch banana nahi hai.</div>'}</div>
  <div class="box"><h3>Dispatched (latest)</h3>${done.length ? `<div class="elist">${done.map(card).join('')}</div>` : '<div class="empty">Abhi koi nahi.</div>'}</div>`;
}
function lineRow(mid = '', q = ''){
  return `<div class="row lnrow"><select class="lp">${st.models.filter(m => m.active !== false || m.id === mid).map(m => `<option value="${m.id}" ${m.id === mid ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
    <input class="lq" type="number" step="1" min="1" placeholder="qty" value="${q}"><button type="button" class="x" onclick="this.parentElement.remove()">✕</button></div>`;
}
I.addLine = () => $('#lnRows').insertAdjacentHTML('beforeend', lineRow());
/* purani parties ke naam list mein bharo (parties sirf owner padh sakta hai, store head ko orders wale naam) */
async function loadParties(){
  const get = c => F.getDocs(F.collection(db, c)).then(s => docs(s).filter(alive)).catch(() => []);
  const [ords, P] = await Promise.all([get('inv_orders'), isOwner() ? get('sale_parties') : []]);
  partyNames([...P.map(p => p.name), ...ords.map(o => o.customer)]); if ($('#pkList')?.hidden === false) PK.show($('#pkIn').value);
}
I.orderModal = id => {
  const o = id ? st.orders.find(x => x.id === id) : null;
  if (!st.models.length) { toast('Pehle Models tab mein stabilizer model add karo.', true); return; }
  const old = st.orders.map(x => x.customer); let parties = null; partyNames(old);
  if (isOwner()) F.getDocs(F.collection(db, 'sale_parties')).then(s => { parties = docs(s).filter(alive); partyNames([...parties.map(p => p.name), ...old]); if (!$('#pkList')?.hidden) PK.show(''); }).catch(() => {});   // parties sirf owner padh sakta hai
  openModal({title: o ? 'Edit order — ' + o.customer : 'Naya order',
    body: `${partyField('cust', o?.customer || '')}
      <div class="two"><label>Order date<input name="od" type="date" value="${esc(o?.orderDate || today())}"></label><label>Due date<input name="dd" type="date" value="${esc(o?.dueDate || '')}"></label></div>
      <b>Items</b><div id="lnRows" style="margin-top:6px">${o ? o.lines.map(l => lineRow(l.modelId, l.qty)).join('') : lineRow()}</div>
      <button type="button" class="sm" onclick="I.addLine()">+ Model</button><label style="margin-top:10px">Note<input name="note" value="${esc(o?.note)}"></label>`,
    onSubmit: async f => {
      let customer = val(f, 'cust').trim().slice(0, 80); if (!customer) return 'Party ka naam daalo.';
      const known = parties?.find(p => p.name.trim().toLowerCase() === customer.toLowerCase()); if (known) customer = known.name;
      const merged = {}; f.querySelectorAll('.lnrow').forEach(r => { const q = Math.floor(num(r.querySelector('.lq').value)), mid = r.querySelector('.lp').value; if (q > 0 && mid) merged[mid] = (merged[mid] || 0) + q; });
      const lines = Object.keys(merged).map(k => ({modelId: k, qty: merged[k]})); if (!lines.length) return 'Kam se kam ek model aur quantity daalo.';
      const data = {customer, orderDate: val(f, 'od'), dueDate: val(f, 'dd'), note: val(f, 'note').trim().slice(0, 200), lines};
      if (o) await F.updateDoc(F.doc(db, 'inv_orders', o.id), data);
      else await F.setDoc(F.doc(F.collection(db, 'inv_orders')), {...data, status: 'Pending', deleted: false});
      if (parties && !known) await F.setDoc(F.doc(F.collection(db, 'sale_parties')), {name: customer, phone: '', city: '', opening: 0, deleted: false, at: F.serverTimestamp()});   // naya naam Parties mein bhi
      toast('✓ Saved');
    }});
};
I.dispatch = id => {
  const o = st.orders.find(x => x.id === id);
  const short = o.lines.filter(l => (model(l.modelId)?.stock || 0) < l.qty);
  if (short.length) { toast('Ready stock kam hai: ' + short.map(l => `${model(l.modelId)?.name} (chahiye ${l.qty}, ready ${fmt(model(l.modelId)?.stock || 0)})`).join(', ') + '. Pehle Produce karo.', true); return; }
  openModal({title: '🚚 Dispatch — ' + o.customer, ok: 'Dispatch',
    body: `<p>${linesTxt(o)}</p><p class="small muted">Ye pieces Final Goods se minus honge aur Sales mein aa jayenge.</p><label>Dispatch date<input name="date" type="date" value="${today()}" required></label>`,
    onSubmit: async f => {
      const date = val(f, 'date'), b = F.writeBatch(db);
      o.lines.forEach(l => { const m = model(l.modelId); b.update(F.doc(db, 'models', m.id), {stock: F.increment(-l.qty)});
        addTxn(b, {modelId: m.id, name: m.name, unit: 'pcs', qty: -l.qty, type: 'DISPATCH', date, note: 'Order — ' + o.customer}); });
      b.update(F.doc(db, 'inv_orders', id), {status: 'Dispatched', dispatchDate: date, billed: false});
      await b.commit(); toast('✓ Dispatch ho gaya · Sales mein aa gaya'); if (isOwner()) setTimeout(() => SL.billFor('o', id), 60);
    }});
};
I.sendProd = id => {   // customer order → head ki Production screen
  const o = st.orders.find(x => x.id === id);
  openModal({title: '🏭 Head ko banane bhejo', ok: 'Bhejo',
    body: `<p class="small muted" style="margin-top:0">Kitne naye banane hain, dekh lo. Ready pieces ghata ke bhara hai. 0 likhoge toh wo model nahi jayega. Head ko party ka naam bhi dikhega.</p>${o.lines.map((l, i) => { const m = model(l.modelId); return `<div class="rdy"><div><b>${esc(m?.name || '?')}</b><div class="small muted">Order: ${fmt(l.qty)} · Ready: ${fmt(m?.stock || 0)}</div></div><input name="q${i}" type="number" min="0" step="1" inputmode="numeric" value="${Math.max(0, num(l.qty) - Math.max(0, m?.stock || 0))}"></div>`; }).join('')}
      <label style="margin-top:10px">Kab tak<input name="due" type="date" value="${esc(o.dueDate || '')}"></label>`,
    onSubmit: async f => {
      const L = o.lines.map((l, i) => ({m: model(l.modelId), q: Math.floor(num(val(f, 'q' + i)))})).filter(l => l.m && l.q > 0); if (!L.length) return 'Kam se kam ek model mein pieces likho.';
      let no = Math.max(0, ...docs(await F.getDocs(F.collection(db, 'prod_orders'))).map(x => num(x.no)));
      const b = F.writeBatch(db); L.forEach(l => b.set(F.doc(F.collection(db, 'prod_orders')), {modelId: l.m.id, name: l.m.name.slice(0, 80), party: o.customer, qty: l.q, dueDate: val(f, 'due'), note: '', no: ++no, done: 0, status: 'Open', date: today(), deleted: false, at: F.serverTimestamp()}));
      b.update(F.doc(db, 'inv_orders', id), {sentProd: true}); await b.commit(); toast('✓ Head ki screen pe aa gaya');
    }});
};
I.delOrder = async id => { try { await trash('inv_orders', id, 'Order'); } catch (e) { toast(e.message, true); } };

/* ================= HISTORY ================= */
const TYPE = {OPENING: ['Opening', 'p-info'], IN: ['IN', 'p-ok'], OUT: ['OUT', 'p-warn'], ADJUST: ['Count adjust', 'p-grey'], USED: ['Production mein laga', 'p-warn'],
  DAMAGE: ['Kharab', 'p-bad'], PRODUCED: ['Bana', 'p-ok'], DISPATCH: ['Dispatch', 'p-warn'], SOLD: ['Ready OUT', 'p-warn'], SUPPLIER: ['Supplier maal', 'p-info'],
  ISSUE: ['Thekedar ko diya', 'p-warn'], RETURN: ['Thekedar se wapas', 'p-ok'], JOBDONE: ['Thekedar se bana', 'p-ok']};
function watchHist(){
  loading();
  S.unsubs.push(F.onSnapshot(F.query(F.collection(db, 'inv_txns'), F.orderBy('at', 'desc'), F.limit(400)), s => { st.txns = docs(s).filter(alive).sort((a, b) => (b.at?.seconds || 9e9) - (a.at?.seconds || 9e9)); renderHist(); }, fail));
}
I.search = v => { st.q = v; renderHist(); };
function renderHist(){
  if (S.tab !== 'inv:hist') return;
  const q = st.q.toLowerCase(), list = st.txns.filter(t => !q || `${t.name} ${t.note} ${t.type} ${t.date} ${t.by}`.toLowerCase().includes(q)).slice(0, 300);
  const had = document.activeElement?.id === 'histQ';
  $('#view').innerHTML = `
  <div class="bar"><h2>Stock History</h2><input id="histQ" style="max-width:260px" placeholder="Search…" value="${esc(st.q)}" oninput="I.search(this.value)"></div>
  <div class="box">${list.length ? `<div class="elist">${list.map(t => { const L = TYPE[t.type] || [t.type, 'p-grey']; return `<div class="ei"><div class="l1"><b>${esc(t.name)}</b><b class="${t.qty >= 0 ? 'ok' : 'bad'}">${t.qty >= 0 ? '+' : ''}${fmt(t.qty)} ${esc(t.unit)}</b></div>
    <div class="l2"><span><span class="pill ${L[1]}">${L[0]}</span> ${esc(t.date)} · ${esc(t.by)}</span><span>${esc(t.note)}</span></div>
    ${isOwner() ? `<div class="acts"><button class="sm del" onclick="I.delTxn('${t.id}')">Delete</button></div>` : ''}</div>`; }).join('')}</div>` : '<div class="empty">Koi entry nahi.</div>'}</div>
  ${isOwner() ? '<p class="small muted">History entry delete karne se sirf record hatta hai, stock nahi badalta. Stock theek karna ho toh "Physical count" use karo.</p>' : ''}`;
  if (had) { const el = $('#histQ'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}
I.delTxn = async id => { try { await trash('inv_txns', id, 'History entry'); } catch (e) { toast(e.message, true); } };

export const SECTION = {key: 'inv', label: 'Inventory', icon: '📦', tabs: [
  {k: 'stock', label: 'Stock', roles: ['owner', 'head', 'store'], open: () => { loading(); watch(renderStock); }},
  {k: 'reorder', label: 'Kharidna hai', roles: ['owner', 'store'], open: () => { loading(); watch(renderReorder); }},
  {k: 'models', label: 'Models / Final Goods', roles: ['owner', 'store'], open: () => { loading(); watch(renderModels); }},
  {k: 'orders', label: 'Orders', roles: ['owner', 'store'], open: () => { loading(); watchOrders(); }},
  {k: 'kharab', label: '🗑 Kharab', roles: ['owner', 'store'], open: () => { loading(); watchDamage(); }},
  {k: 'hist', label: 'History', roles: ['owner', 'head', 'store'], open: watchHist}
]};
