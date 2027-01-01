/* BILGON — 💰 Sales (sirf owner)
   Bill: party + products (pieces × rate) · Party ka khata (udhaar / payment) · Top products · Andaazan munafa */
import { F, db, $, esc, num, r2, r3, fmt, rs, today, monthLabel, alive, docs, toast, fail, loading, S, byModel, openModal, val, confirmType, bg, addDays, partyField, partyNames } from './core.js';

const st = {sales: [], parties: [], pays: [], ords: [], outs: [], next: null, models: [], items: [], costs: {}, month: today().slice(0, 7), q: '', pid: ''};
const SL = window.SL = {};
const MODES = ['Cash', 'UPI', 'Bank', 'Cheque'];
const party = id => st.parties.find(p => p.id === id);
const model = id => st.models.find(m => m.id === id);
const item = id => st.items.find(i => i.id === id);
const lc = s => String(s || '').trim().toLowerCase();
const saleTotal = s => r2((s.lines || []).reduce((a, l) => a + num(l.qty) * num(l.rate), 0));
const ymOf = d => String(d || '').slice(0, 7);
const prevYm = (ym, n = 1) => { let [y, m] = ym.split('-').map(Number); m -= n; while (m < 1) { m += 12; y--; } return y + '-' + String(m).padStart(2, '0'); };
const pkey = l => l.modelId ? l.modelId : 'n:' + lc(l.name);         // product ki pehchaan (model ya naam)
const pct = (a, b) => b ? Math.round((a - b) / b * 100) : null;
const diffTag = (a, b) => { const p = pct(a, b); return p === null ? '' : `<span class="pill ${p >= 0 ? 'p-ok' : 'p-bad'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`; };

/* ---------- data ---------- */
function watch(after){
  const draw = after; let got = 0; after = () => { if (got < 7) return; draw(); openNext(); }; const done = () => { got++; after(); };
  const sub = (col, fn) => { let first = true; S.unsubs.push(F.onSnapshot(typeof col === 'string' ? F.collection(db, col) : col, s => { fn(docs(s)); if (first) { first = false; done(); } else after(); }, fail)); };
  sub('sales', d => st.sales = d.filter(alive).map(s => ({...s, total: saleTotal(s)})).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.no || 0) - (a.no || 0)));
  sub('sale_parties', d => st.parties = d.filter(alive).sort((a, b) => a.name.localeCompare(b.name, 'en', {numeric: true})));
  sub('sale_payments', d => st.pays = d.filter(alive).sort((a, b) => (b.date || '').localeCompare(a.date || '')));
  sub('models', d => st.models = d.filter(alive).map(m => ({...m, stock: num(m.stock), bom: m.bom || []})).sort(byModel));
  sub('inv_orders', d => st.ords = d.filter(o => alive(o) && o.status === 'Dispatched'));
  sub(F.query(F.collection(db, 'inv_txns'), F.where('needBill', '==', true)), d => st.outs = d.filter(alive));
  sub('inv_items', d => st.items = d.filter(alive));
  F.getDoc(F.doc(db, 'sale_meta', 'seq')).then(d => { st.seq = d.exists() ? num(d.data().no) : 0; }).catch(() => {});
  F.getDoc(F.doc(db, 'sale_meta', 'costs')).then(d => { st.costs = (d.exists() && d.data().byKey) || {}; after(); }).catch(() => {});
}
SL.month = v => { st.month = v || today().slice(0, 7); BILGON.reload(); };
const monthPick = () => `<input type="month" value="${st.month}" max="${today().slice(0, 7)}" onchange="SL.month(this.value)" style="width:auto">`;

/* ---------- jo maal nikal gaya par bill nahi bana: order dispatch (o) ya Models se OUT (t) ---------- */
const pending = () => { const has = {}; st.sales.forEach(s => { if (s.src) has[s.src.k + s.src.id] = 1; });
  return [...st.ords.filter(o => !o.billed).map(o => ({k: 'o', id: o.id, party: o.customer, date: o.dispatchDate || today(), lines: (o.lines || []).map(l => ({modelId: l.modelId, name: model(l.modelId)?.name || 'Purana model', qty: num(l.qty)})), note: o.note || ''})),
    ...st.outs.map(t => ({k: 't', id: t.id, party: t.party, date: t.date, lines: [{modelId: t.modelId, name: model(t.modelId)?.name || t.name, qty: Math.abs(num(t.qty))}], note: ''}))].filter(x => !has[x.k + x.id]).sort((a, b) => String(b.date).localeCompare(String(a.date))); };
const srcRef = x => F.doc(db, x.k === 'o' ? 'inv_orders' : 'inv_txns', x.id), srcFlag = (x, done) => x.k === 'o' ? {billed: done} : {needBill: !done};
const pendBox = () => { const L = pending(); return L.length ? `<div class="box" style="background:#fffbeb"><h3>🚚 Maal gaya, bill baaki (${L.length})</h3>${L.map(x => `<div class="ei"><div class="l1"><b>${esc(x.party)}</b><b>${fmt(x.lines.reduce((a, l) => a + l.qty, 0))} pcs</b></div>
    <div class="small muted">${esc(x.date)} · ${x.lines.map(l => `${esc(l.name)} × ${fmt(l.qty)}`).join(' · ')}</div>
    <div class="acts"><button class="sm okb" onclick="SL.billFor('${x.k}','${x.id}')">🧾 Rate daalo, bill banao</button><button class="sm" onclick="SL.noBill('${x.k}','${x.id}')">Bill pehle ban chuka</button></div></div>`).join('')}<p class="small muted" style="margin-bottom:0">Rate daalte hi ye sale, udhaar aur munafe mein jud jayega.</p></div>` : ''; };
