// BILGON — 🧹 Purana data hatao (sirf owner): chune hue mahine se pehle ki entries hamesha ke liye hatao, par kisi ka baaki paisa ya stock na badle.
// Har batch mein "entries delete" aur "baaki aage le jao" ek saath hota hai: beech mein net chala jaye toh bhi hisaab sahi rehta hai.
import { F, db, $, esc, num, r2, fmt, rs, today, pad, monthLabel, alive, docs, toast, fail, S, confirmType } from './core.js';
import { watchTh, thekAll, earn, ratesReady } from './thekedar.js';
import { summary, loadSettings } from './attendance.js';
import { loadXLSX } from './inventory.js';

const CL = {}; window.CL = CL;
const thisYm = () => today().slice(0, 7);
const back = n => { let [y, m] = thisYm().split('-').map(Number); m -= n; while (m < 1) { m += 12; y--; } return y + '-' + pad(m); };
const prevYm = ym => { let [y, m] = ym.split('-').map(Number); if (--m < 1) { m = 12; y--; } return y + '-' + pad(m); };
const st = {ym: '', on: {}, plan: null, saved: '', busy: false, ready: false};
const dayBefore = ym => { const p = prevYm(ym), [y, m] = p.split('-').map(Number); return p + '-' + pad(new Date(y, m, 0).getDate()); };

