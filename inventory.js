// BILGON — Inventory: raw material stock, models (BOM + ready stock + kitne bana sakte), orders estimate, history
import { F, db, $, esc, num, r2, r3, fmt, rs, today, byName, alive, docs, toast, loading, fail, S, isOwner, openModal, val, trash } from './core.js';

const I = {}; window.I = I;
const st = {items: [], models: [], orders: [], txns: [], q: '', iq: ''};
export const INV = st;
const item = id => st.items.find(x => x.id === id);
const model = id => st.models.find(x => x.id === id);
const isLow = i => i.stock <= 0 || (num(i.min) > 0 && i.stock <= num(i.min));

function watch(after){
  let a = false, b = false;
  S.unsubs.push(F.onSnapshot(F.collection(db, 'inv_items'), s => { st.items = docs(s).filter(alive).map(i => ({...i, stock: r3(num(i.stock))})).sort(byName); a = true; if (a && b) after(); }, fail));
  S.unsubs.push(F.onSnapshot(F.collection(db, 'models'), s => { st.models = docs(s).filter(alive).map(m => ({...m, stock: num(m.stock), bom: m.bom || []})).sort(byName); b = true; if (a && b) after(); }, fail));
}
function canMake(m){
  if (!m.bom || !m.bom.length) return {n: null, bottleneck: null};
  let n = Infinity, bottleneck = null;
  for (const b of m.bom) { const it = item(b.itemId); const s = it ? it.stock : 0; const k = b.qty > 0 ? Math.floor((s + 1e-9) / b.qty) : Infinity; if (k < n) { n = k; bottleneck = it; } }
  return {n: n === Infinity ? 0 : n, bottleneck};
}
const addTxn = (b, t) => b.set(F.doc(F.collection(db, 'inv_txns')), {...t, by: isOwner() ? 'owner' : 'head', at: F.serverTimestamp(), deleted: false});