function openNext(){ const n = st.next; if (!n) return; st.next = null; const x = pending().find(p => p.k === n.k && p.id === n.id); if (x) SL.saleModal(null, x); else toast('Iska bill pehle hi ban chuka hai.'); }
SL.billFor = (k, id) => { st.next = {k, id}; if (S.tab === 'sales:list' || S.tab === 'sales:dash') openNext(); else BILGON.open('sales:list'); };
SL.noBill = (k, id) => { const x = pending().find(p => p.k === k && p.id === id); openModal({title: 'Bill pehle ban chuka?', ok: 'Haan, list se hatao', body: `<p>${esc(x.party)} · ${x.lines.map(l => `${esc(l.name)} × ${fmt(l.qty)}`).join(' · ')}</p><p class="small muted">Sale mein kuch nahi judega, sirf is list se hatega.</p>`,
  onSubmit: async () => { await F.updateDoc(srcRef(x), srcFlag(x, true)); toast('✓ List se hat gaya'); }}); };

/* ---------- party ka hisaab ---------- */
function partyBook(pid){
  const p = party(pid), sales = st.sales.filter(s => s.partyId === pid), pays = st.pays.filter(x => x.partyId === pid);
  const sold = r2(sales.reduce((a, s) => a + s.total, 0)), paid = r2(pays.reduce((a, x) => a + num(x.amount), 0));
  return {p, sales, pays, sold, paid, open: num(p?.opening), due: r2(num(p?.opening) + sold - paid), last: sales[0]?.date || ''};
}
const totalDue = () => r2(st.parties.reduce((a, p) => a + partyBook(p.id).due, 0));

/* ---------- lagat (andaaza) ---------- */
// model: BOM ka material (item ke last rate se) + owner ka daala "labour + baaki kharcha"/pc · baaki product: owner ki poori lagat/pc
function matCost(m){
  if (!m || !m.bom.length) return null;
  let c = 0; for (const b of m.bom) { const it = item(b.itemId); if (!it || !num(it.rate)) return null; c += num(b.qty) * num(it.rate); }
  return r2(c);
}
function unitCost(key){
  const m = key.startsWith('n:') ? null : model(key), extra = st.costs[key];
  if (m) { const mc = matCost(m); if (mc === null && extra === undefined) return null; return r2((mc || 0) + num(extra)); }
  return extra === undefined ? null : num(extra);
}

/* ---------- product summary for a list of sales ---------- */
function productSum(sales){
  const P = {};
  sales.forEach(s => (s.lines || []).forEach(l => {
    const k = pkey(l), x = P[k] = P[k] || {key: k, name: (model(l.modelId)?.name) || l.name, qty: 0, amt: 0};
    x.qty += num(l.qty); x.amt += num(l.qty) * num(l.rate);
  }));
  return Object.values(P).map(x => ({...x, amt: r2(x.amt)}));
}