/* ---------- kya-kya hatega (purani entries padh ke plan) ---------- */
async function scan(ym){
  const cut = ym + '-01';
  const old = async (col, f = 'date', v = cut) => docs(await F.getDocs(F.query(F.collection(db, col), F.where(f, '<', v)))).filter(x => x[f]);
  const all = async col => docs(await F.getDocs(F.collection(db, col)));
  await loadSettings();
  const [att, adv, sal, log, workers, pay, work, thPay, jobs, tx, sups, ent, sPay, pos, parties, sales, got, ords, plog, pord] = await Promise.all([
    old('attendance'), old('advances'), old('sal_paid', 'ym', ym), old('att_log'), all('workers'), all('pay'), old('th_work'), old('th_payments'), all('th_jobs'), old('inv_txns'),
    all('suppliers'), old('sp_entries'), old('sp_payments'), all('sp_pos'), all('sale_parties'), old('sales'), old('sale_payments'), old('inv_orders', 'dispatchDate'), old('prod_log').catch(() => []), old('prod_orders').catch(() => [])]);
  const P = {}, D = (col, x, roll) => ({col, id: x.id, x, roll});

  // workers
  const pm = Object.fromEntries(pay.map(p => [p.id, p])), W = workers.map(w => ({...w, ...(pm[w.id] || {}), id: w.id})), unpaid = {};
  [...new Set(att.map(a => a.date.slice(0, 7)))].forEach(m => {
    const d = {att: att.filter(a => a.date.startsWith(m)), advances: adv.filter(a => a.date.startsWith(m))};
    W.forEach(w => { const l = Math.round(summary(w, d, m).net) - num(sal.find(s => s.ym === m && s.workerId === w.id)?.amount); if (l > 0) unpaid[m] = (unpaid[m] || 0) + l; });
  });
  const um = Object.keys(unpaid).sort();
  P.work = {icon: '🕒', label: 'Workers: hazri, advance, salary', docs: [...att.map(x => D('attendance', x)), ...adv.map(x => D('advances', x)), ...sal.map(x => D('sal_paid', x)), ...log.map(x => D('att_log', x))],
    info: `${fmt(att.length)} hazri · ${fmt(adv.length)} advance · ${fmt(sal.length)} salary · ${fmt(log.length)} badlav`,
    warn: um.length ? `In mahino mein ${rs(um.reduce((a, m) => a + unpaid[m], 0))} salary "Diya" nahi likhi: ${um.map(monthLabel).slice(0, 6).join(', ')}${um.length > 6 ? '…' : ''}. De chuke ho toh theek hai. Nahi di toh pehle likh lo, hatne ke baad ye hisaab nahi bachega.` : ''};

  // thekedar: kamai − diya "purana baaki" mein jud jata hai
  const T = Object.fromEntries(thekAll().map(t => [t.id, t])), J = Object.fromEntries(jobs.map(j => [j.id, j])), keepJob = id => J[id] && alive(J[id]) && (J[id].status === 'Open' || String(J[id].issueDate) >= cut);
  let noRate = 0; const thD = [], thB = {};
  const rollT = (x, v) => { if (!alive(x) || !T[x.thekedarId]) return undefined; thB[x.thekedarId] = (thB[x.thekedarId] || 0) + v; return {k: 'th', id: x.thekedarId, v}; };
  const thOk = x => !T[x.thekedarId] || alive(T[x.thekedarId]);      // "Recently deleted" wale thekedar ka hisaab chhodo
  work.filter(x => thOk(x) && !keepJob(x.jobId)).forEach(x => { if (!alive(x) || !T[x.thekedarId]) return thD.push(D('th_work', x)); const e = earn(x); if (e === null) { noRate += num(x.qty); return; } thD.push(D('th_work', x, rollT(x, e))); });
  thPay.filter(thOk).forEach(x => thD.push(D('th_payments', x, rollT(x, -num(x.amount)))));
  jobs.filter(j => j.status !== 'Open' && j.issueDate && j.issueDate < cut).forEach(x => thD.push(D('th_jobs', x)));
  const cnt = (a, c) => fmt(a.filter(d => d.col === c).length), bal = (o, nm) => Object.keys(o).map(k => [nm(k), r2(o[k])]).filter(x => x[1]).map(([n, v]) => `${n}: ${v < 0 ? 'advance ' : ''}${rs(Math.abs(v))}`);
  P.thek = {icon: '👷', label: 'Thekedar: kaam ki entry, advance, payment', docs: thD, roll: bal(thB, k => T[k].name), needRates: true,
    info: `${cnt(thD, 'th_work')} entry · ${cnt(thD, 'th_payments')} payment · ${cnt(thD, 'th_jobs')} poora kaam`, warn: noRate ? `${fmt(noRate)} pieces ka rate nahi laga, wo entries nahi hatengi. Pehle 🛠 Products mein rate daalo.` : ''};

  // stock history
  P.stock = {icon: '📦', label: 'Stock ki purani history (IN / OUT / Kharab / Produce)', docs: tx.filter(x => !x.needBill).map(x => D('inv_txns', x)), info: `${fmt(tx.length)} entry`, note: 'Abhi ka stock aur ready pieces bilkul nahi badlenge, sirf purana record hatega.'};
  P.order = {icon: '🚚', label: 'Customer orders jo dispatch ho gaye', docs: ords.filter(o => o.status === 'Dispatched' && o.billed !== false).map(x => D('inv_orders', x)), note: 'Pending orders aur jinka bill baaki hai, wo nahi hatenge.'};
  P.order.info = `${fmt(P.order.docs.length)} order`;

  const po2 = pord.filter(o => !alive(o) || o.status !== 'Open' || num(o.done) >= num(o.qty)), pl2 = plog.filter(l => !alive(l) || l.stocked), nj = plog.length - pl2.length;
  P.prod = {icon: '🏭', label: 'Production: bana hua maal aur poore order', docs: [...pl2.map(x => D('prod_log', x)), ...po2.map(x => D('prod_orders', x))], info: `${fmt(pl2.length)} entry · ${fmt(po2.length)} order`, note: 'Stock aur ready pieces nahi badlenge.', warn: nj ? `${nj} entry Final Goods mein nahi gayi, wo nahi hategi.` : ''};

  // supplier: maal − payment ek "Purana baaki" line ban jata hai
  const SU = Object.fromEntries(sups.map(s => [s.id, s])), sOk = x => !SU[x.supplierId] || alive(SU[x.supplierId]), posOut = pos.filter(p => p.date < cut && (!alive(p) || !['Open', 'Dispatched'].includes(p.status))), out = new Set(posOut.map(p => p.id)), PO = new Set(pos.filter(alive).map(p => p.id));
  const sD = [], sB = {}, rollS = (x, v) => { if (!alive(x) || !SU[x.supplierId]) return undefined; sB[x.supplierId] = (sB[x.supplierId] || 0) + v; return {k: 'sup', id: x.supplierId, v, s: SU[x.supplierId]}; };
  const eOut = ent.filter(x => !x.carry && sOk(x) && (!alive(x) || (x.verified && (!x.poId || !PO.has(x.poId) || out.has(x.poId)))));
  eOut.forEach(x => sD.push(D('sp_entries', x, rollS(x, r2(num(x.okQty ?? x.qty) * num(x.rate))))));
  sPay.filter(sOk).forEach(x => sD.push(D('sp_payments', x, rollS(x, -num(x.amount)))));
  posOut.forEach(x => sD.push(D('sp_pos', x)));
  const pend = ent.filter(x => alive(x) && !x.verified).length;
  P.sup = {icon: '🏭', label: 'Supplier: maal, payment, PO', docs: sD, roll: bal(sB, k => SU[k].name), info: `${cnt(sD, 'sp_entries')} maal · ${cnt(sD, 'sp_payments')} payment · ${cnt(sD, 'sp_pos')} PO`, warn: pend ? `${pend} entry pe "Maal mila" nahi hua, wo nahi hategi.` : ''};

  // sales: bill − mila hua paisa party ke "purana baaki" mein
  const PA = Object.fromEntries(parties.map(p => [p.id, p])), pOk = x => !PA[x.partyId] || alive(PA[x.partyId]), aD = [], aB = {};
  const rollP = (x, v) => { if (!alive(x) || !PA[x.partyId]) return undefined; aB[x.partyId] = (aB[x.partyId] || 0) + v; return {k: 'party', id: x.partyId, v}; };
  sales.filter(pOk).forEach(x => aD.push(D('sales', x, rollP(x, r2((x.lines || []).reduce((a, l) => a + num(l.qty) * num(l.rate), 0))))));
  got.filter(pOk).forEach(x => aD.push(D('sale_payments', x, rollP(x, -num(x.amount)))));
  P.sale = {icon: '💰', label: 'Sales: bill aur party se mila paisa', docs: aD, roll: bal(aB, k => PA[k].name), lastNo: Math.max(0, ...sales.map(s => num(s.no))),
    info: `${cnt(aD, 'sales')} bill · ${cnt(aD, 'sale_payments')} payment`, note: 'GST / income tax ke liye purane bill rakhne padte hain. CA se pooch ke hi hatao, aur Excel zaroor sambhal lo.'};
  return P;
}

