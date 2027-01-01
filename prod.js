// 🏭 Production: poori factory ka (kisi ek worker ka nahi). Ye file BILGON aur Attendance app dono mein SAME hai.
// prod_orders = owner ka diya order (kya banana hai) · prod_log = kya bana (order ka, ya head ne khud likha)
export function makeProd(x){
  const {F, db, $, esc, num, fmt, S, today, openModal, val, toast, fail, bg} = x, D = {}; window.PD = D;
  const st = {orders: [], logs: [], models: [], month: today().slice(0, 7), need: 0};
  const boss = () => x.role() === 'owner', canLog = () => boss() || x.role() === 'head', mgr = () => boss() || x.role() === 'store';
  const docs = s => s.docs.map(d => ({id: d.id, ...d.data()})), alive = o => !o.deleted;
  const shift = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const minDate = () => boss() ? '' : shift(-1);                          // head: aaj ya kal
  const nm = o => (st.models.find(m => m.id === o.modelId) || {}).name || o.name;
  const isOpen = o => o.status === 'Open' && num(o.done) < num(o.qty), order = id => st.orders.find(o => o.id === id);
  const day = d => d === today() ? 'Aaj' : d === shift(-1) ? 'Kal' : d;
  const mine = l => boss() || (x.role() === 'head' && l.by === 'head' && l.date >= minDate());

  if (!document.getElementById('pdcss')) document.head.insertAdjacentHTML('beforeend', `<style id="pdcss">
    .pdk{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}.pdk div{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:10px;text-align:center}.pdk b{display:block;font-size:20px}.pdk span{font-size:12px;color:#64748b}
    .pdo{padding:12px 0;border-top:1px solid #e2e8f0}.pdo:first-of-type{border-top:0}.pdo .t{display:flex;justify-content:space-between;gap:8px;align-items:baseline}.pdo .t b{font-size:16px}
    .pdb{height:8px;border-radius:9px;background:#e2e8f0;overflow:hidden;margin:8px 0 4px}.pdb i{display:block;height:100%;background:#16a34a}
    .pda{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px}.pdp{font-size:11px;font-weight:600;padding:2px 8px;border-radius:99px;background:#e2e8f0;color:#334155;white-space:nowrap}.pdp.r{background:#fee2e2;color:#b91c1c}.pdp.g{background:#dcfce7;color:#15803d}.pdp.y{background:#fef3c7;color:#92400e}
    .pdbig{width:100%;padding:14px;font-size:16px;margin-bottom:10px}</style>`);

  D.watch = () => {
    S.unsubs.forEach(u => u()); S.unsubs = []; const got = {}, ok = k => { got[k] = 1; if (got.o && got.l && got.m) render(); };
    const from = [shift(-31), st.month + '-01'].sort()[0];
    S.unsubs.push(
      F.onSnapshot(F.collection(db, 'models'), s => { st.models = docs(s).filter(alive).sort((a, b) => String(a.name).localeCompare(String(b.name), 'en', {numeric: true})); ok('m'); }, fail),
      F.onSnapshot(F.collection(db, 'prod_orders'), s => { st.orders = docs(s).filter(alive); ok('o'); }, noRules),
      F.onSnapshot(F.query(F.collection(db, 'prod_log'), F.where('date', '>=', from)), s => { st.logs = docs(s).filter(alive).sort((a, b) => b.date.localeCompare(a.date) || (b.at?.seconds || 9e9) - (a.at?.seconds || 9e9)); ok('l'); }, noRules));
    x.onWatch && x.onWatch();
  };
  const noRules = e => { if (S.tab !== x.tab) return; if (e.code === 'permission-denied') $('#view').innerHTML = '<div class="empty bad">Production ke liye naye Firestore Rules (v18) publish karo.</div>'; else fail(e); };
  D.setMonth = v => { if (v) { st.month = v; D.watch(); } };

  function render(){
    if (S.tab !== x.tab) return;
    const open = st.orders.filter(isOpen).sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || num(a.no) - num(b.no)), old = st.orders.filter(o => !isOpen(o)).sort((a, b) => num(b.no) - num(a.no)).slice(0, 10);
    const sum = l => l.reduce((a, e) => a + num(e.qty), 0), t = sum(st.logs.filter(l => l.date === today())), mL = st.logs.filter(l => l.date.startsWith(st.month)), byM = {};
    mL.forEach(l => { const k = nm(l); byM[k] = (byM[k] || 0) + num(l.qty); });
    const recent = st.logs.filter(l => l.date >= shift(-7)), pend = mgr() ? st.logs.filter(l => !l.stocked && (l.modelId || boss())) : [];
    const card = o => { const d = num(o.done), left = Math.max(0, num(o.qty) - d), late = isOpen(o) && o.dueDate && o.dueDate < today();
      return `<div class="pdo"><div class="t"><b>${esc(nm(o))}</b><span class="small muted">#${esc(o.no)}</span></div>${o.party ? `<div class="small">🤝 <b>${esc(o.party)}</b> ke liye</div>` : ''}
        <div class="small">${o.dueDate ? `Kab tak: <b>${esc(o.dueDate)}</b> ${late ? '<span class="pdp r">Late</span>' : ''}` : ''} ${!isOpen(o) ? `<span class="pdp g">${d >= num(o.qty) ? '✓ Poora bana' : 'Band kiya'}</span>` : ''}</div>
        <div class="pdb"><i style="width:${Math.min(100, Math.round(d / (num(o.qty) || 1) * 100))}%"></i></div>
        <div class="t small"><span>Bane <b>${fmt(d)}</b> / ${fmt(o.qty)}</span>${isOpen(o) ? `<b>${fmt(left)} baaki</b>` : ''}</div>${o.note ? `<div class="small muted">📝 ${esc(o.note)}</div>` : ''}
        <div class="pda">${isOpen(o) && canLog() ? `<button class="primary" onclick="PD.log('${o.id}')">✍ Kitne bane, likho</button>` : ''}${boss() ? (o.status === 'Open' ? `<button class="sm" onclick="PD.orderModal('${o.id}')">Edit</button>${isOpen(o) ? `<button class="sm" onclick="PD.status('${o.id}','Done')">Band karo</button>` : ''}` : `<button class="sm" onclick="PD.status('${o.id}','Open')">Dobara kholo</button>`) + `<button class="sm danger" onclick="PD.delOrder('${o.id}')">Delete</button>` : ''}</div></div>`; };
    const entry = l => { const o = l.orderId && order(l.orderId);
      return `<div class="pdo"><div class="t"><b>${esc(nm(l))}</b><b>${fmt(l.qty)} pcs</b></div>
        <div class="small muted">${esc(day(l.date))} · ${l.orderId ? 'Order #' + esc(o ? o.no : '—') + (o?.party ? ' · 🤝 ' + esc(o.party) : '') : 'Khud likha'} · ${l.by === 'head' ? 'Head' : 'Owner'}${l.note ? ' · 📝 ' + esc(l.note) : ''}</div>
        <div class="pda">${l.stocked ? '<span class="pdp g">✓ Final Goods mein</span>' : `${mgr() && (l.modelId || boss()) && x.join ? `<button class="sm okb" onclick="PD.join('${l.id}')">✅ Final Goods mein daalo</button>` : `<span class="pdp y">${l.modelId ? 'Final Goods mein jaana baaki' : 'Models list mein nahi'}</span>`}${mine(l) ? `<button class="sm" onclick="PD.edit('${l.id}')">Edit</button><button class="sm danger" onclick="PD.del('${l.id}')">Delete</button>` : ''}`}</div></div>`; };
    $('#view').innerHTML = `
    <div class="bar"><h2>🏭 Production</h2>${boss() ? '<button class="primary" onclick="PD.orderModal()">+ Order do</button>' : ''}</div>
    <div class="pdk"><div><b>${fmt(t)}</b><span>Aaj bane</span></div><div><b>${fmt(sum(mL))}</b><span>Is mahine bane</span></div><div><b>${fmt(open.reduce((a, o) => a + num(o.qty) - num(o.done), 0))}</b><span>Order mein baaki</span></div></div>
    <div class="box"><h3>📋 Kya banana hai (${open.length})</h3>${open.map(card).join('') || `<div class="empty">Abhi koi order nahi.${boss() ? ' "+ Order do" dabao, head ko dikh jayega.' : ''}</div>`}</div>
    ${canLog() ? '<button class="pdbig" onclick="PD.log()">✍ Bina order ke production likho</button>' : ''}
    ${pend.length && x.join ? `<div class="box" style="background:#fffbeb"><h3>✅ Final Goods mein daalna baaki (${pend.length})</h3>${pend.slice(0, 30).map(entry).join('')}</div>` : ''}
    <div class="box"><h3>Pichhle 7 din mein bana</h3>${recent.filter(l => !(x.join && pend.includes(l))).map(entry).join('') || '<div class="empty">Koi entry nahi.</div>'}</div>
    ${mgr() ? `<div class="box"><div class="bar"><h3>📊 Mahine ka total</h3><input type="month" value="${st.month}" max="${today().slice(0, 7)}" onchange="PD.setMonth(this.value)" style="width:auto"></div>${Object.keys(byM).length ? `<table>${Object.entries(byM).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num"><b>${fmt(v)}</b> pcs</td></tr>`).join('')}<tr class="tot"><td><b>Total</b></td><td class="num"><b>${fmt(sum(mL))}</b> pcs</td></tr></table>` : '<div class="empty">Is mahine kuch nahi bana.</div>'}</div>` : ''}
    ${old.length ? `<div class="box"><h3>Poore / band order</h3>${old.map(card).join('')}</div>` : ''}`;
  }

  /* ---- product chunna: Models list se, ya naam likh ke ---- */
  const pick = o => { const a = st.models.filter(m => m.active !== false || m.id === o?.modelId), typed = o && !o.modelId;
    return `<label>Kaunsa product<select name="m" onchange="this.form.elements.nm.closest('label').hidden=this.value!=='~'"><option value="">— Chuno —</option>${a.map(m => `<option value="${esc(m.id)}" ${o?.modelId === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}<option value="~" ${typed ? 'selected' : ''}>Aur kuch (naam likho)</option></select></label>
      <label ${typed ? '' : 'hidden'}>Naam<input name="nm" maxlength="80" value="${esc(typed ? o.name : '')}"></label>`; };
  /* ---- kis party ke liye: purani parties ki list (bill aur order wale naam), ya naya naam ---- */
  const low = s => String(s || '').trim().toLowerCase(); let known = null, names = [];
  const pOpts = cur => `<option value="">Stock ke liye (koi party nahi)</option>${[...new Set([...(cur && cur !== '~' ? [cur] : []), ...names])].map(n => `<option value="${esc(n)}" ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="~" ${cur === '~' ? 'selected' : ''}>➕ Nayi party (naam likho)</option>`;
  const partyPick = o => `<label>Kis party ke liye<select name="pt" id="pdPt" onchange="const n=this.form.elements.ptn;n.closest('label').hidden=this.value!=='~';if(this.value==='~')n.focus()">${pOpts(o?.party || '')}</select></label><label hidden>Nayi party ka naam<input name="ptn" maxlength="80" autocomplete="off"></label>`;
  const loadParties = async () => {
    const get = c => F.getDocs(F.collection(db, c)).then(s => docs(s).filter(alive)).catch(() => null), [P, C] = await Promise.all([get('sale_parties'), get('inv_orders')]), seen = {};
    known = P && P.map(p => p.name); [...(known || []), ...(C || []).map(c => c.customer), ...st.orders.map(o => o.party)].forEach(n => { n = String(n || '').trim(); if (n && !seen[low(n)]) seen[low(n)] = n; });
    names = Object.values(seen).sort((a, b) => a.localeCompare(b, 'en', {numeric: true})); const el = document.getElementById('pdPt'); if (el) el.innerHTML = pOpts(el.value);
  };
  const partyIn = f => { const v = val(f, 'pt'); if (v !== '~') return v; const n = val(f, 'ptn').trim().slice(0, 80); return n ? names.find(k => low(k) === low(n)) || n : null; };
  const picked = f => { const v = val(f, 'm'); if (!v) return 'Kya bana, chuno.'; if (v !== '~') return {modelId: v, name: st.models.find(m => m.id === v).name.slice(0, 80)}; const n = val(f, 'nm').trim().slice(0, 80); return n ? {modelId: '', name: n} : 'Naam likho.'; };
  const qtyIn = f => { const q = Number(val(f, 'qty')); return Number.isInteger(q) && q > 0 && q <= 1000000 ? q : 0; };

  /* ---- order (owner) ---- */
  const nextNo = () => Math.max(0, ...st.orders.map(o => num(o.no))) + 1;
  D.orderModal = id => {
    const o = id ? order(id) : null;
    openModal({title: o ? 'Order #' + o.no : '📋 Head ko order do', ok: o ? 'Save' : 'Bhejo',
      body: `${o && num(o.done) ? `<p style="margin-top:0"><b>${esc(nm(o))}</b> · ${fmt(o.done)} ban chuke</p>` : pick(o)}${partyPick(o)}<div class="two"><label>Kitne pieces<input name="qty" type="number" min="1" step="1" inputmode="numeric" required value="${o ? num(o.qty) : ''}"></label><label>Kab tak<input name="due" type="date" value="${esc(o?.dueDate || '')}"></label></div><label>Note<input name="note" maxlength="200" value="${esc(o?.note || '')}" placeholder="optional"></label>`,
      onSubmit: async f => {
        const p = o && num(o.done) ? {modelId: o.modelId, name: o.name} : picked(f); if (typeof p === 'string') return p; const party = partyIn(f); if (party === null) return 'Nayi party ka naam likho.'; const q = qtyIn(f); if (!q) return 'Kitne pieces, likho.';
        const d = {...p, party, qty: q, dueDate: val(f, 'due'), note: val(f, 'note').trim().slice(0, 200)};
        if (o) await F.updateDoc(F.doc(db, 'prod_orders', o.id), d); else await F.setDoc(F.doc(F.collection(db, 'prod_orders')), {...d, no: nextNo(), done: 0, status: 'Open', date: today(), deleted: false, at: F.serverTimestamp()});
        if (party && known && !known.some(k => low(k) === low(party))) await F.setDoc(F.doc(F.collection(db, 'sale_parties')), {name: party, phone: '', city: '', opening: 0, deleted: false, at: F.serverTimestamp()});   // nayi party Sales mein bhi
        toast(o ? '✓ Saved' : '✓ Head ki screen pe aa gaya');
      }});
    loadParties();
  };
  D.status = async (id, status) => { try { await F.updateDoc(F.doc(db, 'prod_orders', id), {status}); } catch (e) { toast(e.message, true); } };
  D.delOrder = id => openModal({title: 'Order delete?', ok: 'Delete', danger: true, body: `<p>Order #${esc(order(id).no)} · ${esc(nm(order(id)))}. Iski likhi hui production rahegi. Recently deleted se wapas aa sakta hai.</p>`,
    onSubmit: async () => { await F.updateDoc(F.doc(db, 'prod_orders', id), {deleted: true, deletedAt: F.serverTimestamp()}); toast('🗑 Recently deleted mein gaya'); }});

  /* ---- kitne bane (head / owner). Net na ho tab bhi likha jata hai, baad mein sync ---- */
  const bump = (b, oid, n) => { if (oid && n && order(oid)) b.update(F.doc(db, 'prod_orders', oid), {done: F.increment(n)}); };
  D.log = oid => {
    const o = oid ? order(oid) : null, left = o ? num(o.qty) - num(o.done) : 0;
    openModal({title: o ? '✍ ' + nm(o) : '✍ Production likho',
      body: `${o ? `<p style="margin-top:0">Order #${esc(o.no)}${o.party ? ' · 🤝 ' + esc(o.party) : ''} · <b>${fmt(left)}</b> baaki</p>` : pick(null)}<div class="two"><label>Kitne bane<input name="qty" type="number" min="1" step="1" inputmode="numeric" required></label><label>Kis din<input name="date" type="date" value="${today()}" ${minDate() ? `min="${minDate()}"` : ''} max="${today()}" required></label></div><label>Note<input name="note" maxlength="200" placeholder="optional"></label>`,
      onSubmit: async f => {
        const p = o ? {modelId: o.modelId || '', name: o.name} : picked(f); if (typeof p === 'string') return p; const q = qtyIn(f); if (!q) return 'Kitne bane, likho.';
        const date = val(f, 'date'); if (!date || date > today() || date < minDate()) return boss() ? 'Date sahi karo.' : 'Sirf aaj ya kal ki date chalegi.';
        const b = F.writeBatch(db); b.set(F.doc(F.collection(db, 'prod_log')), {...p, date, qty: q, orderId: oid || '', note: val(f, 'note').trim().slice(0, 200), by: boss() ? 'owner' : 'head', stocked: false, deleted: false, at: F.serverTimestamp()}); bump(b, oid, q);
        bg(b.commit()); toast(o && q >= left ? `✓ Order #${o.no} poora ho gaya` : `✓ ${fmt(q)} pcs likh diye`);
      }});
  };
  D.edit = id => {
    const l = st.logs.find(e => e.id === id);
    openModal({title: 'Edit — ' + nm(l), body: `<div class="two"><label>Kitne bane<input name="qty" type="number" min="1" step="1" inputmode="numeric" required value="${num(l.qty)}"></label><label>Kis din<input name="date" type="date" value="${esc(l.date)}" ${minDate() ? `min="${minDate()}"` : ''} max="${today()}" required></label></div><label>Note<input name="note" maxlength="200" value="${esc(l.note || '')}"></label>`,
      onSubmit: async f => { const q = qtyIn(f), date = val(f, 'date'); if (!q) return 'Kitne bane, likho.'; if (!date || date > today() || date < minDate()) return 'Date sahi karo.';
        const b = F.writeBatch(db); b.update(F.doc(db, 'prod_log', id), {qty: q, date, note: val(f, 'note').trim().slice(0, 200)}); bump(b, l.orderId, q - num(l.qty)); bg(b.commit()); toast('✓ Saved'); }});
  };
  D.del = id => { const l = st.logs.find(e => e.id === id);
    openModal({title: 'Entry delete?', ok: 'Delete', danger: true, body: `<p>${esc(nm(l))} · <b>${fmt(l.qty)} pcs</b> · ${esc(l.date)}</p>`,
      onSubmit: async () => { const b = F.writeBatch(db); b.update(F.doc(db, 'prod_log', id), {deleted: true, deletedAt: F.serverTimestamp()}); bump(b, l.orderId, -num(l.qty)); bg(b.commit()); toast('🗑 Delete ho gaya'); }}); };
  D.join = id => x.join(st.logs.find(e => e.id === id));
  return D;
}