/* ================= DASHBOARD ================= */
function renderDash(){
  if (S.tab !== 'sales:dash') return;
  const ym = st.month, inM = s => ymOf(s.date) === ym, cur = st.sales.filter(inM), prev = st.sales.filter(s => ymOf(s.date) === prevYm(ym));
  const sum = a => r2(a.reduce((t, s) => t + s.total, 0)), pcs = a => a.reduce((t, s) => t + (s.lines || []).reduce((u, l) => u + num(l.qty), 0), 0);
  const got = r2(st.pays.filter(x => ymOf(x.date) === ym).reduce((a, x) => a + num(x.amount), 0));
  const prods = productSum(cur).sort((a, b) => b.qty - a.qty), maxQ = Math.max(1, ...prods.map(p => p.qty));
  const byAmt = productSum(cur).sort((a, b) => b.amt - a.amt)[0];
  const parties = {}; cur.forEach(s => { const k = s.partyId || s.party; const x = parties[k] = parties[k] || {name: s.party, amt: 0, n: 0}; x.amt += s.total; x.n++; });
  const plist = Object.values(parties).sort((a, b) => b.amt - a.amt).slice(0, 8), maxP = Math.max(1, ...plist.map(p => p.amt));
  const months = Array.from({length: 6}, (_, i) => prevYm(ym, 5 - i)), mv = months.map(m => sum(st.sales.filter(s => ymOf(s.date) === m))), maxM = Math.max(1, ...mv);
  $('#view').innerHTML = `
  <div class="bar"><h2>💰 Sales — ${monthLabel(ym)}</h2><span>${monthPick()} <button class="primary" onclick="SL.saleModal()">+ Naya bill</button></span></div>
  <div class="kpis">
    <div><b>${rs(sum(cur))}</b><span>Is mahine ki sale ${diffTag(sum(cur), sum(prev))}</span></div>
    <div><b>${fmt(pcs(cur))}</b><span>Pieces bike · ${cur.length} bill</span></div>
    <div><b>${rs(got)}</b><span>Is mahine paisa aaya</span></div>
    <div><b class="${totalDue() > 0 ? 'bad' : ''}">${rs(totalDue())}</b><span>Parties pe kul udhaar</span></div>
  </div>
  ${pendBox()}
  ${prods.length ? `<div class="box"><h3>🏆 Sabse zyada bikne wale (pieces se)</h3>
    ${prods.slice(0, 10).map((p, i) => `<div class="tp"><div class="l1"><b>${i + 1}. ${esc(p.name)}</b><b>${fmt(p.qty)} pcs</b></div>
      <div class="bar2"><i style="width:${Math.round(p.qty / maxQ * 100)}%"></i></div><div class="small muted">${rs(p.amt)} · avg ${rs(p.qty ? p.amt / p.qty : 0)}/pc · sale ka ${Math.round(p.amt / Math.max(1, sum(cur)) * 100)}%</div></div>`).join('')}
    ${byAmt && byAmt.key !== prods[0].key ? `<p class="small muted" style="margin-bottom:0">₹ ke hisaab se sabse aage: <b>${esc(byAmt.name)}</b> (${rs(byAmt.amt)})</p>` : ''}</div>` : `<div class="empty">${monthLabel(ym)} mein koi bill nahi. <b>+ Naya bill</b> dabao.</div>`}
  ${plist.length ? `<div class="box"><h3>🤝 Top parties</h3>${plist.map(p => `<div class="tp"><div class="l1"><b>${esc(p.name)}</b><b>${rs(p.amt)}</b></div><div class="bar2"><i style="width:${Math.round(p.amt / maxP * 100)}%;background:var(--brand)"></i></div><div class="small muted">${p.n} bill</div></div>`).join('')}</div>` : ''}
  <div class="box"><h3>📈 Pichhle 6 mahine</h3><div class="mbars">${months.map((m, i) => `<div class="mb ${m === ym ? 'on' : ''}" onclick="SL.month('${m}')"><span class="v">${mv[i] ? rs(mv[i] / 1000).replace('₹', '₹') + 'k' : '—'}</span><i style="height:${Math.round(mv[i] / maxM * 100)}%"></i><span>${monthLabel(m).slice(0, 3)}</span></div>`).join('')}</div></div>`;
}