/* ================= RAW MATERIAL STOCK (owner + head) ================= */
const value = i => r2(num(i.stock) * num(i.rate));
I.isearch = v => { st.iq = v; renderStock(); };
function renderStock(){
  if (S.tab !== 'inv:stock') return;
  const own = isOwner(), q = st.iq.toLowerCase();
  const list = st.items.filter(i => !q || `${i.name} ${i.cat || ''}`.toLowerCase().includes(q));
  const low = st.items.filter(isLow), total = st.items.reduce((s, i) => s + value(i), 0);
  const cats = {}; list.forEach(i => (cats[i.cat || 'Baaki'] = cats[i.cat || 'Baaki'] || []).push(i));
  const had = document.activeElement?.id === 'iq';
  $('#view').innerHTML = `
  <div class="bar"><h2>Raw Material Stock</h2>${own ? '<button class="primary" onclick="I.itemModal()">+ Naya material</button>' : ''}</div>
  <div class="kpis"><div><b>${st.items.length}</b><span>Materials</span></div><div><b class="${low.length ? 'bad' : ''}">${low.length}</b><span>Reorder level pe / khatam</span></div>
    ${own ? `<div><b>${rs(total)}</b><span>Stock ki value (last rate se)</span></div>` : ''}<div><b>${fmt(st.models.reduce((s, m) => s + m.stock, 0))}</b><span>Ready stabilizers</span></div></div>
  ${low.length && own ? `<div class="alert r" onclick="BILGON.open('inv:reorder')"><span class="ic">🛒</span><div><b>${low.length} material reorder level pe hain</b><span class="small muted">Kharidne ki list dekho →</span></div></div>` : ''}
  <input id="iq" placeholder="🔍 Material dhoondo…" value="${esc(st.iq)}" oninput="I.isearch(this.value)" style="margin-bottom:10px">
  ${Object.keys(cats).length ? Object.keys(cats).sort().map(c => `<div class="box"><h3>${esc(c)} <span class="chip">${cats[c].length}</span></h3><div class="elist">${cats[c].map(i => `<div class="ei ${isLow(i) ? 'lowi' : ''}"><div class="l1"><b>${esc(i.name)}</b><b>${fmt(i.stock)} ${esc(i.unit)}</b></div>
    <div class="l2"><span>${i.stock <= 0 ? '<span class="pill p-bad">Khatam</span>' : isLow(i) ? '<span class="pill p-warn">Reorder</span>' : '<span class="pill p-ok">OK</span>'}${num(i.min) ? ' Reorder at ' + fmt(i.min) : ''}</span><span>${own && num(i.rate) ? rs(i.rate) + '/' + esc(i.unit) + ' · ' + rs(value(i)) : ''}</span></div>
    <div class="acts"><button class="sm okb" onclick="I.move('${i.id}','IN')">+ IN</button><button class="sm warnb" onclick="I.move('${i.id}','OUT')">− OUT</button>
    ${own ? `<button class="sm" onclick="I.adjust('${i.id}')">Physical count</button><button class="sm" onclick="I.itemModal('${i.id}')">Edit</button><button class="sm del" onclick="I.delItem('${i.id}')">Delete</button>` : ''}</div></div>`).join('')}</div></div>`).join('')
    : `<div class="box"><div class="empty">${st.items.length ? 'Kuch nahi mila.' : 'Abhi koi material nahi.' + (own ? ' "+ Naya material" se current stock daalo.' : '')}</div></div>`}`;
  if (had) { const el = $('#iq'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}
I.itemModal = id => {
  const it = id ? item(id) : null, cats = [...new Set(st.items.map(i => i.cat).filter(Boolean))];
  openModal({title: it ? 'Edit — ' + it.name : 'Naya raw material',
    body: `<label>Material ka naam<input name="nm" required value="${esc(it?.name)}" placeholder="e.g. Copper wire 22 SWG"></label>
      <div class="two"><label>Unit<input name="unit" list="iunits" required value="${esc(it?.unit || 'pcs')}"></label><label>Category<input name="cat" list="icats" value="${esc(it?.cat || '')}" placeholder="Copper, Electronics…"></label></div>
      <div class="two"><label>Reorder level (itna bachne pe alert)<input name="min" type="number" step="any" min="0" value="${it ? num(it.min) : 0}"></label><label>Kitna mangwana (reorder qty)<input name="rq" type="number" step="any" min="0" value="${it ? num(it.reorderQty) : ''}"></label></div>
      <label>Rate ₹ per unit (supplier se maal aane pe apne aap update hota hai)<input name="rate" type="number" step="any" min="0" value="${it ? num(it.rate) : ''}"></label>
      ${it ? '<p class="small muted">Stock badalna ho toh IN / OUT / Physical count use karo.</p>' : '<label>Abhi kitna stock hai<input name="stock" type="number" step="any" min="0" value="0"></label>'}
      <p class="small muted">Tip: reorder level = roz ka kharch × supplier ko lagne wale din + thoda safety.</p>
      <datalist id="iunits"><option value="pcs"><option value="kg"><option value="m"><option value="roll"><option value="set"><option value="ltr"><option value="box"></datalist>
      <datalist id="icats">${cats.map(c => `<option value="${esc(c)}">`).join('')}<option value="Copper / Winding"><option value="Electronics"><option value="Cabinet / Body"><option value="Core / Lamination"><option value="Hardware"><option value="Packing"></datalist>`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim().slice(0, 80); if (!name) return 'Naam daalo.';
      if (st.items.some(x => x.id !== it?.id && x.name.toLowerCase() === name.toLowerCase())) return 'Ye material pehle se hai.';
      const d = {name, unit: val(f, 'unit').trim().slice(0, 12) || 'pcs', cat: val(f, 'cat').trim().slice(0, 40), min: Math.max(0, num(val(f, 'min'))), reorderQty: Math.max(0, num(val(f, 'rq'))), rate: r2(Math.max(0, num(val(f, 'rate'))))};
      if (it) { await F.updateDoc(F.doc(db, 'inv_items', it.id), d); toast('✓ Saved'); return; }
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
  <div class="box">${low.length ? `<div class="elist">${low.map(i => `<div class="ei lowi"><div class="l1"><label style="margin:0;display:flex;gap:8px;align-items:center;font-weight:700"><input type="checkbox" class="ro" value="${i.id}" checked style="width:auto"> ${esc(i.name)}</label><b>${fmt(i.stock)} ${esc(i.unit)}</b></div>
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
    body: `<p class="muted" style="margin-top:0">Abhi stock: <b>${fmt(it.stock)} ${esc(it.unit)}</b></p>
      <div class="two"><label>Quantity (${esc(it.unit)})<input name="qty" type="number" inputmode="decimal" step="any" min="0" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}" required></label></div>
      <label>Note (party / reason)<input name="note"></label>`,
    onSubmit: async f => {
      const q = r3(num(val(f, 'qty'))); if (q <= 0) return 'Quantity daalo.';
      if (type === 'OUT' && q > it.stock + 1e-9) return `Stock sirf ${fmt(it.stock)} ${it.unit} hai.`;
      const sign = type === 'IN' ? 1 : -1, b = F.writeBatch(db);
      b.update(F.doc(db, 'inv_items', id), {stock: F.increment(sign * q)});
      addTxn(b, {itemId: id, name: it.name, unit: it.unit, qty: sign * q, type, date: val(f, 'date'), note: val(f, 'note').trim().slice(0, 120)});
      await b.commit(); toast('✓ ' + (type === 'IN' ? 'IN' : 'OUT') + ' ho gaya');
    }});
};
I.adjust = id => {
  const it = item(id);
  openModal({title: 'Physical count — ' + it.name,
    body: `<p class="muted" style="margin-top:0">App mein: <b>${fmt(it.stock)} ${esc(it.unit)}</b>. Godown mein gin ke asli number daalo.</p><label>Asli stock<input name="qty" type="number" step="any" min="0" required></label>`,
    onSubmit: async f => {
      const real = r3(num(val(f, 'qty'))), diff = r3(real - it.stock); if (!diff) return;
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
function renderModels(){
  if (S.tab !== 'inv:models') return;
  $('#view').innerHTML = `
  <div class="bar"><h2>Stabilizer Models</h2><button class="primary" onclick="I.modelModal()">+ Naya model</button></div>
  <p class="small muted">BOM = 1 stabilizer mein kitna material. <b>Produce</b> dabane pe material minus aur ready stock plus. Yahi models thekedar ke kaam (job card) mein bhi aate hain.</p>
  <div class="box">${st.models.length ? `<div class="elist">${st.models.map(m => { const c = canMake(m); return `<div class="ei"><div class="l1"><b>${esc(m.name)}</b><b>${fmt(m.stock)} ready</b></div>
    <div class="l2"><span>${c.n === null ? '<span class="pill p-warn">BOM daalo</span>' : `Aur bana sakte: <b>${fmt(c.n)}</b>${c.bottleneck ? ' · rukega: ' + esc(c.bottleneck.name) : ''}`}</span><span>${m.active === false ? 'Inactive' : ''}</span></div>
    ${m.bom.length ? `<div class="small muted">${m.bom.map(b => { const it = item(b.itemId); return `${esc(it?.name || '(hata diya)')} ${fmt(b.qty)} ${esc(it?.unit || '')}`; }).join(' · ')}</div>` : ''}
    <div class="acts"><button class="sm okb" onclick="I.produce('${m.id}')">🛠 Produce</button><button class="sm warnb" onclick="I.sell('${m.id}')">− OUT</button>
      <button class="sm" onclick="I.modelModal('${m.id}')">Edit / BOM</button><button class="sm" onclick="I.toggleModel('${m.id}')">${m.active === false ? 'Activate' : 'Inactive'}</button><button class="sm del" onclick="I.delModel('${m.id}')">Delete</button></div></div>`; }).join('')}</div>`
    : '<div class="empty">Abhi koi model nahi. Jaise "5 kVA Mainline".</div>'}</div>`;
}
function bomRow(itemId = '', qty = ''){
  return `<div class="row bomrow"><select class="bi">${st.items.map(i => `<option value="${i.id}" ${i.id === itemId ? 'selected' : ''}>${esc(i.name)} (${esc(i.unit)})</option>`).join('')}</select>
    <input class="bq" type="number" step="any" min="0" placeholder="per piece" value="${qty}"><button type="button" class="x" onclick="this.parentElement.remove()">✕</button></div>`;
}
I.addBom = () => $('#bomRows').insertAdjacentHTML('beforeend', bomRow());
I.modelModal = id => {
  const m = id ? model(id) : null;
  openModal({title: m ? 'Edit — ' + m.name : 'Naya stabilizer model',
    body: `<label>Model ka naam<input name="nm" required value="${esc(m?.name)}" placeholder="e.g. 5 kVA Mainline"></label>
      ${m ? '' : '<label>Abhi kitne ready pieces hain<input name="stock" type="number" step="1" min="0" value="0"></label>'}
      <b>BOM — 1 piece mein kitna material</b>
      ${st.items.length ? `<div id="bomRows" style="margin-top:6px">${m && m.bom.length ? m.bom.map(b => bomRow(b.itemId, b.qty)).join('') : bomRow()}</div><button type="button" class="sm" onclick="I.addBom()">+ Material</button>`
        : '<p class="small muted">Pehle Stock tab mein raw material daalo, phir BOM ban payega. Model abhi bhi save ho jayega.</p>'}`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim().slice(0, 60); if (!name) return 'Naam daalo.';
      if (st.models.some(x => x.id !== m?.id && x.name.toLowerCase() === name.toLowerCase())) return 'Ye model pehle se hai.';
      const merged = {};
      f.querySelectorAll('.bomrow').forEach(r => { const q = num(r.querySelector('.bq').value), iid = r.querySelector('.bi').value; if (q > 0 && iid) merged[iid] = r3((merged[iid] || 0) + q); });
      const bom = Object.keys(merged).map(k => ({itemId: k, qty: merged[k]}));
      if (m) { await F.updateDoc(F.doc(db, 'models', m.id), {name, bom}); toast('✓ Saved'); return; }
      const stock = Math.max(0, Math.round(num(val(f, 'stock')))), ref = F.doc(F.collection(db, 'models')), b = F.writeBatch(db);
      b.set(ref, {name, bom, stock, active: true, deleted: false});
      if (stock) addTxn(b, {modelId: ref.id, name, unit: 'pcs', qty: stock, type: 'OPENING', date: today(), note: 'Starting ready stock'});
      await b.commit(); toast('✓ Saved');
    }});
};
I.produce = id => {
  const m = model(id); if (!m.bom.length) { toast('Pehle is model ka BOM daalo (Edit / BOM).', true); return; }
  const c = canMake(m);
  openModal({title: '🛠 Produce — ' + m.name, ok: 'Produce',
    body: `<p class="muted" style="margin-top:0">Abhi ke material se max <b>${fmt(c.n)}</b> bana sakte ho.</p>
      <div class="two"><label>Kitne bane<input name="qty" type="number" step="1" min="1" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}" required></label></div><label>Note<input name="note"></label>`,
    onSubmit: async f => {
      const q = Math.floor(num(val(f, 'qty'))); if (q <= 0) return 'Quantity daalo.';
      const short = m.bom.map(b => { const it = item(b.itemId), need = r3(b.qty * q); return (!it || it.stock + 1e-9 < need) ? `${it?.name || '?'}: chahiye ${fmt(need)}, hai ${fmt(it?.stock || 0)}` : null; }).filter(Boolean);
      if (short.length) return 'Material kam hai:\n' + short.join('\n');
      const date = val(f, 'date'), note = val(f, 'note').trim().slice(0, 120), b = F.writeBatch(db);
      m.bom.forEach(x => { const it = item(x.itemId), need = r3(x.qty * q);
        b.update(F.doc(db, 'inv_items', it.id), {stock: F.increment(-need)});
        addTxn(b, {itemId: it.id, name: it.name, unit: it.unit, qty: -need, type: 'USED', date, note: `${q} × ${m.name}` + (note ? ' — ' + note : '')}); });
      b.update(F.doc(db, 'models', id), {stock: F.increment(q)});
      addTxn(b, {modelId: id, name: m.name, unit: 'pcs', qty: q, type: 'PRODUCED', date, note});
      await b.commit(); toast(`✓ ${q} × ${m.name} ban gaye`);
    }});
};
I.sell = id => {
  const m = model(id);
  openModal({title: '− Ready stock OUT — ' + m.name,
    body: `<p class="muted" style="margin-top:0">Ready: <b>${fmt(m.stock)}</b> pcs. (Order dispatch ke liye Orders tab use karo.)</p>
      <div class="two"><label>Pieces<input name="qty" type="number" step="1" min="1" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}"></label></div><label>Note (party / sample / replacement)<input name="note"></label>`,
    onSubmit: async f => {
      const q = Math.floor(num(val(f, 'qty'))); if (q <= 0) return 'Quantity daalo.'; if (q > m.stock) return `Ready sirf ${fmt(m.stock)} hain.`;
      const b = F.writeBatch(db);
      b.update(F.doc(db, 'models', id), {stock: F.increment(-q)});
      addTxn(b, {modelId: id, name: m.name, unit: 'pcs', qty: -q, type: 'SOLD', date: val(f, 'date'), note: val(f, 'note').trim().slice(0, 120)});
      await b.commit(); toast('✓ OUT ho gaya');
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
    for (const id in need) { totalNeed[id] = (totalNeed[id] || 0) + need[id]; const av = raw[id] || 0; if (av + 1e-9 < need[id]) { makeable = false; shortItems.push({id, short: r3(need[id] - Math.max(0, av))}); } }
    if (makeable) for (const id in need) raw[id] -= need[id];
    result[o.id] = {fromStock, makeable, toMake, shortItems, noBom};
  }
  return {pending, result, totalNeed};
}
const linesTxt = o => o.lines.map(l => `${fmt(l.qty)} × ${esc(model(l.modelId)?.name || '(model hata diya)')}`).join('<br>');
function statusHtml(o, a){
  if (o.status === 'Dispatched') return `<span class="pill p-grey">Dispatched ${esc(o.dispatchDate || '')}</span>`;
  const r = a.result[o.id]; if (!r) return '';
  if (r.fromStock) return '<span class="pill p-ok">✅ Ready — stock mein hai</span>';
  const mk = r.toMake.map(t => `${fmt(t.qty)} × ${esc(model(t.modelId)?.name)}`).join(', ');
  if (r.makeable) return `<span class="pill p-info">🛠 Bana sakte ho</span><div class="small muted">Banana hai: ${mk}</div>`;
  return `<span class="pill p-bad">⚠ Material short</span><div class="small muted">Banana hai: ${mk}</div>` +
    (r.shortItems.length ? '<div class="small">' + r.shortItems.map(x => `${esc(item(x.id)?.name)}: <b>${fmt(x.short)} ${esc(item(x.id)?.unit)}</b> kam`).join('<br>') + '</div>' : '') +
    (r.noBom.length ? `<div class="small">BOM nahi: ${r.noBom.map(esc).join(', ')}</div>` : '');
}
function renderOrders(){
  if (S.tab !== 'inv:orders') return;
  const a = analyze(), done = st.orders.filter(o => o.status !== 'Pending').sort((x, y) => (y.dispatchDate || '').localeCompare(x.dispatchDate || '')).slice(0, 30);
  const need = Object.keys(a.totalNeed).map(id => { const it = item(id), n = r3(a.totalNeed[id]), h = it ? it.stock : 0; return {it, n, h, short: r3(n - h)}; }).sort((x, y) => y.short - x.short);
  const card = o => `<div class="ei"><div class="l1"><b>${esc(o.customer)}</b><span class="small muted">Due: ${esc(o.dueDate || '—')}</span></div>
    <div class="l2"><span>${linesTxt(o)}</span></div>${o.note ? `<div class="small muted">${esc(o.note)}</div>` : ''}<div style="margin-top:4px">${statusHtml(o, a)}</div>
    <div class="acts">${o.status === 'Pending' ? `<button class="sm okb" onclick="I.dispatch('${o.id}')">🚚 Dispatch</button><button class="sm" onclick="I.orderModal('${o.id}')">Edit</button>` : ''}<button class="sm del" onclick="I.delOrder('${o.id}')">Delete</button></div></div>`;
  $('#view').innerHTML = `
  <div class="bar"><h2>Orders</h2><button class="primary" onclick="I.orderModal()">+ Naya order</button></div>
  <div class="box"><h3>Pending (${a.pending.length}) — due date ke hisaab se</h3>${a.pending.length ? `<div class="elist">${a.pending.map(card).join('')}</div>` : '<div class="empty">Koi pending order nahi.</div>'}</div>
  <div class="box"><h3>🧮 Pending orders ke liye material</h3>${need.length ? `<table><tr><th>Material</th><th class="num">Chahiye</th><th class="num">Hai</th><th class="num">Kharidna</th></tr>
    ${need.map(r => `<tr><td>${esc(r.it?.name || '?')}</td><td class="num">${fmt(r.n)} ${esc(r.it?.unit)}</td><td class="num">${fmt(r.h)}</td><td class="num">${r.short > 0 ? `<b class="bad">${fmt(r.short)}</b>` : '<span class="pill p-ok">Enough</span>'}</td></tr>`).join('')}</table>`
    : '<div class="empty">Kuch banana nahi hai.</div>'}</div>
  <div class="box"><h3>Dispatched (latest)</h3>${done.length ? `<div class="elist">${done.map(card).join('')}</div>` : '<div class="empty">Abhi koi nahi.</div>'}</div>`;
}
function lineRow(mid = '', q = ''){
  return `<div class="row lnrow"><select class="lp">${st.models.filter(m => m.active !== false || m.id === mid).map(m => `<option value="${m.id}" ${m.id === mid ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
    <input class="lq" type="number" step="1" min="1" placeholder="qty" value="${q}"><button type="button" class="x" onclick="this.parentElement.remove()">✕</button></div>`;
}
I.addLine = () => $('#lnRows').insertAdjacentHTML('beforeend', lineRow());
I.orderModal = id => {
  const o = id ? st.orders.find(x => x.id === id) : null;
  if (!st.models.length) { toast('Pehle Models tab mein stabilizer model add karo.', true); return; }
  openModal({title: o ? 'Edit order — ' + o.customer : 'Naya order',
    body: `<label>Party / Customer<input name="cust" required value="${esc(o?.customer)}"></label>
      <div class="two"><label>Order date<input name="od" type="date" value="${esc(o?.orderDate || today())}"></label><label>Due date<input name="dd" type="date" value="${esc(o?.dueDate || '')}"></label></div>
      <b>Items</b><div id="lnRows" style="margin-top:6px">${o ? o.lines.map(l => lineRow(l.modelId, l.qty)).join('') : lineRow()}</div>
      <button type="button" class="sm" onclick="I.addLine()">+ Model</button><label style="margin-top:10px">Note<input name="note" value="${esc(o?.note)}"></label>`,
    onSubmit: async f => {
      const customer = val(f, 'cust').trim().slice(0, 80); if (!customer) return 'Party ka naam daalo.';
      const merged = {}; f.querySelectorAll('.lnrow').forEach(r => { const q = Math.floor(num(r.querySelector('.lq').value)), mid = r.querySelector('.lp').value; if (q > 0 && mid) merged[mid] = (merged[mid] || 0) + q; });
      const lines = Object.keys(merged).map(k => ({modelId: k, qty: merged[k]})); if (!lines.length) return 'Kam se kam ek model aur quantity daalo.';
      const data = {customer, orderDate: val(f, 'od'), dueDate: val(f, 'dd'), note: val(f, 'note').trim().slice(0, 200), lines};
      if (o) await F.updateDoc(F.doc(db, 'inv_orders', o.id), data);
      else await F.setDoc(F.doc(F.collection(db, 'inv_orders')), {...data, status: 'Pending', deleted: false});
      toast('✓ Saved');
    }});
};
I.dispatch = id => {
  const o = st.orders.find(x => x.id === id);
  const short = o.lines.filter(l => (model(l.modelId)?.stock || 0) < l.qty);
  if (short.length) { toast('Ready stock kam hai: ' + short.map(l => `${model(l.modelId)?.name} (chahiye ${l.qty}, ready ${fmt(model(l.modelId)?.stock || 0)})`).join(', ') + '. Pehle Produce karo.', true); return; }
  openModal({title: '🚚 Dispatch — ' + o.customer, ok: 'Dispatch',
    body: `<p>${linesTxt(o)}</p><p class="small muted">Ye pieces ready stock se minus honge.</p><label>Dispatch date<input name="date" type="date" value="${today()}" required></label>`,
    onSubmit: async f => {
      const date = val(f, 'date'), b = F.writeBatch(db);
      o.lines.forEach(l => { const m = model(l.modelId); b.update(F.doc(db, 'models', m.id), {stock: F.increment(-l.qty)});
        addTxn(b, {modelId: m.id, name: m.name, unit: 'pcs', qty: -l.qty, type: 'DISPATCH', date, note: 'Order — ' + o.customer}); });
      b.update(F.doc(db, 'inv_orders', id), {status: 'Dispatched', dispatchDate: date});
      await b.commit(); toast('✓ Dispatch ho gaya');
    }});
};
I.delOrder = async id => { try { await trash('inv_orders', id, 'Order'); } catch (e) { toast(e.message, true); } };

/* ================= HISTORY ================= */
const TYPE = {OPENING: ['Opening', 'p-info'], IN: ['IN', 'p-ok'], OUT: ['OUT', 'p-warn'], ADJUST: ['Count adjust', 'p-grey'], USED: ['Production mein laga', 'p-warn'],
  PRODUCED: ['Bana', 'p-ok'], DISPATCH: ['Dispatch', 'p-warn'], SOLD: ['Ready OUT', 'p-warn'], SUPPLIER: ['Supplier maal', 'p-info'],
  ISSUE: ['Thekedar ko diya', 'p-warn'], RETURN: ['Thekedar se wapas', 'p-ok'], JOBDONE: ['Thekedar se bana', 'p-ok']};
function watchHist(){
  loading();
  S.unsubs.push(F.onSnapshot(F.collection(db, 'inv_txns'), s => { st.txns = docs(s).filter(alive).sort((a, b) => (b.at?.seconds || 9e9) - (a.at?.seconds || 9e9)); renderHist(); }, fail));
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
  {k: 'stock', label: 'Stock', roles: ['owner', 'head'], open: () => { loading(); watch(renderStock); }},
  {k: 'reorder', label: 'Kharidna hai', roles: ['owner'], open: () => { loading(); watch(renderReorder); }},
  {k: 'models', label: 'Models & BOM', roles: ['owner'], open: () => { loading(); watch(renderModels); }},
  {k: 'orders', label: 'Orders', roles: ['owner'], open: () => { loading(); watchOrders(); }},
  {k: 'hist', label: 'History', roles: ['owner', 'head'], open: watchHist}
]};
