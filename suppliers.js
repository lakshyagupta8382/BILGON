// BILGON — Suppliers: multiple suppliers, purchase orders, maal entry, receive + QC (→ stock IN), payments, hisaab, report card
import { CONFIG, F, db, $, esc, num, r2, r3, fmt, rs, today, byName, monthLabel, alive, docs, toast, loading, fail, S, isOwner, isMgr, openModal, val, trash,
  myEmail, toEmail, addDays, daysBetween, printDoc } from './core.js';

const SP = {}; window.SP = SP;
const st = {sups: [], products: [], entries: [], payments: [], pos: [], items: [], sel: '', poSel: '*', month: today().slice(0, 7), me: null, company: {}};
export const SUPST = st;
const sup = id => st.sups.find(s => s.id === id) || {name: '(supplier hata diya)'};
const payQty = e => e.verified ? num(e.okQty ?? e.qty) : num(e.qty);   // rejected maal ka paisa nahi
const amt = e => r2(payQty(e) * num(e.rate));
const strip = e => { const c = {...e}; delete c.id; return c; };
const mine = (col) => F.query(F.collection(db, col), F.where('loginEmail', '==', myEmail()), F.where('deleted', '==', false));

/* ---------- live data ---------- */
function watch(after){
  const need = isMgr() ? ['s', 'p', 'e', 'pay', 'po', 'i'] : ['p', 'e', 'pay', 'po'];
  const got = {}; const done = k => { got[k] = 1; if (need.every(x => got[x])) after(); };
  const on = (q, set, k) => S.unsubs.push(F.onSnapshot(q, s => { set(docs(s).filter(alive)); done(k); }, fail));
  if (isMgr()) {
    on(F.collection(db, 'suppliers'), v => st.sups = v.sort(byName), 's');
    on(F.collection(db, 'sp_products'), v => st.products = v.sort(byName), 'p');
    on(F.collection(db, 'sp_entries'), v => st.entries = v, 'e');
    on(F.collection(db, 'sp_payments'), v => st.payments = v, 'pay');
    on(F.collection(db, 'sp_pos'), v => st.pos = v, 'po');
    on(F.collection(db, 'inv_items'), v => st.items = v.sort(byName), 'i');
  } else {
    on(mine('sp_products'), v => st.products = v.sort(byName), 'p');
    on(mine('sp_entries'), v => st.entries = v, 'e');
    on(mine('sp_payments'), v => st.payments = v, 'pay');
    on(mine('sp_pos'), v => st.pos = v, 'po');
  }
}
export async function supplierMe(){
  const d = await F.getDoc(F.doc(db, 'sp_logins', myEmail()));
  if (!d.exists()) return null;
  st.me = {id: d.data().supplierId, name: d.data().name || 'Supplier'};
  return st.me;
}
function ensureSel(){ if (!st.sel || !st.sups.some(s => s.id === st.sel)) st.sel = st.sups[0]?.id || ''; return st.sel; }
const curSup = () => isMgr() ? ensureSel() : st.me?.id;
function supPicker(onchange){
  if (!isMgr()) return '';
  ensureSel();
  return `<select onchange="SP.pick(this.value,'${onchange}')" style="width:auto;max-width:200px">${st.sups.map(s => `<option value="${s.id}" ${s.id === st.sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`;
}
SP.pick = (id, fn) => { st.sel = id; RENDER[fn](); };
SP.poPick = id => { st.poSel = id; renderPOs(); };

/* ---------- one-time: old single-supplier data → a named supplier ---------- */
function migrateIfNeeded(){
  if (!isOwner() || st.sups.length || !st.entries.some(e => !e.supplierId) && !st.payments.some(p => !p.supplierId) && !st.products.some(p => !p.supplierId)) return false;
  openModal({title: 'Purana supplier data', ok: 'Jodo',
    body: `<p style="margin-top:0">Pehle wale Supplier Khata ka data mila hai. Ye kis supplier ka hai?</p>
      <div class="two"><label>Supplier ka naam<input name="nm" value="Arun" required></label><label>Uska login ID<input name="lid" value="arun" required></label></div>`,
    onSubmit: async f => {
      const ref = F.doc(F.collection(db, 'suppliers')), email = toEmail(val(f, 'lid'));
      await F.setDoc(ref, {name: val(f, 'nm').trim(), phone: '', loginEmail: email, leadDays: 3, terms: '', note: '', deleted: false});
      await F.setDoc(F.doc(db, 'sp_logins', email), {supplierId: ref.id, name: val(f, 'nm').trim()});
      const patch = {supplierId: ref.id, loginEmail: email};
      const all = [...st.entries.filter(e => !e.supplierId).map(e => ['sp_entries', e]), ...st.payments.filter(p => !p.supplierId).map(p => ['sp_payments', p]), ...st.products.filter(p => !p.supplierId).map(p => ['sp_products', p])];
      for (let i = 0; i < all.length; i += 400) {
        const b = F.writeBatch(db);
        all.slice(i, i + 400).forEach(([c, x]) => b.update(F.doc(db, c, x.id), {...patch, deleted: x.deleted === true, ...(c === 'sp_entries' && x.verified ? {okQty: num(x.qty), rejQty: 0, itemId: (st.products.find(p => p.id === x.productId) || {}).itemId || ''} : {})}));
        await b.commit();
      }
      toast('✓ Purana data ' + val(f, 'nm') + ' ke naam jud gaya');
    }});
  return true;
}

/* ================= SUPPLIERS LIST + REPORT CARD (owner) ================= */
function score(sid){
  const es = st.entries.filter(e => e.supplierId === sid), ver = es.filter(e => e.verified);
  const recvQ = ver.reduce((s, e) => s + num(e.qty), 0), rej = ver.reduce((s, e) => s + num(e.rejQty), 0);
  const poEs = ver.filter(e => e.poId && st.pos.find(p => p.id === e.poId));
  const onTime = poEs.filter(e => (e.recvDate || e.date) <= (st.pos.find(p => p.id === e.poId).expected || '9999')).length;
  const maal = es.reduce((s, e) => s + amt(e), 0), paid = st.payments.filter(p => p.supplierId === sid).reduce((s, p) => s + num(p.amount), 0);
  return {count: es.length, rejPct: recvQ ? r2(rej / recvQ * 100) : null, onTimePct: poEs.length ? Math.round(onTime / poEs.length * 100) : null, baaki: r2(maal - paid), pending: es.filter(e => !e.verified).length};
}
function renderList(){
  if (S.tab !== 'sup:list') return;
  if (migrateIfNeeded() === true) return;
  $('#view').innerHTML = `
  <div class="bar"><h2>Suppliers</h2>${isOwner() ? '<button class="primary" onclick="SP.supModal()">+ Naya supplier</button>' : ''}</div>
  <p class="small muted">Har supplier ka apna login hota hai. Woh sirf apna maal, PO aur hisaab dekhta hai.</p>
  <div class="box">${st.sups.length ? `<div class="elist">${st.sups.map(s => { const c = score(s.id); return `<div class="ei"><div class="l1"><b>${esc(s.name)}</b><b class="${c.baaki > 0 ? 'bad' : 'ok'}">${rs(c.baaki)} baaki</b></div>
    <div class="l2"><span>${s.phone ? '📞 ' + esc(s.phone) + ' · ' : ''}Login: ${esc(s.loginEmail || '—')} · Lead ${num(s.leadDays) || '?'} din</span><span>${c.pending ? `<span class="pill p-warn">${c.pending} check baaki</span>` : ''}</span></div>
    <div class="l2"><span>⏱ Time pe: <b>${c.onTimePct === null ? '—' : c.onTimePct + '%'}</b> · ❌ Reject: <b>${c.rejPct === null ? '—' : c.rejPct + '%'}</b> · Entries: ${c.count}</span></div>
    <div class="acts"><button class="sm" onclick="SP.open('${s.id}','khata')">Hisaab</button><button class="sm" onclick="SP.open('${s.id}','report')">Report card</button>${isOwner() ? `<button class="sm" onclick="SP.supModal('${s.id}')">Edit</button><button class="sm del" onclick="SP.delSup('${s.id}')">Delete</button>` : ''}</div></div>`; }).join('')}</div>`
    : '<div class="empty">Abhi koi supplier nahi. "+ Naya supplier" se jodo.</div>'}</div>`;
}
SP.open = (id, tab) => { st.sel = id; BILGON.open('sup:' + tab); };
SP.supModal = id => {
  const s = id ? st.sups.find(x => x.id === id) : null;
  openModal({title: s ? 'Edit — ' + s.name : 'Naya supplier',
    body: `<label>Naam / Firm<input name="nm" required value="${esc(s?.name)}"></label>
      <div class="two"><label>Phone<input name="ph" type="tel" value="${esc(s?.phone)}"></label><label>Maal aane mein kitne din (lead time)<input name="ld" type="number" min="0" value="${s ? num(s.leadDays) : 3}"></label></div>
      <label>Login ID (app ke liye)<input name="lid" value="${esc(String(s?.loginEmail || '').replace('@' + CONFIG.emailDomain, ''))}" placeholder="e.g. arun ya 98xxxxxxxx"></label>
      <p class="small muted" style="margin-top:-6px">Pehle Firebase → Authentication mein ye ID (<b>id@${CONFIG.emailDomain}</b>) + password bana lo. Khaali chhodo toh supplier login nahi karega, sirf tum entry karoge.</p>
      <div class="two"><label>Payment terms<input name="terms" value="${esc(s?.terms)}" placeholder="e.g. 30 din"></label><label>GSTIN<input name="gst" value="${esc(s?.gstin)}"></label></div>
      <label>Note<input name="note" value="${esc(s?.note)}"></label>`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim().slice(0, 80); if (!name) return 'Naam daalo.';
      const lid = val(f, 'lid').trim(), email = lid ? toEmail(lid) : '';
      if (email && st.sups.some(x => x.id !== s?.id && x.loginEmail === email)) return 'Ye login ID kisi aur supplier ka hai.';
      const ref = s ? F.doc(db, 'suppliers', s.id) : F.doc(F.collection(db, 'suppliers'));
      await F.setDoc(ref, {name, phone: val(f, 'ph').trim(), loginEmail: email, leadDays: Math.max(0, num(val(f, 'ld'))), terms: val(f, 'terms').trim(), gstin: val(f, 'gst').trim().toUpperCase(), note: val(f, 'note').trim(), deleted: false});
      if (s?.loginEmail && s.loginEmail !== email) await F.deleteDoc(F.doc(db, 'sp_logins', s.loginEmail));
      if (email) await F.setDoc(F.doc(db, 'sp_logins', email), {supplierId: ref.id, name});
      if (s && s.loginEmail !== email) {   // keep their old records visible to the new login
        const all = [...st.entries, ...st.payments, ...st.products, ...st.pos].filter(x => x.supplierId === s.id);
        const cols = x => x.productName !== undefined && x.billNo !== undefined ? 'sp_entries' : x.amount !== undefined ? 'sp_payments' : x.lines ? 'sp_pos' : 'sp_products';
        for (let i = 0; i < all.length; i += 400) { const b = F.writeBatch(db); all.slice(i, i + 400).forEach(x => b.update(F.doc(db, cols(x), x.id), {loginEmail: email})); await b.commit(); }
      }
      toast('✓ Saved');
    }});
};
SP.delSup = async id => {
  const s = st.sups.find(x => x.id === id);
  try { await trash('suppliers', id, s.name); if (s.loginEmail) await F.deleteDoc(F.doc(db, 'sp_logins', s.loginEmail)); } catch (e) { toast(e.message, true); }
};
function renderReport(){
  if (S.tab !== 'sup:report') return;
  const sid = curSup(), s = sup(sid), c = score(sid);
  const ver = st.entries.filter(e => e.supplierId === sid && e.verified);
  const byItem = {};
  ver.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach(e => (byItem[e.productName] = byItem[e.productName] || []).push(e));
  const year = today().slice(0, 4), yearAmt = st.entries.filter(e => e.supplierId === sid && !e.carry && e.date.startsWith(year)).reduce((x, e) => x + amt(e), 0);
  const late = st.pos.filter(p => p.supplierId === sid && ['Open', 'Dispatched'].includes(p.status) && p.expected && p.expected < today());
  $('#view').innerHTML = `
  <div class="bar"><h2>Report card</h2>${supPicker('report')}</div>
  <div class="kpis"><div><b>${c.onTimePct === null ? '—' : c.onTimePct + '%'}</b><span>Time pe maal (PO ki date tak)</span><div class="bar2"><i style="width:${c.onTimePct || 0}%"></i></div></div>
    <div><b class="${c.rejPct > 2 ? 'bad' : ''}">${c.rejPct === null ? '—' : c.rejPct + '%'}</b><span>Reject hua maal</span></div>
    <div><b>${rs(yearAmt)}</b><span>${year} mein kul kharid</span></div><div><b class="${c.baaki > 0 ? 'bad' : 'ok'}">${rs(c.baaki)}</b><span>Abhi baaki</span></div></div>
  ${late.length ? `<div class="alert r"><span class="ic">⏰</span><div><b>${late.length} PO late hain</b><span class="small muted">${late.map(p => 'PO #' + p.no + ' (' + p.expected + ')').join(', ')}</span></div></div>` : ''}
  <div class="box"><h3>📈 Rate ka record (har item ke last 5 rate)</h3>${Object.keys(byItem).length ? `<table><tr><th>Item</th><th>Rate (purane → naye)</th><th class="num">Badlav</th></tr>
    ${Object.keys(byItem).sort().map(k => { const r = byItem[k].slice(-5).map(e => num(e.rate)), ch = r.length > 1 ? r2((r[r.length - 1] - r[0]) / (r[0] || 1) * 100) : 0;
      return `<tr><td><b>${esc(k)}</b></td><td>${r.map(x => rs(x)).join(' → ')}</td><td class="num ${ch > 0 ? 'bad' : ch < 0 ? 'ok' : ''}">${ch > 0 ? '▲ ' : ch < 0 ? '▼ ' : ''}${Math.abs(ch)}%</td></tr>`; }).join('')}</table>
    <p class="small muted" style="margin-bottom:0">Chupke se rate badhna yahan dikh jata hai. Laal ▲ = rate badha.</p>` : '<div class="empty">Abhi koi check hua maal nahi.</div>'}</div>
  <p class="small muted">${esc(s.name)} · Terms: ${esc(s.terms || '—')} · Lead time: ${num(s.leadDays) || '?'} din</p>`;
}

/* ================= PURCHASE ORDERS ================= */
const poRecv = p => { const m = {}; st.entries.filter(e => e.poId === p.id && e.verified).forEach(e => m[e.productName.toLowerCase()] = (m[e.productName.toLowerCase()] || 0) + num(e.okQty ?? e.qty)); return m; };
function renderPOs(){
  if (S.tab !== 'sup:po') return;
  const own = isMgr(), list = st.pos.filter(p => own ? (st.poSel === '*' || p.supplierId === st.poSel) : true)
    .sort((a, b) => ['Open', 'Dispatched', 'Closed', 'Cancelled'].indexOf(a.status) - ['Open', 'Dispatched', 'Closed', 'Cancelled'].indexOf(b.status) || b.date.localeCompare(a.date));
  const pill = p => p.status === 'Open' ? (p.expected && p.expected < today() ? '<span class="pill p-bad">Late</span>' : '<span class="pill p-info">Open</span>')
    : p.status === 'Dispatched' ? '<span class="pill p-warn">🚚 Supplier ne bhej diya</span>' : p.status === 'Closed' ? '<span class="pill p-ok">✓ Poora mila</span>' : '<span class="pill p-grey">Cancel</span>';
  $('#view').innerHTML = `
  <div class="bar"><h2>${own ? 'Purchase Orders' : 'Mere Orders'}</h2>${own ? `<select onchange="SP.poPick(this.value)" style="width:auto"><option value="*">Sab suppliers</option>${st.sups.map(s => `<option value="${s.id}" ${st.poSel === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select><button class="primary" onclick="SP.poModal()">+ Naya PO</button>` : ''}</div>
  <p class="small muted">${own ? 'PO = supplier ko likhit order. Maal aane pe usi PO se jodo, toh time pe aaya ya nahi apne aap pata chalta hai.' : 'Owner ne jo maal manga hai. Bhejne ke baad "Bhej diya" dabao aur Maal Entry mein entry karo.'}</p>
  <div class="box">${list.length ? `<div class="elist">${list.map(p => { const rcv = poRecv(p); return `<div class="ei"><div class="l1"><b>PO #${esc(p.no)}${own ? ' · ' + esc(sup(p.supplierId).name) : ''}</b>${pill(p)}</div>
    <div class="l2"><span>${esc(p.date)} → chahiye ${esc(p.expected || '—')}</span><span>${rs(p.lines.reduce((s, l) => s + num(l.qty) * num(l.rate), 0))}</span></div>
    <div class="small">${p.lines.map(l => { const g = rcv[l.name.toLowerCase()] || 0; return `${esc(l.name)}: <b>${fmt(l.qty)} ${esc(l.unit)}</b>${g ? ` <span class="${g >= l.qty ? 'ok' : 'muted'}">(mila ${fmt(g)})</span>` : ''}${num(l.rate) ? ' @ ' + rs(l.rate) : ''}`; }).join('<br>')}</div>
    ${p.supNote ? `<div class="small muted">Supplier: ${esc(p.supNote)}</div>` : ''}
    <div class="acts">${own ? `<button class="sm" onclick="SP.printPO('${p.id}')">🖨 Print / Share</button>${['Open', 'Dispatched'].includes(p.status) ? `<button class="sm okb" onclick="SP.setPO('${p.id}','Closed')">✓ Close</button><button class="sm" onclick="SP.poModal('${p.id}')">Edit</button><button class="sm" onclick="SP.setPO('${p.id}','Cancelled')">Cancel</button>` : ''}${isOwner() ? `<button class="sm del" onclick="SP.delPO('${p.id}')">Delete</button>` : ''}`
      : (p.status === 'Open' ? `<button class="sm okb" onclick="SP.dispatchPO('${p.id}')">🚚 Bhej diya</button>` : '')}</div></div>`; }).join('')}</div>` : '<div class="empty">Koi PO nahi.</div>'}</div>`;
}
SP.poModal = async (id, prefill) => {
  const p = id ? st.pos.find(x => x.id === id) : null;
  if (!st.items.length) { try { st.items = docs(await F.getDocs(F.collection(db, 'inv_items'))).filter(alive).sort(byName); } catch (e) {} }
  if (!st.sups.length) { try { st.sups = docs(await F.getDocs(F.collection(db, 'suppliers'))).filter(alive).sort(byName); } catch (e) {} }
  if (!st.sups.length) { toast('Pehle Suppliers mein supplier jodo.', true); return; }
  const lines = p ? p.lines : (prefill || [{}]);
  const row = (l = {}) => `<div class="erow porow"><label class="pcell">Material<select class="pi"><option value="">— chuno —</option>${st.items.map(i => `<option value="${i.id}" ${i.id === l.itemId ? 'selected' : ''} data-u="${esc(i.unit)}" data-r="${num(i.rate)}">${esc(i.name)} (${esc(i.unit)})</option>`).join('')}</select></label>
    <label>Qty<input class="pq" type="number" step="any" min="0" value="${l.qty ?? ''}"></label><label>Rate ₹<input class="pr" type="number" step="any" min="0" value="${l.rate || ''}"></label><div></div><button type="button" class="sm x" onclick="this.parentElement.remove()">✕</button></div>`;
  window.SP._row = row;
  const sid = p?.supplierId || (st.poSel !== '*' ? st.poSel : ensureSel());
  openModal({title: p ? 'Edit PO #' + p.no : '🛒 Naya Purchase Order',
    body: `<label>Supplier<select name="sid" onchange="SP.leadFill(this.value)">${st.sups.map(s => `<option value="${s.id}" ${s.id === sid ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      <div class="two"><label>PO date<input name="date" type="date" value="${esc(p?.date || today())}"></label><label>Kab tak chahiye<input name="exp" id="poExp" type="date" value="${esc(p?.expected || addDays(today(), num(sup(sid).leadDays) || 3))}"></label></div>
      <div id="poRows">${lines.map(row).join('')}</div><button type="button" class="sm" onclick="document.getElementById('poRows').insertAdjacentHTML('beforeend', SP._row())">+ Material</button>
      <label style="margin-top:10px">Note<input name="note" value="${esc(p?.note)}"></label>`,
    onSubmit: async f => {
      const ls = [...f.querySelectorAll('.porow')].map(r => { const o = r.querySelector('.pi').selectedOptions[0]; return {itemId: r.querySelector('.pi').value, name: o ? o.textContent.replace(/ \([^)]*\)$/, '') : '', unit: o?.dataset.u || '', qty: r3(num(r.querySelector('.pq').value)), rate: r2(num(r.querySelector('.pr').value))}; }).filter(l => l.itemId && l.qty > 0);
      if (!ls.length) return 'Kam se kam ek material aur quantity daalo.';
      const s = sup(val(f, 'sid')), data = {supplierId: s.id, loginEmail: s.loginEmail || '', date: val(f, 'date'), expected: val(f, 'exp'), lines: ls, note: val(f, 'note').trim().slice(0, 200)};
      if (p) await F.updateDoc(F.doc(db, 'sp_pos', p.id), data);
      else {
        const no = Math.max(0, ...st.pos.map(x => num(x.no))) + 1;
        await F.setDoc(F.doc(F.collection(db, 'sp_pos')), {...data, no, status: 'Open', supNote: '', deleted: false, at: F.serverTimestamp()});
      }
      toast('✓ PO save'); if (prefill) BILGON.open('sup:po');
    }});
};
SP.leadFill = sid => { const e = document.getElementById('poExp'); if (e) e.value = addDays(today(), num(sup(sid).leadDays) || 3); };
SP.setPO = async (id, status) => { try { await F.updateDoc(F.doc(db, 'sp_pos', id), {status}); toast('✓ ' + status); } catch (e) { toast(e.message, true); } };
SP.delPO = async id => { try { await trash('sp_pos', id, 'PO'); } catch (e) { toast(e.message, true); } };
SP.dispatchPO = id => openModal({title: '🚚 Maal bhej diya?', ok: 'Haan, bhej diya',
  body: '<label>Note (gaadi no. / kab tak pahunchega)<input name="n"></label><p class="small muted">Iske baad Maal Entry mein bill ke saath entry zaroor karo.</p>',
  onSubmit: async f => { await F.updateDoc(F.doc(db, 'sp_pos', id), {status: 'Dispatched', supNote: val(f, 'n').trim().slice(0, 120)}); toast('✓ Owner ko dikh jayega'); }});
SP.printPO = async id => {
  const p = st.pos.find(x => x.id === id), s = sup(p.supplierId), c = await company();
  const tot = p.lines.reduce((x, l) => x + num(l.qty) * num(l.rate), 0);
  printDoc('PO ' + p.no, `<div class="top"><div><h1>${esc(c.name || 'Company')}</h1><div class="small">${esc(c.address || '')}<br>${c.gstin ? 'GSTIN: ' + esc(c.gstin) : ''} ${c.phone ? '· ' + esc(c.phone) : ''}</div></div>
    <div><h2>PURCHASE ORDER</h2>No: <b>${esc(p.no)}</b><br>Date: ${esc(p.date)}<br>Chahiye: <b>${esc(p.expected || '—')}</b></div></div>
    <p>To: <b>${esc(s.name)}</b>${s.phone ? ' · ' + esc(s.phone) : ''}${s.gstin ? '<br>GSTIN: ' + esc(s.gstin) : ''}</p>
    <table><tr><th>#</th><th>Material</th><th class="r">Qty</th><th>Unit</th><th class="r">Rate</th><th class="r">Amount</th></tr>
    ${p.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td class="r">${fmt(l.qty)}</td><td>${esc(l.unit)}</td><td class="r">${num(l.rate) ? rs(l.rate) : ''}</td><td class="r">${num(l.rate) ? rs(num(l.qty) * num(l.rate)) : ''}</td></tr>`).join('')}
    <tr><td colspan="5" class="r"><b>Total (GST alag)</b></td><td class="r"><b>${rs(tot)}</b></td></tr></table>
    ${p.note ? `<p>Note: ${esc(p.note)}</p>` : ''}${s.terms ? `<p class="small">Payment terms: ${esc(s.terms)}</p>` : ''}<div class="sig"><div>Supplier</div><div>For ${esc(c.name || 'Company')}</div></div>`);
};
export async function company(){ try { const d = await F.getDoc(F.doc(db, 'meta', 'company')); st.company = d.exists() ? d.data() : {}; } catch (e) {} return st.company; }

/* ================= MAAL ENTRY ================= */
const activeProducts = () => st.products.filter(p => p.active !== false && p.supplierId === curSup());
function rowHtml(){
  return `<div class="erow"><label class="pcell">Product<select class="ep" onchange="SP.prodChanged(this)"><option value="">— chuno —</option>${activeProducts().map(p => `<option value="${p.id}">${esc(p.name)} (${esc(p.unit)})</option>`).join('')}<option value="__new">➕ Naya product jodo…</option></select></label>
    <label>Qty <span class="eu muted"></span><input class="eq" type="number" inputmode="decimal" step="any" min="0" oninput="SP.recalc()"></label>
    <label>Rate ₹<input class="er" type="number" inputmode="decimal" step="any" min="0" oninput="SP.recalc()"></label><div class="amt">₹0</div>
    <button type="button" class="sm x" onclick="this.parentElement.remove();SP.recalc()">✕ Hatao</button></div>`;
}
function renderEntry(){
  if (S.tab !== 'sup:entry') return;
  const sid = curSup();
  const recent = st.entries.filter(e => e.supplierId === sid).sort((a, b) => (b.date + (b.at?.seconds || 0)).localeCompare(a.date + (a.at?.seconds || 0))).slice(0, 12);
  if ($('#entryForm') && $('#entryForm').dataset.sid === sid) { $('#recentBox').innerHTML = recentHtml(recent); return; }
  const openPOs = st.pos.filter(p => p.supplierId === sid && ['Open', 'Dispatched'].includes(p.status));
  $('#view').innerHTML = `
  ${isMgr() ? `<div class="bar"><h2>Maal Entry</h2>${supPicker('entry')}</div>` : ''}
  ${isMgr() && !sid ? '<div class="box"><div class="empty">Pehle Suppliers mein supplier jodo.</div></div>' : `
  <div class="box" id="entryForm" data-sid="${sid}"><h3>📦 Naya maal${isMgr() ? ' (hamari entry)' : ' bhejna'}</h3>
    <div class="two"><label>Date<input id="eDate" type="date" value="${today()}" max="${today()}"></label><label>Bill / Challan no.<input id="eBill" placeholder="optional"></label></div>
    ${openPOs.length ? `<label>Kis PO ka maal hai?<select id="ePO"><option value="">— Bina PO —</option>${openPOs.map(p => `<option value="${p.id}">PO #${esc(p.no)} (${esc(p.date)})</option>`).join('')}</select></label>` : ''}
    <div id="eRows">${rowHtml()}</div><button class="sm" onclick="SP.addRow()">+ Aur product</button>
    <label style="margin-top:10px">Note<input id="eNote" placeholder="optional"></label>
    <div class="grand"><span>Total</span><span id="eTotal">₹0</span></div>
    <button class="primary wide" id="eSave" onclick="SP.saveEntry()">✔ Save karo</button>
  </div>
  <div class="box" id="recentBox">${recentHtml(recent)}</div>`}`;
}
function entryItem(e, acts){
  if (e.carry) return `<div class="ei"><div class="l1"><b>${esc(e.productName)}</b><b>${rs(amt(e))}</b></div><div class="small muted">${esc(e.date)} tak ka hisaab. Purani entries hata di gayi hain.</div></div>`;
  return `<div class="ei ${e.verified ? '' : 'unv'}"><div class="l1"><b>${esc(e.productName)}</b><b>${rs(amt(e))}</b></div>
    <div class="l2"><span>${fmt(e.qty)} ${esc(e.unit)} × ${rs(e.rate)}${e.verified && num(e.rejQty) ? ` · <span class="bad">reject ${fmt(e.rejQty)}</span>` : ''}</span><span>${esc(e.date)}${e.billNo ? ' · Bill ' + esc(e.billNo) : ''}${e.poId ? ' · PO #' + esc(st.pos.find(p => p.id === e.poId)?.no || '') : ''}</span></div>
    ${e.note ? `<div class="small muted">${esc(e.note)}</div>` : ''}
    <div class="acts">${e.verified ? `<span class="pill p-ok">✓ Mila ${fmt(e.okQty ?? e.qty)}</span>` : '<span class="pill p-warn">⏳ Check baaki</span>'}${acts || ''}</div></div>`;
}
const recentHtml = list => `<h3>Haal ki entries</h3>${list.length ? `<div class="elist">${list.map(e => entryItem(e, !isMgr() && !e.verified ? `<button class="sm" onclick="SP.editEntry('${e.id}')">Edit</button>` : '')).join('')}</div>` : '<div class="empty">Abhi koi entry nahi.</div>'}`;
SP.addRow = () => $('#eRows').insertAdjacentHTML('beforeend', rowHtml());
SP.prodChanged = sel => {
  const row = sel.closest('.erow');
  if (sel.value === '__new') { sel.value = ''; productModal(null, id => { document.querySelectorAll('.ep').forEach(s => { const v = s.value; const t = document.createElement('div'); t.innerHTML = rowHtml(); s.innerHTML = t.querySelector('.ep').innerHTML; s.value = v; }); row.querySelector('.ep').value = id; SP.prodChanged(row.querySelector('.ep')); }); return; }
  const p = st.products.find(x => x.id === sel.value);
  row.querySelector('.eu').textContent = p ? '(' + p.unit + ')' : '';
  if (p && num(p.rate) && !row.querySelector('.er').value) row.querySelector('.er').value = p.rate;
  SP.recalc();
};
SP.recalc = () => { let t = 0; document.querySelectorAll('#eRows .erow').forEach(r => { const a = r2(num(r.querySelector('.eq').value) * num(r.querySelector('.er').value)); r.querySelector('.amt').textContent = rs(a); t += a; }); $('#eTotal').textContent = rs(t); };
SP.saveEntry = async () => {
  const sid = curSup(), s = isMgr() ? sup(sid) : {loginEmail: myEmail()};
  const date = $('#eDate').value, bill = $('#eBill').value.trim().slice(0, 40), note = $('#eNote').value.trim().slice(0, 200), poId = $('#ePO')?.value || '';
  if (!date || date > today()) { toast('Date sahi daalo', true); return; }
  const rows = [...document.querySelectorAll('#eRows .erow')].map(r => ({pid: r.querySelector('.ep').value, qty: num(r.querySelector('.eq').value), rate: num(r.querySelector('.er').value)}));
  if (rows.some(r => r.pid && r.qty <= 0)) { toast('Har product ki quantity daalo', true); return; }
  const good = rows.filter(r => r.pid && r.qty > 0 && r.rate >= 0);
  if (!good.length) { toast('Kam se kam ek product aur quantity daalo', true); return; }
  $('#eSave').disabled = true;
  try {
    const b = F.writeBatch(db);
    good.forEach(r => { const p = st.products.find(x => x.id === r.pid);
      b.set(F.doc(F.collection(db, 'sp_entries')), {supplierId: sid, loginEmail: s.loginEmail || '', poId, date, billNo: bill, productId: p.id, productName: p.name, unit: p.unit, qty: r2(r.qty), rate: r2(r.rate), note, by: S.role, at: F.serverTimestamp(), verified: false, deleted: false}); });
    await b.commit();
    toast('✓ Save ho gaya — ' + good.length + ' item' + (isMgr() ? '. Ab Hisaab mein "Maal mila" karo.' : '')); $('#view').innerHTML = ''; renderEntry();
  } catch (e) { toast('Save nahi hua: ' + e.message, true); } finally { if ($('#eSave')) $('#eSave').disabled = false; }
};

/* ---------- receive + QC → stock IN (owner) ---------- */
async function stockMove(e, itemId, q, rate, note){
  if (!q) return;
  const b = F.writeBatch(db), upd = {stock: F.increment(r3(q))};
  if (rate !== null) upd.rate = r2(rate);
  b.update(F.doc(db, 'inv_items', itemId), upd);
  b.set(F.doc(F.collection(db, 'inv_txns')), {itemId, name: e.productName, unit: e.unit, qty: r3(q), type: 'SUPPLIER', date: e.recvDate || e.date || today(), note, ref: e.id, by: S.role, at: F.serverTimestamp(), deleted: false});
  await b.commit();
}
export async function reverseEntry(e, sign){   // used by trash/restore
  if (!e.verified || !e.itemId) return;
  await stockMove(e, e.itemId, sign * num(e.okQty ?? e.qty), null, sign > 0 ? 'Supplier entry wapas aayi (restore)' : 'Supplier entry delete');
}
SP.receive = e => {
  e = st.entries.find(x => x.id === e);
  const p = st.products.find(x => x.id === e.productId) || {};
  const guess = p.itemId || (st.items.find(i => i.name.toLowerCase() === e.productName.toLowerCase()) || {}).id || '';
  openModal({title: '✓ Maal mila — ' + e.productName, ok: 'Stock mein jodo',
    body: `<p class="muted" style="margin-top:0">Supplier ne bheja: <b>${fmt(e.qty)} ${esc(e.unit)}</b> @ ${rs(e.rate)}</p>
      <div class="two"><label>Sahi mila (OK)<input name="ok" type="number" step="any" min="0" value="${e.qty}" required></label><label>Reject / kharab<input name="rej" type="number" step="any" min="0" value="0"></label></div>
      <label>Inventory ke kis material mein jode?<select name="itm"><option value="__new">➕ Naya material banao: "${esc(e.productName)}"</option>${st.items.map(i => `<option value="${i.id}" ${i.id === guess ? 'selected' : ''}>${esc(i.name)} (${esc(i.unit)})</option>`).join('')}</select></label>
      <label>Maal aane ki date<input name="rd" type="date" value="${today()}" max="${today()}"></label>
      <p class="small muted">Sirf OK maal stock mein judega aur usi ka paisa banega. Material ka rate bhi ${rs(e.rate)} ho jayega.</p>`,
    onSubmit: async f => {
      const ok = r3(num(val(f, 'ok'))), rej = r3(num(val(f, 'rej')));
      if (ok < 0 || rej < 0) return 'Quantity sahi daalo.'; if (r3(ok + rej) > r3(num(e.qty)) + 1e-9) return `OK + Reject, bheje hue (${fmt(e.qty)}) se zyada nahi ho sakta.`;
      let itemId = val(f, 'itm');
      if (itemId === '__new') { const ref = F.doc(F.collection(db, 'inv_items')); await F.setDoc(ref, {name: e.productName, unit: e.unit, cat: '', min: 0, reorderQty: 0, rate: r2(e.rate), stock: 0, deleted: false}); itemId = ref.id; }
      const recvDate = val(f, 'rd') || today();
      await F.updateDoc(F.doc(db, 'sp_entries', e.id), {verified: true, okQty: ok, rejQty: rej, itemId, recvDate});
      if (p.id && p.itemId !== itemId) await F.updateDoc(F.doc(db, 'sp_products', p.id), {itemId});
      await stockMove({...e, recvDate}, itemId, ok, num(e.rate), 'Supplier maal mila' + (e.billNo ? ' · Bill ' + e.billNo : '') + (rej ? ' · reject ' + rej : ''));
      if (e.poId) {   // poora maal aa gaya toh PO apne aap close
        const p = st.pos.find(x => x.id === e.poId);
        if (p && ['Open', 'Dispatched'].includes(p.status)) {
          const got = {}; st.entries.filter(x => x.poId === p.id && (x.verified || x.id === e.id)).forEach(x => { const q = x.id === e.id ? ok : num(x.okQty ?? x.qty); got[x.productName.toLowerCase()] = (got[x.productName.toLowerCase()] || 0) + q; });
          if (p.lines.every(l => (got[l.name.toLowerCase()] || 0) + 1e-9 >= num(l.qty))) { await F.updateDoc(F.doc(db, 'sp_pos', p.id), {status: 'Closed'}); toast('✓ Stock mein juda — PO #' + p.no + ' poora, close ho gaya'); return; }
        }
      }
      toast(`✓ ${fmt(ok)} ${e.unit} stock mein juda`);
    }});
};
SP.untick = async id => {
  const e = st.entries.find(x => x.id === id);
  try { await reverseEntry(e, -1); await F.updateDoc(F.doc(db, 'sp_entries', id), {verified: false, okQty: null, rejQty: null}); toast('Untick — stock se wapas'); } catch (err) { toast(err.message, true); }
};
SP.editEntry = id => {
  const e = st.entries.find(x => x.id === id);
  openModal({title: 'Edit — ' + e.productName,
    body: `${e.verified ? '<p class="small muted" style="margin-top:0">Check ho chuki entry ki quantity badalni ho toh pehle "Untick" karo.</p>' : ''}
      <div class="two"><label>Date<input name="date" type="date" value="${esc(e.date)}" max="${today()}" required></label><label>Bill no.<input name="bill" value="${esc(e.billNo)}"></label></div>
      <div class="two"><label>Qty (${esc(e.unit)})<input name="qty" type="number" step="any" min="0" value="${esc(e.qty)}" ${e.verified ? 'disabled' : ''} required></label><label>Rate ₹<input name="rate" type="number" step="any" min="0" value="${esc(e.rate)}" required></label></div>
      <label>Note<input name="note" value="${esc(e.note)}"></label>`,
    onSubmit: async f => {
      const qty = e.verified ? num(e.qty) : r2(num(val(f, 'qty'))), rate = r2(num(val(f, 'rate'))), date = val(f, 'date');
      if (qty <= 0) return 'Quantity daalo.'; if (!date || date > today()) return 'Date sahi daalo.';
      await F.setDoc(F.doc(db, 'sp_entries', id), {...strip(e), date, billNo: val(f, 'bill').trim().slice(0, 40), qty, rate, note: val(f, 'note').trim().slice(0, 200), by: S.role, at: F.serverTimestamp()});
      toast('✓ Updated');
    }});
};
SP.trashEntry = async id => { const e = st.entries.find(x => x.id === id); try { await trash('sp_entries', id, 'Entry'); await reverseEntry(e, -1); } catch (err) { toast(err.message, true); } };

/* ================= PRODUCTS (supplier catalog) ================= */
async function productModal(p, after){
  const sid = curSup();
  openModal({title: p ? 'Edit — ' + p.name : 'Naya product',
    body: `<label>Product ka naam<input name="nm" required value="${esc(p?.name)}" placeholder="e.g. Copper wire 22 SWG"></label>
      <div class="two"><label>Unit<input name="unit" list="punits" required value="${esc(p?.unit || 'kg')}"></label><label>Rate ₹ (default)<input name="rate" type="number" step="any" min="0" value="${p ? esc(p.rate) : ''}"></label></div>
      <datalist id="punits"><option value="kg"><option value="pcs"><option value="m"><option value="roll"><option value="box"><option value="set"><option value="ltr"></datalist>`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim().slice(0, 80); if (!name) return 'Naam daalo.';
      if (st.products.some(x => x.id !== p?.id && x.supplierId === sid && String(x.name).toLowerCase() === name.toLowerCase())) return 'Ye product pehle se list mein hai.';
      const ref = p ? F.doc(db, 'sp_products', p.id) : F.doc(F.collection(db, 'sp_products'));
      const loginEmail = isMgr() ? (sup(sid).loginEmail || '') : myEmail();
      const data = {supplierId: sid, loginEmail, name, unit: val(f, 'unit').trim().slice(0, 12) || 'pcs', rate: r2(Math.max(0, num(val(f, 'rate')))), active: p ? p.active !== false : true, addedBy: p ? (p.addedBy || 'owner') : S.role, deleted: false};
      if (p?.itemId) data.itemId = p.itemId;
      await F.setDoc(ref, data);
      st.products = st.products.filter(x => x.id !== ref.id).concat([{id: ref.id, ...data}]).sort(byName);
      toast('✓ Saved'); if (after) after(ref.id); else renderProducts();
    }});
}
SP.newProduct = () => productModal();
SP.editProduct = id => productModal(st.products.find(x => x.id === id));
SP.toggleProduct = async id => { const p = st.products.find(x => x.id === id); try { await F.updateDoc(F.doc(db, 'sp_products', id), {active: p.active === false}); } catch (e) { toast(e.message, true); } };
SP.delProduct = async id => { try { await trash('sp_products', id, st.products.find(x => x.id === id).name); } catch (e) { toast(e.message, true); } };
function renderProducts(){
  if (S.tab !== 'sup:products') return;
  const sid = curSup(), own = isMgr(), ps = st.products.filter(p => p.supplierId === sid).sort((a, b) => (a.active === false) - (b.active === false) || byName(a, b));
  $('#view').innerHTML = `
  <div class="bar"><h2>Products</h2>${supPicker('products')}<button class="primary" onclick="SP.newProduct()">+ Naya product</button></div>
  <p class="small muted">${own ? 'Supplier ki list. "Maal mila" karte waqt har product inventory ke material se jud jata hai.' : 'List mein product na ho toh yahan se jodo.'}</p>
  <div class="box">${ps.length ? `<div class="elist">${ps.map(p => `<div class="ei"><div class="l1"><b>${esc(p.name)}</b><b>${num(p.rate) ? rs(p.rate) + '/' + esc(p.unit) : esc(p.unit)}</b></div>
    <div class="l2"><span>${p.addedBy === 'supplier' ? 'Supplier ne joda' : 'Humne joda'}${own && p.itemId ? ' · 🔗 ' + esc((st.items.find(i => i.id === p.itemId) || {}).name || '') : ''}</span><span>${p.active === false ? 'Inactive' : ''}</span></div>
    ${own ? `<div class="acts"><button class="sm" onclick="SP.editProduct('${p.id}')">Edit</button><button class="sm" onclick="SP.toggleProduct('${p.id}')">${p.active === false ? 'Activate' : 'Inactive'}</button>${isOwner() ? `<button class="sm del" onclick="SP.delProduct('${p.id}')">Delete</button>` : ''}</div>` : ''}</div>`).join('')}</div>`
    : '<div class="empty">Abhi koi product nahi.</div>'}</div>`;
}

/* ================= MONTHLY HISAAB ================= */
SP.setMonth = v => { if (v) { st.month = v; renderKhata(); } };
function renderKhata(){
  if (S.tab !== 'sup:khata') return;
  const own = isMgr(), boss = isOwner(), sid = curSup(), ym = st.month, start = ym + '-01', end = ym + '-31';
  const live = st.entries.filter(e => e.supplierId === sid), pays = st.payments.filter(p => p.supplierId === sid);
  const opening = r2(live.filter(e => e.date < start).reduce((s, e) => s + amt(e), 0) - pays.filter(p => p.date < start).reduce((s, p) => s + num(p.amount), 0));
  const me = live.filter(e => e.date >= start && e.date <= end).sort((a, b) => b.date.localeCompare(a.date) || (b.at?.seconds || 0) - (a.at?.seconds || 0));
  const mp = pays.filter(p => p.date >= start && p.date <= end).sort((a, b) => b.date.localeCompare(a.date));
  const maal = r2(me.reduce((s, e) => s + amt(e), 0)), paid = r2(mp.reduce((s, p) => s + num(p.amount), 0)), closing = r2(opening + maal - paid);
  const unv = me.filter(e => !e.verified), unvAmt = r2(unv.reduce((s, e) => s + amt(e), 0));
  const byProd = {};
  me.forEach(e => { const k = e.productName; byProd[k] = byProd[k] || {name: k, unit: e.unit, qty: 0, rej: 0, amount: 0}; byProd[k].qty += payQty(e); byProd[k].rej += num(e.rejQty); byProd[k].amount += amt(e); });
  const prodRows = Object.values(byProd).sort((a, b) => b.amount - a.amount);
  $('#view').innerHTML = `
  <div class="bar"><h2>${own ? 'Hisaab' : 'Mera Hisaab'}</h2>${supPicker('khata')}<input type="month" value="${ym}" onchange="SP.setMonth(this.value)"></div>
  ${own && !sid ? '<div class="box"><div class="empty">Pehle supplier jodo.</div></div>' : `
  <div class="tot4"><div><b>${rs(opening)}</b><span>Pichla baaki</span></div><div><b>${rs(maal)}</b><span>Is mahine ka maal</span></div>
    <div><b class="ok">${rs(paid)}</b><span>Payment</span></div><div><b class="${closing > 0 ? 'bad' : 'ok'}">${rs(closing)}</b><span>Ab baaki${closing < 0 ? ' (advance)' : ''}</span></div></div>
  ${unv.length ? `<div class="box warnbox"><b>⏳ ${unv.length} entry (${rs(unvAmt)}) abhi check nahi hui.</b>${own ? ' Maal milne pe "✓ Maal mila" dabao — OK maal stock mein judega.' : ' Owner check karke tick karega.'}</div>` : ''}
  <div class="box"><h3>Product-wise — ${monthLabel(ym)}</h3>${prodRows.length ? `<table><tr><th>Product</th><th class="num">Qty</th><th class="num hm">Reject</th><th class="num">Amount</th></tr>
    ${prodRows.map(p => `<tr><td><b>${esc(p.name)}</b></td><td class="num">${fmt(p.qty)} ${esc(p.unit)}</td><td class="num hm">${p.rej ? fmt(p.rej) : '—'}</td><td class="num"><b>${rs(p.amount)}</b></td></tr>`).join('')}
    <tr><td><b>Total</b></td><td></td><td class="hm"></td><td class="num"><b>${rs(maal)}</b></td></tr></table>` : '<div class="empty">Is mahine koi maal nahi aaya.</div>'}</div>
  <div class="box"><h3>Saari entries (${me.length})</h3>${me.length ? `<div class="elist">${me.map(e => entryItem(e, own
      ? (e.verified ? `<button class="sm" onclick="SP.untick('${e.id}')">Untick</button>` : `<button class="sm okb" onclick="SP.receive('${e.id}')">✓ Maal mila</button>`) + `<button class="sm" onclick="SP.editEntry('${e.id}')">Edit</button>` + (boss ? `<button class="sm del" onclick="SP.trashEntry('${e.id}')">Delete</button>` : '')
      : (!e.verified ? `<button class="sm" onclick="SP.editEntry('${e.id}')">Edit</button>` : ''))).join('')}</div>` : '<div class="empty">Koi entry nahi.</div>'}</div>
  <div class="box"><div class="bar" style="margin:0 0 10px"><h3 style="margin:0 auto 0 0">💰 Payments — ${monthLabel(ym)}</h3>${own && !boss ? '' : `<button class="primary sm" onclick="SP.payModal()">${own ? '+ Payment diya' : '+ Payment mila'}</button>`}</div>
    ${mp.length ? `<div class="elist">${mp.map(p => `<div class="ei"><div class="l1"><b>${esc(p.mode)}</b><b class="ok">${rs(p.amount)}</b></div>
      <div class="l2"><span>${esc(p.date)} · ${p.by === 'supplier' ? 'Supplier ne likha' : 'Owner ne likha'}</span><span>${esc(p.note)}</span></div>
      ${(boss || (!own && p.by === 'supplier')) ? `<div class="acts"><button class="sm" onclick="SP.payModal('${p.id}')">Edit</button>${own ? `<button class="sm del" onclick="SP.trashPay('${p.id}')">Delete</button>` : ''}</div>` : ''}</div>`).join('')}</div>`
    : '<div class="empty">Is mahine koi payment nahi.</div>'}</div>`}`;
}
SP.payModal = id => {
  const p = id ? st.payments.find(x => x.id === id) : null, own = isOwner(), sid = curSup();
  const modes = ['Cash', 'UPI', 'Bank transfer', 'Cheque'];
  openModal({title: p ? 'Payment edit karo' : (own ? '💰 Payment diya — ' + sup(sid).name : '💰 Payment mila'),
    body: `<div class="two"><label>Amount ₹<input name="amt" type="number" min="1" step="any" required value="${p ? esc(p.amount) : ''}"></label><label>Date<input name="date" type="date" value="${esc(p?.date || today())}" max="${today()}" required></label></div>
      <label>Mode<select name="mode">${modes.map(m => `<option ${p?.mode === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <label>Note<input name="note" placeholder="e.g. UTR / cheque no." value="${esc(p?.note)}"></label>`,
    onSubmit: async f => {
      const a = r2(num(val(f, 'amt'))); if (a <= 0) return 'Amount daalo.';
      const date = val(f, 'date'); if (!date || date > today()) return 'Date sahi daalo.';
      await F.setDoc(p ? F.doc(db, 'sp_payments', p.id) : F.doc(F.collection(db, 'sp_payments')),
        {supplierId: p?.supplierId || sid, loginEmail: own ? (sup(p?.supplierId || sid).loginEmail || '') : myEmail(), amount: a, date, mode: val(f, 'mode'), note: val(f, 'note').trim().slice(0, 120),
          by: p ? (own ? (p.by || 'owner') : 'supplier') : S.role, at: F.serverTimestamp(), deleted: false});
      toast(p ? '✓ Updated' : '✓ Payment save'); st.month = date.slice(0, 7); renderKhata();
    }});
};
SP.trashPay = async id => { try { await trash('sp_payments', id, 'Payment'); } catch (e) { toast(e.message, true); } };

const RENDER = {list: renderList, report: renderReport, po: renderPOs, entry: renderEntry, khata: renderKhata, products: renderProducts};
export const SECTION = {key: 'sup', label: 'Suppliers', icon: '🚚', tabs: [
  {k: 'list', label: 'Suppliers', roles: ['owner', 'store'], open: () => watch(renderList)},
  {k: 'po', label: 'Purchase Orders', roles: ['owner', 'store'], open: () => watch(renderPOs)},
  {k: 'khata', label: 'Hisaab', roles: ['owner', 'store'], open: () => watch(renderKhata)},
  {k: 'entry', label: 'Maal Entry', roles: ['owner', 'store', 'supplier'], open: () => watch(renderEntry)},
  {k: 'po', label: 'Mere Orders', roles: ['supplier'], open: () => watch(renderPOs)},
  {k: 'khata', label: 'Mera Hisaab', roles: ['supplier'], open: () => watch(renderKhata)},
  {k: 'report', label: 'Report card', roles: ['owner', 'store'], open: () => watch(renderReport)},
  {k: 'products', label: 'Products', roles: ['owner', 'store', 'supplier'], open: () => watch(renderProducts)}
]};