/* ================= BILLS ================= */
SL.search = v => { st.q = v; renderList(); };
function saleCard(s){
  const paidNow = st.pays.filter(x => x.saleId === s.id).reduce((a, x) => a + num(x.amount), 0);
  return `<div class="ei"><div class="l1"><b>#${s.no || '—'} · ${esc(s.party)}</b><b>${rs(s.total)}</b></div>
    <div class="small muted">${esc(s.date)} · ${(s.lines || []).map(l => `${esc((model(l.modelId)?.name) || l.name)} × ${fmt(l.qty)} @ ${rs(l.rate)}`).join(' · ')}</div>
    <div class="small">${s.cutStock ? '<span class="pill p-grey">Final Goods se ghata</span> ' : ''}${paidNow ? `<span class="pill p-ok">${rs(paidNow)} us waqt mila</span> ` : ''}${s.note ? `<span class="muted">${esc(s.note)}</span>` : ''}</div>
    <div class="acts"><button class="sm" onclick="SL.saleModal('${s.id}')">Edit</button><button class="sm" onclick="SL.printBill('${s.id}')">🖨 Bill</button><button class="sm danger" onclick="SL.delSale('${s.id}')">Delete</button></div></div>`;
}
function renderList(){
  if (S.tab !== 'sales:list') return;
  const q = lc(st.q), ym = st.month;
  const list = st.sales.filter(s => ymOf(s.date) === ym && (!q || lc(`${s.party} ${s.no} ${(s.lines || []).map(l => (model(l.modelId)?.name) || l.name).join(' ')} ${s.note || ''}`).includes(q)));
  const had = document.activeElement?.id === 'slq';
  $('#view').innerHTML = `
  <div class="bar"><h2>Bills — ${monthLabel(ym)}</h2><span>${monthPick()} <button class="primary" onclick="SL.saleModal()">+ Naya bill</button></span></div>
  ${pendBox()}
  <input id="slq" placeholder="🔍 Party, product ya bill no. se dhoondo…" value="${esc(st.q)}" oninput="SL.search(this.value)">
  <div class="box">${list.length ? `<div class="small muted" style="margin-bottom:6px">${list.length} bill · ${rs(list.reduce((a, s) => a + s.total, 0))}</div>${list.map(saleCard).join('')}` : '<div class="empty">Is mahine koi bill nahi.</div>'}</div>`;
  if (had) { const el = $('#slq'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

/* ---- bill banao / badlo ---- */
function lineRow(l = {}){
  const nm = l.modelId ? (model(l.modelId)?.name || l.name) : (l.name || '');
  return `<div class="row slrow"><input class="lp" list="slprods" placeholder="Product / model" value="${esc(nm)}" oninput="SL.calc()">
    <input class="lq" type="number" min="0" step="1" placeholder="Pcs" value="${l.qty ?? ''}" oninput="SL.calc()">
    <input class="lr" type="number" min="0" step="0.01" placeholder="₹/pc" value="${l.rate ?? ''}" oninput="SL.calc()">
    <button type="button" class="x" onclick="this.parentElement.remove();SL.calc()">✕</button></div>`;
}
SL.addLine = () => { $('#slLines').insertAdjacentHTML('beforeend', lineRow()); SL.calc(); };
// pichhli baar is party / product ka rate apne aap
const lastRate = (name, pid) => {
  const k = lc(name); for (const s of st.sales) { if (pid && s.partyId !== pid) continue; const l = (s.lines || []).find(x => lc((model(x.modelId)?.name) || x.name) === k); if (l) return num(l.rate); }
  return pid ? lastRate(name, '') : 0;
};
SL.calc = () => {
  const pid = st.parties.find(p => lc(p.name) === lc($('#dlgForm [name=party]')?.value))?.id || '';
  let t = 0; document.querySelectorAll('#slLines .slrow').forEach(r => {
    const rr = r.querySelector('.lr'), nm = r.querySelector('.lp').value;
    if (!rr.value && !rr.dataset.touched && nm) { const lr = lastRate(nm, pid); if (lr) { rr.value = lr; rr.dataset.auto = 1; } }
    rr.oninput = () => { rr.dataset.touched = 1; SL.calc(); };
    t += num(r.querySelector('.lq').value) * num(rr.value);
  });
  const el = $('#slTot'); if (el) el.textContent = rs(t);
};
document.addEventListener('focusout', e => { if (e.target.id === 'pkIn' && $('#slTot')) SL.calc(); });   // naam likh ke bahar aaye: pichhla rate bharo
SL.saleModal = (id, from) => {
  const s = id ? st.sales.find(x => x.id === id) : null, src = from ? {k: from.k, id: from.id} : s?.src || null, v = s || from, paidNow = s ? st.pays.find(x => x.saleId === s.id) : null;
  const names = [...new Set([...st.models.filter(m => m.active !== false).map(m => m.name), ...st.sales.flatMap(x => (x.lines || []).filter(l => !l.modelId).map(l => l.name))])];
  partyNames(st.parties.map(p => p.name));
  F.getDocs(F.collection(db, 'inv_orders')).then(o => { partyNames([...st.parties.map(p => p.name), ...docs(o).filter(alive).map(x => x.customer)]); if ($('#pkList')?.hidden === false) PK.show($('#pkIn').value); }).catch(() => {});   // Orders mein likhe naam bhi
  openModal({title: s ? `Edit bill #${s.no || ''}` : '🧾 Naya bill', ok: 'Save',
    body: `<div class="two">${partyField('party', v?.party || '')}
        <label>Date<input name="date" type="date" required value="${esc(v?.date || today())}" max="${today()}"></label></div>
      <datalist id="slprods">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="small muted" style="margin:4px 0">Product · Pieces · Rate (₹ per piece). Nayi party ya naya product likh doge toh apne aap ban jayega.</div>
      <div id="slLines">${(v?.lines?.length ? v.lines : [{}]).map(lineRow).join('')}</div>
      <button type="button" class="sm" onclick="SL.addLine()">+ Aur product</button>
      <div class="ledger" style="margin-top:10px"><div class="tot"><span>Bill total</span><b id="slTot">${rs(s?.total || 0)}</b></div></div>
      <div class="two"><label>Abhi kitna paisa mila (₹)<input name="paid" type="number" min="0" step="0.01" value="${paidNow ? num(paidNow.amount) : ''}" placeholder="0 = poora udhaar"></label>
        <label>Kaise mila<select name="mode">${MODES.map(m => `<option ${paidNow?.mode === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label></div>
      <label class="tick" ${src ? 'hidden' : ''}><input type="checkbox" name="cut" ${src ? '' : s ? (s.cutStock ? 'checked' : '') : 'checked'}> Final Goods se ghatao (sirf jo Models list mein hain)</label>${src ? '<p class="small muted">🚚 Ye maal nikal chuka hai, Final Goods se dobara nahi ghatega.</p>' : ''}
      <label>Note<input name="note" maxlength="200" value="${esc(v?.note || '')}" placeholder="Gaadi no., challan no., kuch bhi"></label>`,
    onSubmit: async f => {
      const pname = val(f, 'party').trim().slice(0, 80), date = val(f, 'date');
      if (!pname) return 'Party ka naam daalo.'; if (!date) return 'Date daalo.';
      const lines = [];
      for (const r of f.querySelectorAll('.slrow')) {
        const nm = r.querySelector('.lp').value.trim().slice(0, 80), q = Math.floor(num(r.querySelector('.lq').value)), rate = r2(num(r.querySelector('.lr').value));
        if (!nm && !q) continue;
        if (!nm) return 'Product ka naam likho.'; if (q <= 0) return nm + ': pieces daalo.'; if (rate <= 0) return nm + ': rate daalo.';
        const m = st.models.find(x => lc(x.name) === lc(nm));
        lines.push(m ? {modelId: m.id, name: m.name, qty: q, rate} : {modelId: null, name: nm, qty: q, rate});
      }
      if (!lines.length) return 'Kam se kam ek product daalo.';
      const cut = !src && f.elements.cut.checked, paid = r2(num(val(f, 'paid'))), total = saleTotal({lines});
      // stock ka hisaab: naya − purana (edit pe sirf farak lagta hai)
      const delta = {}; const add = (ls, sign) => (ls || []).forEach(l => { if (l.modelId) delta[l.modelId] = (delta[l.modelId] || 0) + sign * num(l.qty); });
      if (cut) add(lines, 1); if (s?.cutStock) add(s.lines, -1);
      for (const mid in delta) { const m = model(mid); if (delta[mid] > 0 && m && delta[mid] > m.stock) return `${m.name}: ready sirf ${fmt(m.stock)} hain. "Final Goods se ghatao" ka tick hatao, ya pehle Inventory → Models mein "Bana" entry karo.`; }
      const b = F.writeBatch(db);
      let p = st.parties.find(x => lc(x.name) === lc(pname));
      if (!p) { const ref = F.doc(F.collection(db, 'sale_parties')); p = {id: ref.id, name: pname}; b.set(ref, {name: pname, phone: '', city: '', opening: 0, deleted: false, at: F.serverTimestamp()}); }
      const ref = s ? F.doc(db, 'sales', s.id) : F.doc(F.collection(db, 'sales'));
      const no = s?.no || (Math.max(0, num(st.seq), ...st.sales.map(x => num(x.no))) + 1);
      const data = {no, date, partyId: p.id, party: p.name, lines, total, cutStock: cut, note: val(f, 'note').trim().slice(0, 200), deleted: false, ...(src ? {src} : {})};
      if (from) b.update(srcRef(src), srcFlag(src, true));
      if (s) b.update(ref, data); else b.set(ref, {...data, at: F.serverTimestamp()});
      for (const mid in delta) if (delta[mid]) {
        const m = model(mid); b.update(F.doc(db, 'models', mid), {stock: F.increment(-delta[mid])});
        b.set(F.doc(F.collection(db, 'inv_txns')), {modelId: mid, name: m?.name || '', unit: 'pcs', qty: -delta[mid], type: delta[mid] > 0 ? 'SOLD' : 'RETURN', date, note: `Bill #${no} — ${p.name}`, by: S.role, at: F.serverTimestamp(), deleted: false});
      }
      if (paidNow) { if (paid > 0) b.update(F.doc(db, 'sale_payments', paidNow.id), {amount: paid, mode: val(f, 'mode'), date, partyId: p.id, party: p.name}); else b.update(F.doc(db, 'sale_payments', paidNow.id), {deleted: true, deletedAt: F.serverTimestamp()}); }
      else if (paid > 0) b.set(F.doc(F.collection(db, 'sale_payments')), {partyId: p.id, party: p.name, amount: paid, mode: val(f, 'mode'), date, note: `Bill #${no} pe`, saleId: ref.id, deleted: false, at: F.serverTimestamp()});
      await b.commit();
      toast(`✓ Bill #${no} saved · ${rs(total)}${paid < total ? ' · udhaar ' + rs(total - paid) : ''}`);
    }});
  setTimeout(SL.calc, 0);
};
SL.delSale = id => {
  const s = st.sales.find(x => x.id === id);
  confirmType(`Bill #${s.no} delete?`, `<p>${esc(s.party)} · ${rs(s.total)} · ${esc(s.date)}</p>${s.src ? '<p class="small">Maal ka OUT / dispatch rahega, ye wapas <b>"bill baaki"</b> mein aa jayega.</p>' : ''}${s.cutStock ? '<p class="small">Jo pieces ready stock se ghate the, wo <b>wapas jud jayenge</b>.</p>' : ''}<p class="small muted">Is bill pe mila paisa bhi hat jayega. Recently deleted mein jayega.</p>`, 'Delete', async () => {
    const b = F.writeBatch(db);
    if (s.src && await F.getDoc(srcRef(s.src)).then(d => d.exists()).catch(() => false)) b.update(srcRef(s.src), srcFlag(s.src, false));
    b.update(F.doc(db, 'sales', id), {deleted: true, deletedAt: F.serverTimestamp()});
    st.pays.filter(x => x.saleId === id).forEach(x => b.update(F.doc(db, 'sale_payments', x.id), {deleted: true, deletedAt: F.serverTimestamp()}));
    if (s.cutStock) (s.lines || []).filter(l => l.modelId && model(l.modelId)).forEach(l => {
      b.update(F.doc(db, 'models', l.modelId), {stock: F.increment(num(l.qty))});
      b.set(F.doc(F.collection(db, 'inv_txns')), {modelId: l.modelId, name: l.name, unit: 'pcs', qty: num(l.qty), type: 'RETURN', date: today(), note: `Bill #${s.no} delete`, by: S.role, at: F.serverTimestamp(), deleted: false});
    });
    await b.commit(); toast('🗑 Bill Recently deleted mein gaya');
  });
};
SL.printBill = id => {
  const s = st.sales.find(x => x.id === id), p = party(s.partyId), paid = st.pays.filter(x => x.saleId === id).reduce((a, x) => a + num(x.amount), 0);
  const w = window.open('', '_blank'); if (!w) { toast('Popup band hai. Browser mein popup allow karo.', true); return; }
  w.document.write(`<!doctype html><title>Bill ${s.no}</title><style>body{font:14px system-ui;margin:28px;color:#111}h1{margin:0;font-size:24px;letter-spacing:2px}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border-bottom:1px solid #ddd;padding:8px;text-align:left}.r{text-align:right}.t td{font-weight:700;border-top:2px solid #111}</style>
    <h1>BILGON</h1><div>Bill / Challan #${s.no} · ${esc(s.date)}</div><p><b>${esc(s.party)}</b>${p?.city ? '<br>' + esc(p.city) : ''}${p?.phone ? '<br>' + esc(p.phone) : ''}</p>
    <table><tr><th>Product</th><th class="r">Pcs</th><th class="r">Rate</th><th class="r">Amount</th></tr>${(s.lines || []).map(l => `<tr><td>${esc((model(l.modelId)?.name) || l.name)}</td><td class="r">${fmt(l.qty)}</td><td class="r">${rs(l.rate)}</td><td class="r">${rs(num(l.qty) * num(l.rate))}</td></tr>`).join('')}
    <tr class="t"><td colspan="3">Total</td><td class="r">${rs(s.total)}</td></tr>${paid ? `<tr><td colspan="3">Mila</td><td class="r">${rs(paid)}</td></tr><tr><td colspan="3">Baaki</td><td class="r">${rs(s.total - paid)}</td></tr>` : ''}</table>${s.note ? `<p>${esc(s.note)}</p>` : ''}<script>print()<\/script>`);
  w.document.close();
};

/* ================= PARTIES / KHATA ================= */
SL.openParty = id => { st.pid = id; renderParties(); window.scrollTo(0, 0); };
function renderParties(){
  if (S.tab !== 'sales:party') return;
  if (st.pid && party(st.pid)) return renderLedger(st.pid);
  st.pid = '';
  const rows = st.parties.map(p => partyBook(p.id)).sort((a, b) => b.due - a.due || b.sold - a.sold);
  $('#view').innerHTML = `
  <div class="bar"><h2>Parties · Khata</h2><span><button onclick="SL.payModal()">+ Paisa aaya</button> <button class="primary" onclick="SL.partyModal()">+ Nayi party</button></span></div>
  <div class="kpis"><div><b>${st.parties.length}</b><span>Parties</span></div><div><b class="${totalDue() > 0 ? 'bad' : ''}">${rs(totalDue())}</b><span>Kul udhaar (lena hai)</span></div>
    <div><b>${rows.filter(r => r.due > 0).length}</b><span>Parties pe udhaar</span></div></div>
  <div class="box">${rows.length ? `<table><tr><th>Party</th><th class="num">Kul sale</th><th class="num">Mila</th><th class="num">Baaki</th><th>Aakhri bill</th></tr>
    ${rows.map(r => `<tr onclick="SL.openParty('${r.p.id}')" style="cursor:pointer"><td><b>${esc(r.p.name)}</b>${r.p.city ? `<div class="small muted">${esc(r.p.city)}</div>` : ''}</td><td class="num">${rs(r.sold + r.open)}</td><td class="num">${rs(r.paid)}</td>
      <td class="num"><b class="${r.due > 0 ? 'bad' : ''}">${r.due < 0 ? 'Advance ' + rs(-r.due) : rs(r.due)}</b></td><td class="small">${esc(r.last || '—')}${r.last && r.due > 0 && r.last < addDays(today(), -60) ? ' <span class="pill p-bad">60+ din</span>' : ''}</td></tr>`).join('')}</table>
    <p class="small muted">Party pe click karo toh poora khata khulega.</p>` : '<div class="empty">Abhi koi party nahi. Bill banate waqt party apne aap ban jaati hai.</div>'}</div>`;
}
function renderLedger(pid){
  const B = partyBook(pid), p = B.p;
  const ev = [...B.sales.map(s => ({date: s.date, t: 's', s})), ...B.pays.map(x => ({date: x.date, t: 'p', x}))].sort((a, b) => a.date.localeCompare(b.date) || (a.t === 's' ? -1 : 1));
  let bal = B.open;
  const rows = ev.map(e => { if (e.t === 's') { bal += e.s.total; return `<tr><td>${esc(e.date)}</td><td>Bill #${e.s.no} · ${(e.s.lines || []).map(l => esc((model(l.modelId)?.name) || l.name) + ' × ' + fmt(l.qty)).join(', ')}</td><td class="num">${rs(e.s.total)}</td><td class="num"></td><td class="num">${rs(bal)}</td></tr>`; }
    bal -= num(e.x.amount); return `<tr><td>${esc(e.date)}</td><td>💵 ${esc(e.x.mode || '')}${e.x.note ? ' · ' + esc(e.x.note) : ''} <a href="#" class="small" onclick="event.preventDefault();SL.delPay('${e.x.id}')">hatao</a></td><td class="num"></td><td class="num">${rs(e.x.amount)}</td><td class="num">${rs(bal)}</td></tr>`; });
  const prods = productSum(B.sales).sort((a, b) => b.qty - a.qty);
  $('#view').innerHTML = `
  <div class="bar"><h2><a href="#" onclick="event.preventDefault();SL.openParty('')">← Parties</a> · ${esc(p.name)}</h2><span><button onclick="SL.partyModal('${pid}')">Edit</button> <button onclick="SL.payModal('${pid}')">+ Paisa aaya</button> <button class="primary" onclick="SL.saleModal();setTimeout(()=>{const e=document.querySelector('#dlgForm [name=party]');e.value=${esc(JSON.stringify(p.name))};SL.calc()},0)">+ Bill</button></span></div>
  <div class="kpis"><div><b>${rs(B.sold)}</b><span>Kul sale · ${B.sales.length} bill</span></div><div><b>${rs(B.paid)}</b><span>Paisa mila</span></div>
    <div><b class="${B.due > 0 ? 'bad' : ''}">${B.due < 0 ? rs(-B.due) : rs(B.due)}</b><span>${B.due < 0 ? 'Party ka advance' : 'Baaki (lena hai)'}</span></div></div>
  <div class="box"><h3>Khata</h3><table><tr><th>Date</th><th>Kya</th><th class="num">Bill ₹</th><th class="num">Mila ₹</th><th class="num">Baaki</th></tr>
    ${B.open ? `<tr><td>—</td><td>Purana baaki (opening)</td><td class="num">${rs(B.open)}</td><td></td><td class="num">${rs(B.open)}</td></tr>` : ''}${rows.join('') || '<tr><td colspan="5" class="muted">Koi entry nahi</td></tr>'}
    <tr class="tot"><td></td><td><b>Ab tak</b></td><td class="num"><b>${rs(B.sold + B.open)}</b></td><td class="num"><b>${rs(B.paid)}</b></td><td class="num"><b>${rs(B.due)}</b></td></tr></table></div>
  ${prods.length ? `<div class="box"><h3>Ye party kya leti hai</h3><table><tr><th>Product</th><th class="num">Pcs</th><th class="num">₹</th></tr>${prods.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${fmt(x.qty)}</td><td class="num">${rs(x.amt)}</td></tr>`).join('')}</table></div>` : ''}`;
}
SL.partyModal = id => {
  const p = id ? party(id) : null;
  openModal({title: p ? 'Edit party' : 'Nayi party',
    body: `<label>Naam<input name="nm" required value="${esc(p?.name || '')}" maxlength="80"></label>
      <div class="two"><label>Phone<input name="ph" value="${esc(p?.phone || '')}" maxlength="20"></label><label>Shehar / jagah<input name="city" value="${esc(p?.city || '')}" maxlength="60"></label></div>
      <label>Purana baaki (app se pehle ka udhaar, ₹)<input name="op" type="number" step="0.01" value="${p ? num(p.opening) || '' : ''}" placeholder="0"></label>`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim(); if (!name) return 'Naam daalo.';
      if (st.parties.some(x => x.id !== id && lc(x.name) === lc(name))) return 'Is naam ki party pehle se hai.';
      const d = {name, phone: val(f, 'ph').trim(), city: val(f, 'city').trim(), opening: r2(num(val(f, 'op')))};
      if (p) {
        const b = F.writeBatch(db); b.update(F.doc(db, 'sale_parties', id), d);
        if (p.name !== name) { st.sales.filter(s => s.partyId === id).forEach(s => b.update(F.doc(db, 'sales', s.id), {party: name})); st.pays.filter(x => x.partyId === id).forEach(x => b.update(F.doc(db, 'sale_payments', x.id), {party: name})); }
        await b.commit();
      } else await F.setDoc(F.doc(F.collection(db, 'sale_parties')), {...d, deleted: false, at: F.serverTimestamp()});
      toast('✓ Saved');
    }});
};
SL.payModal = pid => {
  if (!st.parties.length) { toast('Pehle party banao.', true); return; }
  openModal({title: '💵 Party se paisa aaya',
    body: `<label>Party<select name="p">${st.parties.map(p => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)} — baaki ${rs(partyBook(p.id).due)}</option>`).join('')}</select></label>
      <div class="two"><label>Kitna (₹)<input name="amt" type="number" min="1" step="0.01" required></label><label>Date<input name="date" type="date" value="${today()}" max="${today()}"></label></div>
      <div class="two"><label>Kaise<select name="mode">${MODES.map(m => `<option>${m}</option>`).join('')}</select></label><label>Note<input name="note" maxlength="120" placeholder="Cheque no., UPI ref…"></label></div>`,
    onSubmit: async f => {
      const amt = r2(num(val(f, 'amt'))); if (amt <= 0) return 'Rakam daalo.';
      const p = party(val(f, 'p'));
      await F.setDoc(F.doc(F.collection(db, 'sale_payments')), {partyId: p.id, party: p.name, amount: amt, mode: val(f, 'mode'), date: val(f, 'date'), note: val(f, 'note').trim(), deleted: false, at: F.serverTimestamp()});
      toast(`✓ ${rs(amt)} ${p.name} se mila · ab baaki ${rs(partyBook(p.id).due - amt)}`);
    }});
};
SL.delPay = id => {
  const x = st.pays.find(y => y.id === id);
  confirmType('Payment hatana hai?', `<p>${esc(x.party)} · ${rs(x.amount)} · ${esc(x.date)}</p>`, 'Hatao', async () => { await F.updateDoc(F.doc(db, 'sale_payments', id), {deleted: true, deletedAt: F.serverTimestamp()}); toast('🗑 Recently deleted mein gaya'); });
};