/* ---------- screen ---------- */
function open(){
  $('#view').innerHTML = '<div class="empty">Load ho raha hai…</div>'; st.ready = false; st.plan = null; st.on = {}; st.saved = ''; if (!st.ym) st.ym = back(3);
  watchTh(() => { if (!st.ready) { st.ready = true; load(); } else if (st.plan && !st.busy) draw(); });
}
async function load(){
  const ym = st.ym; st.plan = null; st.saved = ''; draw();
  try { const p = await scan(ym); if (st.ym !== ym || S.tab !== 'trash:clean') return; st.plan = p; draw(); }
  catch (e) { if (S.tab === 'trash:clean') fail(e); }
}
CL.set = ym => { if (!ym || st.busy) return; if (ym > thisYm()) ym = thisYm(); st.ym = ym; load(); };
CL.tick = (k, v) => { st.on[k] = v; st.saved = ''; draw(); };
const picked = () => Object.keys(st.plan || {}).filter(k => st.on[k] && st.plan[k].docs.length);
const sig = () => st.ym + '|' + picked().join();
function draw(){
  if (S.tab !== 'trash:clean') return;
  const P = st.plan, pk = picked(), n = pk.reduce((a, k) => a + P[k].docs.length, 0), okB = st.saved === sig();
  $('#view').innerHTML = `
  <div class="bar"><h2>🧹 Purana data hatao</h2></div>
  <div class="box"><h3>1. Kitna purana hatana hai?</h3>
    <div class="fchips">${[[3, '3 mahine'], [6, '6 mahine'], [12, '1 saal']].map(([m, l]) => `<button class="fchip ${st.ym === back(m) ? 'on' : ''}" onclick="CL.set('${back(m)}')">${l} se purana</button>`).join('')}</div>
    <label>Ya khud chuno: is mahine se pehle ka sab<input type="month" value="${st.ym}" max="${thisYm()}" onchange="CL.set(this.value)"></label>
    <p style="margin:0"><b>${monthLabel(prevYm(st.ym))} tak ka hatega.</b> ${monthLabel(st.ym)} aur uske baad ka sab rahega.</p></div>
  <div class="box"><h3>2. Kya-kya hatana hai?</h3>${!P ? '<div class="empty">Purani entries gin rahe hain…</div>' : Object.keys(P).map(k => { const c = P[k], z = !c.docs.length, bl = c.needRates && !ratesReady();
    return `<label class="clr ${z || bl ? 'off' : ''}"><input type="checkbox" ${st.on[k] && !z && !bl ? 'checked' : ''} ${z || bl ? 'disabled' : ''} onchange="CL.tick('${k}',this.checked)"><div><b>${c.icon} ${c.label}</b>
      <div class="small muted">${z ? 'Itna purana kuch nahi hai' : c.info}</div>
      ${bl ? '<div class="small bad">Iske liye pehle Firestore Rules v17 publish karo.</div>' : ''}
      ${!z && c.roll && c.roll.length ? `<div class="small ok">Baaki bana rahega → ${c.roll.slice(0, 6).map(esc).join(' · ')}${c.roll.length > 6 ? ' · …' : ''}</div>` : ''}
      ${!z && c.note ? `<div class="small muted">${c.note}</div>` : ''}${c.warn ? `<div class="small bad">⚠ ${esc(c.warn)}</div>` : ''}</div></label>`; }).join('')}</div>
  <div class="box"><h3>3. Pehle Excel, phir delete</h3>
    <p class="small muted" style="margin-top:0">Hatne ke baad ye entries <b>wapas nahi aayengi</b>, Recently deleted mein bhi nahi. Isliye pehle Excel nikaal ke sambhal lo.</p>
    <button class="wide ${okB ? '' : 'primary'}" ${n ? '' : 'disabled'} onclick="CL.backup()">${okB ? '✓ Excel nikal gayi (dobara nikalo)' : '⬇ Excel download karo'}</button>
    <button class="wide danger" style="margin-top:8px" ${n && okB ? '' : 'disabled'} onclick="CL.go()">🧹 ${n ? fmt(n) + ' entries hamesha ke liye hatao' : 'Upar se kuch chuno'}</button></div>`;
}
const SHEET = {attendance: 'Hazri', advances: 'Worker advance', sal_paid: 'Salary di', att_log: 'Hazri badlav', th_work: 'Thekedar kaam', th_payments: 'Thekedar payment', th_jobs: 'Thekedar order', inv_txns: 'Stock history', inv_orders: 'Orders', sp_entries: 'Supplier maal', sp_payments: 'Supplier payment', sp_pos: 'PO', prod_log: 'Production', prod_orders: 'Production order', sales: 'Bills', sale_payments: 'Party payment'};
CL.backup = async () => {
  try {
    const X = await loadXLSX(), wb = X.utils.book_new(), by = {}, names = {};
    const [w, s] = await Promise.all([F.getDocs(F.collection(db, 'workers')), F.getDocs(F.collection(db, 'suppliers'))]);
    docs(w).forEach(x => names[x.id] = x.name); docs(s).forEach(x => names[x.id] = x.name); thekAll().forEach(x => names[x.id] = x.name);
    picked().forEach(k => st.plan[k].docs.forEach(d => (by[d.col] = by[d.col] || []).push(d)));
    const cell = v => v === null || v === undefined ? '' : v.toDate ? v.toDate().toLocaleString('en-IN') : typeof v === 'object' ? JSON.stringify(v) : v;
    for (const col in by) {
      const rows = by[col].sort((a, b) => String(a.x.date || a.x.ym || '').localeCompare(String(b.x.date || b.x.ym || ''))).map(d => { const o = {}, x = d.x, who = names[x.workerId || x.thekedarId || x.supplierId]; if (who) o.naam = who; if (col === 'th_work' && d.roll) o.kamai = d.roll.v;
        Object.keys(x).sort((a, b) => (b === 'date') - (a === 'date')).forEach(f => o[f] = cell(x[f])); return o; });
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), SHEET[col]);
    }
    X.writeFile(wb, `BILGON purana data ${monthLabel(prevYm(st.ym))} tak.xlsx`); st.saved = sig(); draw(); toast('✓ Excel download hui. Khol ke dekh lo ki sahi hai.');
  } catch (e) { toast(e.message, true); }
};
CL.go = () => {
  const pk = picked(); if (!pk.length || st.saved !== sig()) return;
  confirmType('Purana data hamesha ke liye hatao?', `<p><b>${monthLabel(prevYm(st.ym))}</b> tak ka hatega:</p><ul>${pk.map(k => `<li>${st.plan[k].icon} ${st.plan[k].label}: <b>${fmt(st.plan[k].docs.length)}</b></li>`).join('')}</ul><p class="bad">⚠️ Ye wapas nahi aayega. Excel khol ke dekh li?</p>`, 'Hamesha ke liye hatao', async () => {
    if (!navigator.onLine) throw new Error('Iske liye internet chahiye.');
    if (st.busy) return; st.busy = true;
    try {
      const fresh = await scan(st.ym);                                            // beech mein kuch badla ho toh taaza hisaab
      if (pk.some(k => fresh[k].docs.length !== st.plan[k].docs.length)) { st.plan = fresh; st.saved = ''; throw new Error('Beech mein kuch entries badli hain. Excel dobara nikaal ke phir hatao.'); }
      let done = 0, logFail = false; const total = pk.reduce((a, k) => a + fresh[k].docs.length, 0), btn = $('#dlgOk');
      for (const k of pk) {
        if (k === 'sale' && fresh.sale.lastNo) await F.runTransaction(db, async t => { const r = F.doc(db, 'sale_meta', 'seq'), d = await t.get(r); t.set(r, {no: Math.max(fresh.sale.lastNo, num(d.exists() && d.data().no))}); });   // bill no. dobara 1 se shuru na ho
        const main = fresh[k].docs.filter(d => d.col !== 'att_log').sort((a, b) => (a.roll?.id || '').localeCompare(b.roll?.id || '')), logs = fresh[k].docs.filter(d => d.col === 'att_log');
        for (const part of [main, logs]) for (let i = 0; i < part.length; i += 350) {
          const b = F.writeBatch(db), R = {}, sl = part.slice(i, i + 350);
          sl.forEach(d => { b.delete(F.doc(db, d.col, d.id)); if (d.roll) { const q = R[d.roll.k + d.roll.id] = R[d.roll.k + d.roll.id] || {...d.roll, v: 0}; q.v += d.roll.v; } });
          Object.values(R).forEach(q => { const v = F.increment(r2(q.v));
            if (q.k === 'th') b.set(F.doc(db, 'th_rates', q.id), {opening: v}, {merge: true});
            else if (q.k === 'party') b.update(F.doc(db, 'sale_parties', q.id), {opening: v});
            else b.set(F.doc(db, 'sp_entries', 'carry_' + q.id), {carry: true, supplierId: q.id, loginEmail: q.s.loginEmail || '', poId: '', date: dayBefore(st.ym), billNo: '', productId: '', productName: 'Purana baaki (pichhla hisaab)', unit: '', qty: 1, okQty: 1, rejQty: 0, rate: v, note: '', by: 'owner', verified: true, deleted: false}, {merge: true}); });
          try { await b.commit(); } catch (e) { if (part === logs && e.code === 'permission-denied') { logFail = true; break; } throw e; }
          done += sl.length; if (btn) btn.textContent = `${fmt(done)} / ${fmt(total)}…`;
        }
      }
      toast(`✓ ${fmt(done)} purani entries hat gayi${logFail ? '. "Badlav" record nahi hata: Rules v17 publish karo.' : ''}`);
      setTimeout(() => location.reload(), logFail ? 5000 : 1800);                  // saare hisaab taaza load ho
    } catch (e) { draw(); throw e; } finally { st.busy = false; }
  });
};
export const CLEAN_TAB = {k: 'clean', label: '🧹 Purana data hatao', roles: ['owner'], open};
