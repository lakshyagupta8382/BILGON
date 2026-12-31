// BILGON — Recently deleted (owner): restore or delete forever, for every module
import { F, db, $, esc, num, r2, fmt, rs, toast, loading, fail, S, confirmType, docs } from './core.js';
import { reverseEntry } from './suppliers.js';
import { CLEAN_TAB } from './clean.js';

const T = {}; window.T = T;
const KINDS = [
  {col: 'inv_items', label: '📦 Raw material', line: x => [x.name, fmt(x.stock) + ' ' + (x.unit || '')]},
  {col: 'models', label: '📦 Models', line: x => [x.name, fmt(x.stock || 0) + ' ready']},
  {col: 'inv_orders', label: '📦 Customer orders', line: x => [x.customer, x.status + ' · ' + (x.dueDate || '')]},
  {col: 'inv_txns', label: '📦 Stock history', line: x => [x.name, (x.qty >= 0 ? '+' : '') + fmt(x.qty) + ' ' + (x.unit || '') + ' · ' + x.date]},
  {col: 'prod_orders', label: '🏭 Production order', line: x => ['#' + x.no + ' ' + x.name, fmt(x.done || 0) + ' / ' + fmt(x.qty) + ' pcs']},
  {col: 'prod_log', label: '🏭 Production entry', line: x => [x.name, fmt(x.qty) + ' pcs · ' + x.date]},
  {col: 'suppliers', label: '🚚 Suppliers', line: x => [x.name, x.phone || '']},
  {col: 'sp_pos', label: '🚚 Purchase orders', line: x => ['PO #' + x.no, x.date + ' · ' + x.status]},
  {col: 'sp_entries', label: '🚚 Supplier maal', line: x => [x.productName, fmt(x.qty) + ' ' + x.unit + ' · ' + rs(r2(num(x.qty) * num(x.rate))) + ' · ' + x.date]},
  {col: 'sp_payments', label: '🚚 Supplier payment', line: x => [rs(x.amount), x.mode + ' · ' + x.date]},
  {col: 'sp_products', label: '🚚 Supplier products', line: x => [x.name, x.unit]},
  {col: 'thekedars', label: '👷 Thekedar', line: x => [x.name, x.kaam || '']},
  {col: 'th_jobs', label: '👷 Thekedar ka kaam', line: x => ['#' + x.no + ' ' + x.title, fmt(x.qty || 0) + ' pcs · ' + (x.dueDate || '')]},
  {col: 'th_work', label: '👷 Roz ka kaam (entries)', line: x => [x.title, fmt(x.qty || 0) + ' pcs · ' + (x.date || '')]},
  {col: 'sales', label: '💰 Sale bills', line: x => ['Bill #' + (x.no || '') + ' · ' + (x.party || ''), rs(x.total || 0) + ' · ' + (x.date || '')]},
  {col: 'sale_payments', label: '💰 Party se mila paisa', line: x => [(x.party || '') + ' ' + rs(x.amount || 0), (x.mode || '') + ' · ' + (x.date || '')]},
  {col: 'sale_parties', label: '💰 Parties', line: x => [x.name, x.city || x.phone || '']},
  {col: 'th_payments', label: '👷 Thekedar advance / payment', line: x => [(x.type || 'Payment') + ' ' + rs(x.amount || 0), x.date || '']}
];
let found = [];
const when = x => x.deletedAt?.toDate ? x.deletedAt.toDate().toLocaleString('en-IN', {day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'}) : '';

async function load(){
  loading();
  try {
    const res = await Promise.all(KINDS.map(k => F.getDocs(F.query(F.collection(db, k.col), F.where('deleted', '==', true))).catch(e => { if (/^prod_/.test(k.col) && e.code === 'permission-denied') return {docs: []}; throw e; })));
    found = KINDS.map((k, i) => ({...k, items: docs(res[i])}));
    render();
  } catch (e) { fail(e); }
}
function render(){
  if (S.tab !== 'trash:all') return;
  const total = found.reduce((s, k) => s + k.items.length, 0);
  $('#view').innerHTML = `
  <div class="bar"><h2>🗑 Recently deleted</h2>${total ? '<button class="danger" onclick="T.purgeAll()">Sab permanently delete</button>' : ''}</div>
  <p class="small muted">Yahan ki cheezein app mein kahin nahi dikhti aur hisaab mein nahi gini jaati. <b>Restore</b> se wapas, <b>Delete forever</b> se hamesha ke liye — uske baad app mein iska koi record nahi bachta.</p>
  ${total ? found.filter(k => k.items.length).map(k => `<div class="box"><h3>${k.label} (${k.items.length})</h3><div class="elist">${k.items.map(x => { const [a, b] = k.line(x); return `<div class="ei"><div class="l1"><b>${esc(a)}</b></div>
    <div class="l2"><span>${esc(b)}</span><span>${when(x) ? 'Delete: ' + when(x) : ''}</span></div>
    <div class="acts"><button class="sm okb" onclick="T.restore('${k.col}','${x.id}')">↩ Restore</button><button class="sm del" onclick="T.purge('${k.col}','${x.id}')">Delete forever</button></div></div>`; }).join('')}</div></div>`).join('')
    : '<div class="box"><div class="empty">Khaali hai. Kuch bhi delete karoge toh pehle yahan aayega.</div></div>'}`;
}
const find = (col, id) => found.find(k => k.col === col).items.find(x => x.id === id);

T.restore = async (col, id) => {
  const x = find(col, id);
  try {
    await F.updateDoc(F.doc(db, col, id), {deleted: false, deletedAt: null});
    if (col === 'prod_log' && x.orderId) await F.updateDoc(F.doc(db, 'prod_orders', x.orderId), {done: F.increment(num(x.qty))}).catch(() => {});
    if (col === 'sp_entries') await reverseEntry(x, +1);   // checked supplier maal goes back into stock
    if (col === 'suppliers' && x.loginEmail) await F.setDoc(F.doc(db, 'sp_logins', x.loginEmail), {supplierId: id, name: x.name});
    if (col === 'thekedars' && x.loginEmail) await F.setDoc(F.doc(db, 'th_logins', x.loginEmail), {thekedarId: id, name: x.name, catalog: x.catalog || []});
    toast('↩ Restore ho gaya'); load();
  } catch (e) { toast(e.message, true); }
};
async function commitDeletes(refs){ for (let i = 0; i < refs.length; i += 400) { const b = F.writeBatch(db); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); } }
T.purge = (col, id) => confirmType('Hamesha ke liye delete?', '<p>⚠️ Iske baad ye wapas nahi aayega aur app mein iska koi record nahi bachega.</p>', 'Delete forever',
  async () => { if (!navigator.onLine) throw new Error('Permanent delete ke liye internet chahiye.'); await commitDeletes([F.doc(db, col, id)]); if (col === 'thekedars') await F.deleteDoc(F.doc(db, 'th_rates', id)).catch(() => {}); toast('Permanently deleted'); load(); });
T.purgeAll = () => {
  const total = found.reduce((s, k) => s + k.items.length, 0);
  confirmType('Sab permanently delete?', `<p>⚠️ Recently deleted ki <b>${total}</b> cheezein hamesha ke liye mit jayengi.</p>`, 'Delete forever', async () => {
    if (!navigator.onLine) throw new Error('Permanent delete ke liye internet chahiye.');
    await commitDeletes(found.flatMap(k => k.items.map(x => F.doc(db, k.col, x.id)))); await Promise.all(found.find(k => k.col === 'thekedars').items.map(x => F.deleteDoc(F.doc(db, 'th_rates', x.id)).catch(() => {}))); toast('Sab permanently deleted'); load();
  });
};

export const SECTION = {key: 'trash', label: 'Recently deleted', short: true, icon: '🗑', tabs: [{k: 'all', label: 'Recently deleted', roles: ['owner'], open: load}, CLEAN_TAB]};