/* ================= PROFIT (andaaza) ================= */
function renderProfit(){
  if (S.tab !== 'sales:profit') return;
  const ym = st.month, rows = productSum(st.sales.filter(s => ymOf(s.date) === ym)).map(p => {
    const uc = unitCost(p.key), cost = uc === null ? null : r2(uc * p.qty);
    return {...p, uc, cost, profit: cost === null ? null : r2(p.amt - cost)};
  }).sort((a, b) => (b.profit ?? -1e12) - (a.profit ?? -1e12));
  const known = rows.filter(r => r.profit !== null), tp = r2(known.reduce((a, r) => a + r.profit, 0)), ts = r2(known.reduce((a, r) => a + r.amt, 0));
  $('#view').innerHTML = `
  <div class="bar"><h2>Munafa (andaaza) — ${monthLabel(ym)}</h2>${monthPick()}</div>
  <div class="kpis"><div><b class="${tp < 0 ? 'bad' : ''}">${rs(tp)}</b><span>Andaazan munafa</span></div><div><b>${ts ? Math.round(tp / ts * 100) : 0}%</b><span>Margin</span></div>
    <div><b>${rows.length - known.length}</b><span>Products ki lagat nahi pata</span></div></div>
  <div class="box">${rows.length ? `<table><tr><th>Product</th><th class="num">Pcs</th><th class="num">Avg rate</th><th class="num">Lagat/pc</th><th class="num">Munafa</th><th class="num">Margin</th><th></th></tr>
    ${rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td class="num">${fmt(r.qty)}</td><td class="num">${rs(r.amt / r.qty)}</td><td class="num">${r.uc === null ? '<span class="muted">?</span>' : rs(r.uc)}</td>
      <td class="num"><b class="${(r.profit ?? 0) < 0 ? 'bad' : ''}">${r.profit === null ? '—' : rs(r.profit)}</b></td><td class="num">${r.profit === null ? '' : Math.round(r.profit / r.amt * 100) + '%'}</td>
      <td><button class="sm" onclick="SL.costModal('${esc(r.key)}')">Lagat</button></td></tr>`).join('')}</table>` : '<div class="empty">Is mahine koi sale nahi.</div>'}
  <p class="small muted">Lagat = BOM ka material (stock ke last rate se) + jo "labour + baaki kharcha" tum daalo. Model ka BOM nahi hai toh poori lagat khud daalo. Ye andaaza hai, asli hisaab nahi: bijli, kiraya, transport tab tak nahi jab tak tum "baaki kharcha" mein na jodo.</p></div>`;
}
SL.costModal = key => {
  const m = key.startsWith('n:') ? null : model(key), mc = m ? matCost(m) : null, cur = st.costs[key];
  const name = m ? m.name : (productSum(st.sales).find(p => p.key === key)?.name || key.slice(2));
  openModal({title: 'Lagat — ' + name,
    body: m ? `<p class="small muted" style="margin-top:0">BOM se material: <b>${mc === null ? 'pata nahi (BOM nahi, ya kisi material ka rate nahi)' : rs(mc) + '/pc'}</b></p>
        <label>Labour + baaki kharcha (₹ per piece)<input name="x" type="number" step="0.01" min="0" value="${cur ?? ''}" placeholder="jaise thekedar rate + packing + transport"></label>
        ${mc === null ? '<p class="small muted">BOM nahi hai toh yahan poori lagat daal do.</p>' : ''}`
      : `<label>Poori lagat (₹ per piece)<input name="x" type="number" step="0.01" min="0" value="${cur ?? ''}"></label><p class="small muted">Ye product Models list mein nahi hai, isliye BOM se lagat nahi nikal sakti.</p>`,
    onSubmit: async f => {
      const v = val(f, 'x'), costs = {...st.costs};
      if (v === '') delete costs[key]; else costs[key] = r2(num(v));
      await F.setDoc(F.doc(db, 'sale_meta', 'costs'), {byKey: costs}); st.costs = costs; renderProfit(); toast('✓ Saved');
    }});
};

/* ================= section ================= */
const go = r => () => { loading(); watch(r); };
export const SECTION = {key: 'sales', label: 'Sales', icon: '💰', tabs: [
  {k: 'dash', label: 'Sale', roles: ['owner'], open: go(renderDash)},
  {k: 'list', label: 'Bills', roles: ['owner'], open: go(renderList)},
  {k: 'party', label: 'Parties · Khata', roles: ['owner'], open: go(renderParties)},
  {k: 'profit', label: 'Munafa', roles: ['owner'], open: go(renderProfit)}
]};
