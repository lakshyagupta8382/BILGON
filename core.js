// BILGON — shared setup, helpers, modal, state
import { CONFIG } from './config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import * as F from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export { CONFIG, F };
export const fb = initializeApp(CONFIG.firebase);
export const auth = getAuth(fb);
// Data phone pe nahi rakha jata (permanent delete ke baad kahin copy na bache). Sirf head ke phone pe offline copy hoti hai, taaki bina net bhi attendance lage.
export const savedRole = () => { try { return JSON.parse(localStorage.getItem('bilgon_role')) || {}; } catch (e) { return {}; } };
export let OFFLINE = false;
export const db = (() => {
  if (savedRole().role === 'head') try { const d = F.initializeFirestore(fb, {localCache: F.persistentLocalCache({tabManager: F.persistentMultipleTabManager()})}); OFFLINE = true; return d; } catch (e) {}
  return F.getFirestore(fb);
})();

/* ---------- helpers ---------- */
export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const num = x => { const v = parseFloat(x); return isNaN(v) ? 0 : v; };
export const r2 = x => Math.round(x * 100) / 100;
export const r3 = x => Math.round(x * 1000) / 1000;
export const fmt = x => Number(x || 0).toLocaleString('en-IN', {maximumFractionDigits: 3});
export const rs = x => '₹' + Number(r2(x || 0)).toLocaleString('en-IN', {maximumFractionDigits: 2});
export const pad = n => String(n).padStart(2, '0');
export const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
export const today = () => ymd(new Date());
export const nowHM = () => { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
export const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, {numeric: true});
// Product / model order: owner ka set kiya order (↑↓) pehle; baaki mein naam ka sabse bada number pehle (1-300 Amp → 1-50 → 1-10)
const bigNum = s => Math.max(0, ...(String(s).replace(/,/g, '').match(/\d+(\.\d+)?/g) || []).map(Number));
// Size range: model mein set hai toh wahi, warna naam se ("1-300 Amp Dimmer" → 1–300 Amp). size: false = jaan-boojh ke band
export const sizeOf = m => {
  if (!m || m.size === false) return null;
  if (m.size && m.size.unit) return {unit: m.size.unit, min: num(m.size.min), max: num(m.size.max)};
  const x = String(m.name || '').match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*(amp|amps|a\b|kva|watt|w\b)/i);
  if (!x || !(Number(x[2]) > Number(x[1]))) return null;
  return {unit: /^k/i.test(x[3]) ? 'kVA' : /^w/i.test(x[3]) ? 'Watt' : 'Amp', min: Number(x[1]), max: Number(x[2])};
};
export const byModel = (a, b) => {
  const oa = a.order ?? null, ob = b.order ?? null;
  if (oa !== null || ob !== null) { if (oa === null) return 1; if (ob === null) return -1; if (oa !== ob) return oa - ob; }
  return bigNum(b.name) - bigNum(a.name) || byName(a, b);
};
export const monthLabel = ym => parse(ym).toLocaleString('en-IN', {month: 'long', year: 'numeric'});
export const daysInMonth = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const monthDates = ym => Array.from({length: daysInMonth(ym)}, (_, i) => ym + '-' + pad(i + 1));
export const alive = x => !x.deleted;
export const docs = snap => snap.docs.map(d => ({id: d.id, ...d.data()}));
export const toEmail = v => {
  v = String(v || '').trim().toLowerCase().replace(/\s+/g, '');
  const host = CONFIG.emailDomain.split('.')[0];
  if (v.endsWith('@' + host)) return v + CONFIG.emailDomain.slice(host.length);   // "juhi@factory" → juhi@factory.com
  if (v.includes('@')) return v;
  return (/^[\d+\-]+$/.test(v) ? v.replace(/\D/g, '').slice(-10) : v) + '@' + CONFIG.emailDomain;
};

const AUTH_ERR = {'auth/invalid-credential':'ID ya password galat hai.','auth/wrong-password':'Password galat hai.','auth/user-not-found':'Ye ID registered nahi hai.',
  'auth/too-many-requests':'Bahut baar galat try hua. Thodi der baad try karo.','auth/network-request-failed':'Internet nahi hai.'};
export const errMsg = e => AUTH_ERR[e?.code] || (e?.code === 'permission-denied' ? 'Iski permission nahi hai.' : e?.code === 'unavailable' ? 'Internet nahi hai.' : String(e?.message || e));
export function toast(m, bad){ const t = $('#toast'); t.textContent = m; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(t._t); t._t = setTimeout(() => t.className = '', 2800); }
export const loading = () => { $('#view').innerHTML = '<div class="empty">Loading…</div>'; };
export const fail = e => { $('#view').innerHTML = `<div class="empty bad">${esc(errMsg(e))}</div>`; };
export const bg = p => p.catch(e => toast('Save nahi hua: ' + errMsg(e), true));

