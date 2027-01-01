// BILGON — Home: aaj kya dekhna zaroori hai (alerts) + company settings
import { F, db, $, esc, num, r2, fmt, rs, today, addDays, daysBetween, alive, docs, loading, fail, S, isOwner, isMgr, openModal, val, toast, toEmail, CONFIG } from './core.js';

const H = {}; window.H = H;
const get = async col => docs(await F.getDocs(F.collection(db, col))).filter(alive);

async function load(){
  loading();
  try {
    const own = isMgr();
    const [items, models, jobs, theks] = await Promise.all([get('inv_items'), get('models'), get('th_jobs'), get('thekedars')]);
    const [orders, entries, pos, sups, spPays] = own ? await Promise.all([get('inv_orders'), get('sp_entries'), get('sp_pos'), get('suppliers'), get('sp_payments')]) : [[], [], [], [], []];
    const made = own ? await F.getDocs(F.query(F.collection(db, 'prod_log'), F.where('stocked', '==', false))).then(s => docs(s).filter(x => alive(x) && (x.modelId || isOwner()))).catch(() => []) : [];
    const outs = isOwner() ? await F.getDocs(F.query(F.collection(db, 'inv_txns'), F.where('needBill', '==', true))).then(s => docs(s).filter(alive)).catch(() => []) : [];
    render({outs, made, items, models, jobs, theks, orders, entries, pos, sups, spPays});
  } catch (e) { fail(e); }
}
function render(d){
  if (S.tab !== 'home:today') return;
  const own = isMgr(), boss = isOwner(), T = today(), A = [];
  const tname = id => (d.theks.find(t => t.id === id) || {}).name || '';
  const sname = id => (d.sups.find(s => s.id === id) || {}).name || '';
  const add = (lvl, ic, title, sub, go) => A.push({lvl, ic, title, sub, go});

  // stock
  const low = d.items.filter(i => num(i.stock) <= 0 || (num(i.min) > 0 && num(i.stock) <= num(i.min)));
  const out = low.filter(i => num(i.stock) <= 0);
  if (out.length) add('r', '🚫', `${out.length} material khatam`, out.slice(0, 4).map(i => i.name).join(', '), own ? 'inv:reorder' : 'inv:stock');
  if (low.length - out.length > 0) add('y', '🛒', `${low.length - out.length} material reorder level pe`, 'Kharidne ki list dekho', own ? 'inv:reorder' : 'inv:stock');

  // thekedar
  const open = d.jobs.filter(j => j.status === 'Open');
  const late = open.filter(j => j.dueDate && j.dueDate < T);
  if (late.length) add('r', '⏰', `${late.length} thekedar ka kaam late`, late.slice(0, 3).map(j => `#${j.no} ${tname(j.thekedarId)} (${daysBetween(j.dueDate, T)} din)`).join(', '), 'th:jobs');
  const dueSoon = open.filter(j => j.dueDate && j.dueDate >= T && j.dueDate <= addDays(T, 2));
  if (dueSoon.length) add('y', '📅', `${dueSoon.length} kaam 2 din mein due`, dueSoon.slice(0, 3).map(j => `#${j.no} ${tname(j.thekedarId)}`).join(', '), 'th:jobs');
  const fin = d.jobs.filter(j => j.status === 'Done' && j.doneAt?.toDate && (Date.now() - j.doneAt.toDate().getTime()) < 2 * 86400000);
  if (fin.length) add('g', '✅', `${fin.length} kaam thekedar ne poora bataya`, fin.slice(0, 3).map(j => `#${j.no} ${tname(j.thekedarId)}`).join(', '), 'th:jobs');
  if (own) {
    if (d.made.length) add('y', '🏭', `${d.made.length} production entry Final Goods mein daalni baaki`, fmt(d.made.reduce((s, l) => s + num(l.qty), 0)) + ' pieces head ne likhe', 'prod:all');
    // suppliers
    const pend = d.entries.filter(e => !e.verified);
    if (pend.length) add('y', '🚚', `${pend.length} supplier entry check baaki`, rs(pend.reduce((s, e) => s + num(e.qty) * num(e.rate), 0)) + ' ka maal — "Maal mila" karo', 'sup:khata');
    const disp = d.pos.filter(p => p.status === 'Dispatched');
    if (disp.length) add('g', '🚛', `${disp.length} PO ka maal raaste mein`, disp.slice(0, 3).map(p => `PO #${p.no} ${sname(p.supplierId)}`).join(', '), 'sup:po');
    const lateP = d.pos.filter(p => p.status === 'Open' && p.expected && p.expected < T);
    if (lateP.length) add('r', '⏰', `${lateP.length} PO late (supplier ne nahi bheja)`, lateP.slice(0, 3).map(p => `PO #${p.no} ${sname(p.supplierId)}`).join(', '), 'sup:po');
    // customer orders
    const nb = boss ? [...d.orders.filter(o => o.status === 'Dispatched' && !o.billed).map(o => o.customer), ...d.outs.map(t => t.party)] : [];
    if (nb.length) add('y', '🧾', `${nb.length} maal gaya, bill baaki`, nb.slice(0, 3).join(', '), 'sales:list');
    const po = d.orders.filter(o => o.status === 'Pending');
    const oLate = po.filter(o => o.dueDate && o.dueDate < T), oSoon = po.filter(o => o.dueDate && o.dueDate >= T && o.dueDate <= addDays(T, 3));
    if (oLate.length) add('r', '📦', `${oLate.length} customer order late`, oLate.slice(0, 3).map(o => o.customer).join(', '), 'inv:orders');
    if (oSoon.length) add('y', '📦', `${oSoon.length} customer order 3 din mein due`, oSoon.slice(0, 3).map(o => o.customer).join(', '), 'inv:orders');
  }

  const stockVal = d.items.reduce((s, i) => s + num(i.stock) * num(i.rate), 0);
  const supBaaki = d.entries.reduce((s, e) => s + (e.verified ? num(e.okQty ?? e.qty) : num(e.qty)) * num(e.rate), 0) - d.spPays.reduce((s, p) => s + num(p.amount), 0);
  const openJobs = d.jobs.filter(j => j.status === 'Open').length;
  const order = {r: 0, y: 1, g: 2};
  A.sort((a, b) => order[a.lvl] - order[b.lvl]);
  $('#view').innerHTML = `
  <div class="bar"><h2>🏠 Aaj ka haal</h2>${boss ? '<button class="sm" onclick="H.settings()">⚙ Company details</button>' : ''}</div>
  <div class="kpis">
    ${boss ? `<div><b>${rs(stockVal)}</b><span>Raw material ki value</span></div>` : ''}
    <div><b>${fmt(d.models.reduce((s, m) => s + num(m.stock), 0))}</b><span>Final goods (ready)</span></div>
    <div><b>${fmt(openJobs)}</b><span>Thekedar ke chal rahe kaam</span></div>
    ${own ? `<div><b class="${supBaaki > 0 ? 'bad' : ''}">${rs(r2(supBaaki))}</b><span>Suppliers ko dena</span></div>` : ''}
  </div>
  ${A.length ? A.map(a => `<div class="alert ${a.lvl}" onclick="BILGON.open('${a.go}')"><span class="ic">${a.ic}</span><div><b>${esc(a.title)}</b><span class="small muted">${esc(a.sub)}</span></div></div>`).join('')
    : '<div class="box"><div class="empty">✅ Sab theek hai — koi zaroori kaam pending nahi.</div></div>'}
  ${own ? '<p class="small muted">Tip: har mahine ek baar godown mein ginti karke "Physical count" se stock theek karo — app aur asli stock match rahega.</p>' : ''}`;
}
H.settings = async () => {
  let c = {}; try { const d = await F.getDoc(F.doc(db, 'meta', 'company')); if (d.exists()) c = d.data(); } catch (e) {}
  openModal({title: '⚙ Company details (PO / Challan pe chhapti hai)',
    body: `<label>Company ka naam<input name="nm" value="${esc(c.name)}"></label><label>Address<input name="ad" value="${esc(c.address)}"></label>
      <div class="two"><label>GSTIN<input name="gst" value="${esc(c.gstin)}"></label><label>Phone<input name="ph" value="${esc(c.phone)}"></label></div>
      <label>Store head ka Login ID<input name="store" value="${esc(String(c.storeLogin || '').replace('@' + CONFIG.emailDomain, ''))}" placeholder="e.g. store (sirf naam)"></label>
      <p class="small muted" style="margin-top:-6px">Store head: material jodna/badalna, IN/OUT, supplier ka maal receive, PO, production, dispatch. Delete, payment aur stock ki kul value nahi. Pehle Firebase → Authentication mein <b>id@${CONFIG.emailDomain}</b> + password banao.</p>`,
    onSubmit: async f => {
      const sid = val(f, 'store').trim(), se = sid ? toEmail(sid) : '';
      if (c.storeLogin && c.storeLogin !== se) await F.deleteDoc(F.doc(db, 'store_logins', c.storeLogin));
      if (se) await F.setDoc(F.doc(db, 'store_logins', se), {role: 'store'});
      await F.setDoc(F.doc(db, 'meta', 'company'), {name: val(f, 'nm').trim(), address: val(f, 'ad').trim(), gstin: val(f, 'gst').trim().toUpperCase(), phone: val(f, 'ph').trim(), storeLogin: se}); toast('✓ Saved');
    }});
};

export const SECTION = {key: 'home', label: 'Home', icon: '🏠', tabs: [{k: 'today', label: 'Aaj', roles: ['owner', 'head', 'store'], open: load}]};