/* ---------- shared state ---------- */
export const S = {role: '', section: '', tab: '', unsubs: [], open: {}};
window.S = S;
export function stopWatch(){ S.unsubs.forEach(u => { try { u(); } catch (e) {} }); S.unsubs = []; }
export const isOwner = () => S.role === 'owner';
export const isHead = () => S.role === 'head';
export const staff = () => S.role === 'owner' || S.role === 'head' || S.role === 'store';
export const isMgr = () => S.role === 'owner' || S.role === 'store';   // store head: owner jaisa kaam, par delete / payment / settings nahi
export const myEmail = () => String(auth.currentUser?.email || '').toLowerCase();
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
export const addDays = (d, n) => { const x = parse(d); x.setDate(x.getDate() + n); return ymd(x); };
/* Opens a print-ready page (challan / PO) in a new window */
export function printDoc(title, html){
  const w = window.open('', '_blank');
  if (!w) { toast('Popup band hai — browser mein popup allow karo', true); return; }
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>body{font:14px/1.45 Arial,sans-serif;color:#111;margin:24px}h1{font-size:20px;margin:0}h2{font-size:15px;margin:4px 0 12px;color:#444}table{width:100%;border-collapse:collapse;margin:12px 0}
  th,td{border:1px solid #999;padding:6px 8px;text-align:left}th{background:#f2f2f2}.r{text-align:right}.top{display:flex;justify-content:space-between;gap:20px;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:12px}
  .sig{display:flex;justify-content:space-between;margin-top:60px}.sig div{border-top:1px solid #111;padding-top:4px;width:40%;text-align:center}.small{font-size:12px;color:#555}
  @media print{button{display:none}}</style></head><body>${html}<p><button onclick="window.print()">🖨 Print / Save PDF</button></p></body></html>`);
  w.document.close();
}

/* ---------- modal ---------- */
export function openModal({title, body, ok = 'Save', danger = false, onSubmit}){
  $('#dlgTitle').textContent = title; $('#dlgBody').innerHTML = body; $('#dlgErr').textContent = '';
  const b = $('#dlgOk'); b.textContent = ok; b.className = danger ? 'danger' : 'primary';
  $('#dlgForm').onsubmit = async e => {
    e.preventDefault(); b.disabled = true;
    try { const r = await onSubmit($('#dlgForm')); if (typeof r === 'string') { $('#dlgErr').textContent = r; return; } $('#dlg').close(); }
    catch (err) { $('#dlgErr').textContent = errMsg(err); }
    finally { b.disabled = false; }
  };
  $('#dlg').showModal();
}
/* Party / dealer chunna: box dabao toh purani list, likho toh dhoondo, naya naam bhi chalega. Bill aur Order dono mein yahi. */
let pkNames = [];
const lcN = s => String(s || '').trim().toLowerCase();
export const partyNames = list => { const seen = {}; list.forEach(n => { n = String(n || '').trim(); if (n && !seen[lcN(n)]) seen[lcN(n)] = n; }); pkNames = Object.values(seen).sort((a, b) => a.localeCompare(b, 'en', {numeric: true})); };
export const partyField = (name, value = '') => `<div class="pk"><label>Party / Dealer<input name="${name}" id="pkIn" required maxlength="80" autocomplete="off" value="${esc(value)}" placeholder="▾ Chuno, ya naya naam likho" onfocus="if(!this.value)PK.show('')" onclick="PK.show('')" oninput="PK.show(this.value)" onblur="setTimeout(PK.hide,180)"></label><div id="pkList" class="bplist" hidden onmousedown="event.preventDefault()"></div></div>`;
const PK = window.PK = {
  show(q){ const box = $('#pkList'), inp = $('#pkIn'); if (!box) return; const w = lcN(q).split(/\s+/).filter(Boolean), cur = lcN(inp.value);
    const L = pkNames.map((n, i) => [n, i]).filter(([n]) => w.every(x => lcN(n).includes(x)));
    const fresh = cur && !pkNames.some(n => lcN(n) === cur);
    box.innerHTML = L.map(([n, i]) => `<button type="button" class="bpi ${lcN(n) === cur ? 'on' : ''}" onclick="PK.pick(${i})"><b>${esc(n)}</b><span>${lcN(n) === cur ? '✓' : ''}</span></button>`).join('')
      + (fresh ? `<button type="button" class="bpi" onclick="PK.hide()"><span>➕ Naya naam: <b>${esc(inp.value.trim())}</b></span><span></span></button>` : '') || '<div class="small muted" style="padding:10px">Abhi koi party nahi. Naam likh do, agli baar yahan list mein aayega.</div>';
    box.hidden = false; },
  hide(){ const b = $('#pkList'); if (b) b.hidden = true; },
  pick(i){ const inp = $('#pkIn'); inp.value = pkNames[i]; PK.hide(); window.SL?.calc?.(); }
};
export const val = (f, k) => f.elements[k].value;
export function confirmType(title, body, ok, doIt){
  openModal({title, ok, danger: true, body: body + '<label>Confirm ke liye <b>DELETE</b> type karo<input name="c" autocomplete="off"></label>',
    onSubmit: async f => { if (val(f, 'c').trim() !== 'DELETE') return 'DELETE (capital letters) type karo.'; await doIt(); }});
}
/* Soft delete → goes to "Recently deleted" */
export async function trash(col, id, label){
  await F.updateDoc(F.doc(db, col, id), {deleted: true, deletedAt: F.serverTimestamp()});
  toast('🗑 ' + (label || 'Item') + ' Recently deleted mein gaya');
}
