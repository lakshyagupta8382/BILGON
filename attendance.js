// BILGON — Attendance (pehle alag app thi, wahi data): roz ki hazri, report, advance, workers, badlav + 💰 Kul dena (workers + thekedar)
import { CONFIG, F, db, $, esc, num, r2, pad, ymd, parse, today, nowHM, DAYS, byName, monthLabel, daysInMonth, monthDates, errMsg, toast, loading, fail, bg, S, stopWatch, openModal, val } from './core.js';
import { SECTION as TH, watchTh, loadOld, book, thekList } from './thekedar.js';
const { collection, doc, setDoc, getDoc, deleteDoc, getDocs, onSnapshot, query, where, writeBatch, serverTimestamp } = F;
const fmt = x => Number(x || 0).toLocaleString('en-IN', {maximumFractionDigits: 2});
const rs = x => '₹' + Math.round(x || 0).toLocaleString('en-IN');
Object.assign(S, {date: today(), day0: today(), month: today().slice(0, 7), advMonth: today().slice(0, 7), totMonth: today().slice(0, 7), workers: [], models: [], records: {}, pending: {}});
function confirmDelete(what, extra, doIt){
  openModal({title: 'Delete: ' + what, ok: 'Delete forever', danger: true,
    body: `<p>⚠️ Ye <b>permanently delete</b> ho jayega.</p>${extra || ''}<label>Confirm ke liye <b>DELETE</b> type karo<input name="c" autocomplete="off"></label>`,
    onSubmit: async f => { if (val(f, 'c').trim() !== 'DELETE') return 'DELETE (capital letters) type karo.'; await doIt(); }});
}

/* ================= ATTENDANCE (live) ================= */
function headMin(){ const d = new Date(); d.setDate(d.getDate() - CONFIG.headBackDays); return ymd(d); }
function headOk(date){ return S.role !== 'head' || (date >= headMin() && date <= today()); }
const mins = (from, to) => { const [a, b] = from.split(':').map(Number), [c, d] = to.split(':').map(Number); let m = (c * 60 + d) - (a * 60 + b); if (m < 0) m += 1440; return m; };   // raat ki shift midnight cross karti hai
const lunchTaken = r => (r && r.lo && r.li) ? mins(r.lo, r.li) : null;                       // lunch mein kitne minute gaye
const lunchLate = r => { const t = lunchTaken(r); return t === null ? 0 : Math.max(0, t - num(S.set.lunchMins)); };
function hours(r){                                                                            // kaam ke ghante = aaya→gaya, minus lunch
  if (!r || !r.in || !r.out) return null;
  return r2(Math.max(0, mins(r.in, r.out) - (lunchTaken(r) || 0)) / 60);
}
const toMin = t => { const m = /^(\d{2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
// ek kaam ke minute: kab se → kab tak (band nahi hua toh "Gaya" tak), beech ka lunch minus
function jobMins(r, j){
  const a = toMin(j.f), b = toMin(j.t || (r && r.out));
  if (a === null || b === null || b <= a) return 0;
  let m = b - a; const lo = toMin(r && r.lo), li = toMin(r && r.li);
  if (lo !== null && li !== null && li > lo) m -= Math.max(0, Math.min(b, li) - Math.max(a, lo));
  return Math.max(0, m);
}
const hm = m => m >= 60 ? Math.floor(m / 60) + ' ghanta ' + (m % 60 ? (m % 60) + ' min' : '') : m + ' min';

/* ---- settings (owner set karta hai): lunch kitne minute ka, late pe kitna katna ---- */
S.set = {lunchMins: 60, lunchCut: 0, shift: 8, sunOT: true};
const DEF_JOBS = ['Production', 'Packing', 'Loading / Unloading', 'Safai'];
const jobList = () => (Array.isArray(S.set.jobs) && S.set.jobs.length ? S.set.jobs : DEF_JOBS);
/* ---- Overtime apne aap: shift (8 ghante) se zyada kaam = OT. Ravivar ko jitna kaam, sab OT ---- */
const isSun = d => parse(d).getDay() === 0;
function otOf(r, date){
  if (!r) return 0; const d = date || r.date, sh = num(S.set.shift) || 8, h = hours(r);
  const sun = S.set.sunOT !== false && d && isSun(d) && (r.s === 'P' || r.s === 'H' || h !== null);
  if (h === null) return sun ? (r.s === 'H' ? sh / 2 : r.s === 'P' ? sh : 0) : num(r.ot);   // time nahi likha: purana haath wala OT
  return sun ? h : Math.max(0, r2(h - sh));
}
export async function loadSettings(){ try { const d = await getDoc(doc(db, 'meta', 'att_settings')); if (d.exists()) S.set = {...S.set, ...d.data()}; if (S.tab === 'att:day') renderDay(); } catch (e) {} }
window.settingsModal = () => openModal({title: '⚙ Setting',
  body: `<div class="two"><label>Shift kitne ghante ki<input name="sh" type="number" min="1" max="16" step="0.5" value="${num(S.set.shift) || 8}"></label><label class="ck" style="align-self:end"><input type="checkbox" name="sun" ${S.set.sunOT !== false ? 'checked' : ''}> Ravivar ka kaam = OT</label></div>
    <p class="small muted" style="margin:-4px 0 10px">Shift se zyada kaam apne aap OT. Ravivar ko jitne ghante kaam kiya, sab OT (daily wale ko us din ki dihadi nahi, monthly wale ko Ravivar ki chutti ka paisa milta rehta hai).</p>
    <label>Lunch break kitne minute ka hai<input name="lm" type="number" min="0" max="240" step="5" value="${num(S.set.lunchMins)}"></label>
    <label>Lunch se late aane pe katna (₹ per ghanta late) <input name="lc" type="number" min="0" step="1" value="${num(S.set.lunchCut) || ''}" placeholder="0 = mat kaato, sirf dikhao"></label>
    <p class="small muted" style="margin:0 0 10px">Jaise lunch 60 min hai aur worker 2 ghante baad aaya, toh 60 min late. ₹50/ghanta rakha toh ₹50 salary se katega.</p>
    <label>🧰 Kaam ki list (har line pe ek kaam)<textarea name="jb" rows="5">${esc(jobList().join('\n'))}</textarea></label>
    <p class="small muted" style="margin:0">Head din mein worker ka kaam inhi mein se chunta hai (jaise subah Packing, dopahar Loading / Unloading).</p>`,
  onSubmit: async f => {
    const lm = Math.max(0, Math.min(240, Math.round(num(val(f, 'lm'))))), lc = Math.max(0, Math.round(num(val(f, 'lc'))));
    const sh = Math.max(1, Math.min(16, num(val(f, 'sh')) || 8)), sun = !!f.querySelector('[name=sun]').checked;
    const jobs = [...new Set(val(f, 'jb').split('\n').map(x => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 30);
    const ns = {lunchMins: lm, lunchCut: lc, shift: sh, sunOT: sun, jobs: jobs.length ? jobs : DEF_JOBS};
    await setDoc(doc(db, 'meta', 'att_settings'), ns); S.set = ns; toast('✓ Saved'); renderDay();
  }});
const modelName = id => (S.models.find(m => m.id === id) || {}).name || '(model hata diya)';
const pcs = r => (r && r.prod || []).reduce((s, x) => s + num(x.q), 0);
function watchDay(){
  if (!headOk(S.date)) S.date = today();
  loading(); S.workers = null; S.records = {}; S.pending = {};
  S.unsubs.push(onSnapshot(collection(db, 'models'), snap => {
    S.models = snap.docs.map(d => ({id: d.id, ...d.data()})).filter(m => !m.deleted).sort(byName); renderDay();
  }, fail));
  S.unsubs.push(onSnapshot(collection(db, 'workers'), snap => {
    S.workers = snap.docs.map(d => ({id: d.id, ...d.data()})).filter(w => w.active !== false).sort(byName);
    renderDay();
  }, fail));
  S.unsubs.push(onSnapshot(query(collection(db, 'attendance'), where('date', '==', S.date)), {includeMetadataChanges: true}, snap => {
    const rec = {}, pend = {};
    snap.docs.forEach(d => { const x = d.data(); rec[x.workerId] = x; if (d.metadata.hasPendingWrites) pend[x.workerId] = 1; });
    S.records = rec; S.pending = pend; renderDay();
  }, fail));
  S.dayLog = [];
  if (S.role === 'owner') S.unsubs.push(onSnapshot(query(collection(db, 'att_log'), where('date', '==', S.date)), snap => { S.dayLog = snap.docs.map(d => d.data()); renderDay(); }, () => {}));
}
function setDate(d){ if (!headOk(d)) { toast('Head sirf aaj aur pichle ' + CONFIG.headBackDays + ' din ki attendance laga sakta hai.'); renderDay(); return; } S.date = d; stopWatch(); watchDay(); }
window.shiftDay = n => { const d = parse(S.date); d.setDate(d.getDate() + n); setDate(ymd(d)); };
window.pickDate = v => { if (v) setDate(v); };

let deferred = false;
const typing = () => { const ae = document.activeElement; return !!(ae && ae.closest && ae.closest('#view .wcard') && ae.tagName === 'INPUT'); };
function renderDay(){
  if (S.tab !== 'att:day' || !S.workers) return;
  if (typing()) { deferred = true; return; }   // don't wipe what user is typing
  const ws = S.workers, recs = S.records;
  const cnt = {P:0, H:0, A:0, L:0, O:0, none:0};
  ws.forEach(w => { const r = recs[w.id]; r && r.s ? cnt[r.s]++ : cnt.none++; });
  const byModel = {}; let totalPcs = 0, totalHrs = 0;
  ws.forEach(w => { const r = recs[w.id]; (r && r.prod || []).forEach(x => { byModel[x.m] = (byModel[x.m] || 0) + num(x.q); totalPcs += num(x.q); }); totalHrs += hours(r) || 0; });
  const lateN = ws.filter(w => lunchLate(recs[w.id]) > 0).length, outN = ws.filter(w => { const r = recs[w.id]; return r && r.lo && !r.li; }).length;
  $('#view').innerHTML = `
  <div class="datebar"><button onclick="shiftDay(-1)">◀</button>
    <input type="date" value="${S.date}" ${S.role === 'head' ? `min="${headMin()}" max="${today()}"` : ''} onchange="pickDate(this.value)">
    <button onclick="shiftDay(1)">▶</button><b>${DAYS[parse(S.date).getDay()]}</b></div>
  <div class="counts"><span>✅ P ${cnt.P}</span><span>🌗 H ${cnt.H}</span><span>❌ A ${cnt.A}</span><span>🟣 L ${cnt.L}</span><span>Off ${cnt.O}</span><span class="muted">Baaki ${cnt.none}</span></div>
  <div class="daysum"><div><b>${fmt(totalPcs)}</b><span>Aaj ke pieces</span></div><div><b>${fmt(totalHrs)} h</b><span>Total ghante</span></div>
    <div class="dm">${Object.keys(byModel).length ? Object.keys(byModel).map(m => `<span>${esc(modelName(m))}: <b>${fmt(byModel[m])}</b></span>`).join('') : '<span class="muted">Abhi koi production entry nahi</span>'}</div></div>
  <div class="lunchbar"><span>⏱ Shift <b>${fmt(num(S.set.shift) || 8)} h</b>${isSun(S.date) && S.set.sunOT !== false ? ' · <b class="warn">Ravivar: sab OT</b>' : ''} · 🍱 Lunch: <b>${num(S.set.lunchMins)} min</b>${lateN ? ` · <span class="bad">⚠ ${lateN} late aaye</span>` : ''}${outN ? ` · ${outN} abhi lunch pe` : ''}</span>${S.role === 'owner' ? '<button class="sm" onclick="settingsModal()">⚙ Setting</button>' : ''}</div>
  ${ws.length ? `<div class="two"><button class="primary wide" onclick="markAll()">✔ Baaki sab Present</button><button class="wide" onclick="lunchAll()">🍱 Sab lunch gaye</button></div>` + ws.map(w => card(w, recs[w.id] || {})).join('')
    : `<div class="empty">Koi worker nahi. ${S.role === 'owner' ? 'Workers tab mein add karo.' : 'Owner se workers add karwao.'}</div>`}`;
}
document.addEventListener('focusout', () => setTimeout(() => { if (deferred && !typing()) { deferred = false; renderDay(); } }, 60));

function card(w, r){
  const h = hours(r), p = r.prod || [], ot = otOf(r, S.date);
  const st = (r.s || r.in || p.length) ? (S.pending[w.id] ? '<span class="sv pend">⏳ sync baaki</span>' : '<span class="sv">✓ saved</span>') : '';
  const hc = S.role === 'owner' ? (S.dayLog || []).filter(l => l.workerId === w.id && l.by === 'head' && l.from && l.field !== 's').length : 0;
  return `<div class="wcard"><div class="wtop"><div><b>${esc(w.name)}</b>${hc ? ` <span class="chg" onclick="BILGON.open('att:log')">✎ Head ne ${hc} baar time badla</span>` : ''}<div class="small muted">${esc(w.role || '')}${S.role === 'owner' && r.by ? ' · by ' + esc(r.by) : ''}</div></div>${st}</div>
  <div class="seg">${['P','H','A','L','O'].map(s => `<button class="${s} ${r.s === s ? 'on' : ''}" onclick="mark('${w.id}','${s}')">${s === 'O' ? 'Off' : s}</button>`).join('')}</div>
  <div class="times">
    <div class="tbox"><span>Aaya</span><input type="time" value="${esc(r.in || '')}" onchange="setTime('${w.id}','in',this.value)"><button class="sm" onclick="stamp('${w.id}','in')">Abhi</button></div>
    <div class="tbox"><span>Gaya</span><input type="time" value="${esc(r.out || '')}" onchange="setTime('${w.id}','out',this.value)"><button class="sm" onclick="stamp('${w.id}','out')">Abhi</button></div>
    <div class="hrs${ot > 0 ? ' otb' : ''}"><b>${h === null ? '—' : fmt(h) + ' h'}</b><span>${ot > 0 ? 'OT ' + fmt(ot) + ' h' : 'Kaam'}</span></div>
  </div>
  ${(r.s === 'P' || r.s === 'H' || r.lo) ? `<div class="times lunch">
    <div class="tbox"><span>🍱 Lunch gaya</span><input type="time" value="${esc(r.lo || '')}" onchange="setTime('${w.id}','lo',this.value)"><button class="sm" onclick="stamp('${w.id}','lo')">Abhi</button></div>
    <div class="tbox"><span>Lunch se aaya</span><input type="time" value="${esc(r.li || '')}" onchange="setTime('${w.id}','li',this.value)"><button class="sm" onclick="stamp('${w.id}','li')">Abhi</button></div>
    ${lunchBadge(r)}
  </div>` : ''}
  <div class="prodline" onclick="prodModal('${w.id}')"><div>🔧 ${p.length ? `<b>${fmt(pcs(r))} pcs</b> <span class="small muted">${p.map(x => `${esc(modelName(x.m))} ×${fmt(x.q)}`).join(', ')}</span>` : '<span class="muted">Production: kuch nahi</span>'}</div><button class="sm">${p.length ? 'Edit' : '+ Pieces'}</button></div>
  ${jobLine(w, r)}
  <details ${S.open[w.id] ? 'open' : ''} ontoggle="S.open['${w.id}']=this.open"><summary>Note ${r.note ? '✎' : ''}</summary><div class="more">
    <label class="full2">Note<input id="nt${w.id}" value="${esc(r.note || '')}"></label>
    <button class="primary" onclick="saveMore('${w.id}')">Save</button></div></details></div>`;
}
function lunchBadge(r){
  if (r.lo && !r.li) return '<div class="hrs"><b>🍱</b><span>Lunch pe</span></div>';
  const t = lunchTaken(r); if (t === null) return '<div class="hrs"><b>—</b><span>Lunch</span></div>';
  const late = lunchLate(r);
  return late ? `<div class="hrs late"><b>+${late}m</b><span>Late</span></div>` : `<div class="hrs ok"><b>✓</b><span>${t} min</span></div>`;
}
function writeRec(wid, rec){
  const ref = doc(db, 'attendance', S.date + '_' + wid);
  const prod = (rec.prod || []).map(x => ({m: String(x.m), q: Math.round(num(x.q))})).filter(x => x.m && x.q > 0).slice(0, 30);
  const tm = v => /^\d{2}:\d{2}$/.test(String(v || '')) ? String(v) : '';
  const jobs = (rec.jobs || []).map(j => ({k: String(j.k || '').trim().slice(0, 40), f: tm(j.f), t: tm(j.t)})).filter(j => j.k && j.f).slice(0, 20);
  const out = tm(rec.out), open = jobs.find(j => !j.t);
  if (out && open && toMin(out) > toMin(open.f)) open.t = out;                  // "Gaya" laga toh chal raha kaam bhi band
  const data = {date: S.date, workerId: wid, s: rec.s || '', in: tm(rec.in), out: tm(rec.out), lo: tm(rec.lo), li: tm(rec.li), ot: Math.min(24, r2(otOf({...rec, s: rec.s || ''}, S.date))) || 0,
    note: String(rec.note || '').slice(0, 200), prod, jobs, by: S.role === 'owner' ? 'owner' : 'head', at: serverTimestamp()};
  logChanges(wid, cur(wid), data);
  if (!data.s && !data.in && !data.out && !data.lo && !data.li && !data.ot && !data.note && !prod.length && !jobs.length) return deleteDoc(ref);
  return setDoc(ref, data);
}
/* ---- Badlav ka record: har baar time / hazri badli toh kaun, kab, kya se kya — mitaya nahi ja sakta (sirf owner dekhta hai) ---- */
const fmtD = d => parse(d).toLocaleDateString('en-IN', {day: '2-digit', month: 'short'});
const LOGF = {s: 'Hazri', in: 'Aaya', out: 'Gaya', lo: 'Lunch gaya', li: 'Lunch se aaya'};
const HOW = {abhi: '"Abhi" button', auto: 'P dabane pe apne aap', haath: 'haath se', all: 'sab ek saath'};
function logChanges(wid, prev, next){
  const how = S.how || 'haath'; S.how = '';
  const by = S.role === 'owner' ? 'owner' : 'head', at = serverTimestamp();
  Object.keys(LOGF).forEach(f => {
    const a = String(prev[f] || ''), b = String(next[f] || '');
    if (a === b) return;
    bg(setDoc(doc(collection(db, 'att_log')), {date: S.date, workerId: wid, field: f, from: a, to: b, how, by, on: today(), at}));
  });
}
const cur = wid => S.records[wid] || {};
// P / H dabate hi "Aaya" ka time apne aap (sirf aaj ki date pe, aur agar pehle se time nahi hai)
window.mark = (wid, s) => {
  const c = cur(wid), ns = c.s === s ? '' : s, n = {...c, s: ns}; S.how = 'auto';
  if ((ns === 'P' || ns === 'H') && !c.in && S.date === today()) { n.in = nowHM(); toast('✓ ' + (S.workers.find(w => w.id === wid)?.name || '') + ' — Aaya: ' + n.in); }
  bg(writeRec(wid, n));
};
window.lunchAll = () => {
  if (S.date !== today()) { toast('Ye sirf aaj ki date pe chalta hai.'); return; }
  const list = S.workers.filter(w => { const c = cur(w.id); return (c.s === 'P' || c.s === 'H') && !c.lo && !c.out; });
  if (!list.length) { toast('Koi present worker baaki nahi jiska lunch lagana ho.'); return; }
  const t = nowHM(); list.forEach(w => { S.how = 'all'; bg(writeRec(w.id, {...cur(w.id), lo: t})); }); toast('🍱 ' + list.length + ' log lunch gaye: ' + t);
};
window.setTime = (wid, k, v) => { const c = cur(wid); const n = {...c, [k]: v}; if (k === 'in' && v && !c.s) n.s = 'P'; S.how = 'haath'; bg(writeRec(wid, n)); };
window.stamp = (wid, k) => {
  if (S.date !== today()) { toast('"Abhi" sirf aaj ki date pe chalta hai. Time haath se bharo.'); return; }
  const c = cur(wid); const n = {...c, [k]: nowHM()}; if (k === 'in' && !c.s) n.s = 'P';
  S.how = 'abhi'; bg(writeRec(wid, n)); toast(({in: 'Aaya: ', out: 'Gaya: ', lo: '🍱 Lunch gaya: ', li: 'Lunch se aaya: '})[k] + nowHM());
};
window.saveMore = wid => {
  const c = cur(wid);
  const n = {...c, note: $('#nt' + wid).value};
  document.activeElement?.blur?.(); deferred = false; S.open[wid] = false;
  bg(writeRec(wid, n)); renderDay();
};
window.markAll = () => {
  const list = S.workers.filter(w => !cur(w.id).s);
  if (!list.length) { toast('Sab already mark ho chuke hain.'); return; }
  const t = S.date === today() ? nowHM() : '';
  list.forEach(w => { const c = cur(w.id); S.how = 'all'; bg(writeRec(w.id, {...c, s: 'P', in: c.in || t})); });
  if (t) toast('✓ ' + list.length + ' Present — Aaya: ' + t);
};
/* ---- Din mein kaam badla: subah Packing, dopahar Loading, shaam kuch aur ---- */
function jobLine(w, r){
  const js = r.jobs || [];
  const txt = js.map(j => `<span class="jb${j.t ? '' : ' on'}"><b>${esc(j.k)}</b> ${esc(j.f)}–${j.t ? esc(j.t) : (r.out ? esc(r.out) : 'abhi')}</span>`).join('');
  return `<div class="prodline" onclick="jobsModal('${w.id}')"><div>🧰 ${js.length ? txt : '<span class="muted">Kaam: likha nahi</span>'}</div><button class="sm">${js.length ? 'Badlo' : '+ Kaam'}</button></div>`;
}
function jobRow(j = {}){
  const L = jobList(), other = j.k && !L.includes(j.k);
  return `<div class="row jrow"><select class="jk" onchange="this.nextElementSibling.hidden=this.value!=='~'">${L.map(k => `<option value="${esc(k)}" ${k === j.k ? 'selected' : ''}>${esc(k)}</option>`).join('')}<option value="~" ${other ? 'selected' : ''}>Aur kaam (likho)</option></select>
    <input class="jn" placeholder="kaam ka naam" value="${other ? esc(j.k) : ''}" ${other ? '' : 'hidden'}>
    <input class="jf" type="time" value="${esc(j.f || '')}" title="kab se"><span class="small muted">se</span><input class="jt" type="time" value="${esc(j.t || '')}" title="kab tak">
    <button type="button" class="x" onclick="this.parentElement.remove()">✕</button></div>`;
}
window.addJobRow = () => { const rows = document.querySelectorAll('#jRows .jrow'), last = rows[rows.length - 1];
  document.getElementById('jRows').insertAdjacentHTML('beforeend', jobRow({f: last ? last.querySelector('.jt').value : ''})); };
window.jobsModal = wid => {
  const w = S.workers.find(x => x.id === wid), c = cur(wid), js = c.jobs || [], live = S.date === today();
  openModal({title: '🧰 ' + w.name + ' — ' + S.date, ok: 'Save',
    body: `${live ? `<p class="small muted" style="margin-top:0">Abhi kaunsa kaam shuru kiya? Ek button dabao: pichhla kaam abhi band, naya abhi se shuru.</p>
      <div class="jobq">${jobList().map((k, i) => `<button type="button" class="sm" onclick="jobNow('${wid}',${i})">▶ ${esc(k)}</button>`).join('')}</div><hr>` : ''}
      <p class="small muted" style="margin-top:0">Ya haath se likho: kaunsa kaam, kab se kab tak. "Kab tak" khaali = abhi chal raha.</p>
      <div id="jRows">${(js.length ? js : [{f: c.in || ''}]).map(jobRow).join('')}</div>
      <button type="button" class="sm" onclick="addJobRow()">+ Aur kaam</button>`,
    onSubmit: async f => {
      const list = [];
      for (const r of f.querySelectorAll('.jrow')) {
        const sel = r.querySelector('.jk').value, k = (sel === '~' ? r.querySelector('.jn').value : sel).trim(), a = r.querySelector('.jf').value, b = r.querySelector('.jt').value;
        if (!k && !a && !b) continue;
        if (!k) return 'Kaam ka naam likho.';
        if (!a) return k + ': kab se shuru hua, time bharo.';
        if (b && toMin(b) <= toMin(a)) return k + ': "kab tak" ka time "kab se" ke baad hona chahiye.';
        list.push({k, f: a, t: b});
      }
      list.sort((x, y) => toMin(x.f) - toMin(y.f));
      if (list.filter(j => !j.t).length > 1) return 'Sirf ek kaam "abhi chal raha" ho sakta hai. Baaki ka "kab tak" bharo.';
      for (let i = 1; i < list.length; i++) { const p = list[i - 1]; if (toMin(p.t || '99:99') > toMin(list[i].f)) return p.k + ' aur ' + list[i].k + ' ka time aapas mein takra raha hai.'; }
      S.how = 'haath'; bg(writeRec(wid, {...cur(wid), jobs: list}));
    }});
};
window.jobNow = (wid, i) => {
  const k = jobList()[i], t = nowHM(), c = cur(wid), js = (c.jobs || []).map(j => ({...j})), open = js.find(j => !j.t);
  if (open && open.k === k) { toast(k + ' already chal raha hai (' + open.f + ' se).'); return; }
  if (open) open.t = t;
  js.push({k, f: js.length ? t : (c.in && toMin(c.in) <= toMin(t) ? c.in : t)});   // pehla kaam "Aaya" ke time se
  const n = {...c, jobs: js}; if (!c.s) { n.s = 'P'; n.in = c.in || t; }
  S.how = 'abhi'; $('#dlg').close(); bg(writeRec(wid, n)); toast('▶ ' + (S.workers.find(w => w.id === wid)?.name || '') + ': ' + k + ' ' + t + ' se');
};
function prodRow(m = '', q = ''){
  const ms = S.models.filter(x => x.active !== false || x.id === m);
  return `<div class="row prow"><select class="pm">${ms.map(x => `<option value="${x.id}" ${x.id === m ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <input class="pq" type="number" inputmode="numeric" min="0" step="1" placeholder="pcs" value="${q}"><button type="button" class="x" onclick="this.parentElement.remove()">✕</button></div>`;
}
window.addProdRow = () => document.getElementById('pRows').insertAdjacentHTML('beforeend', prodRow());
window.prodModal = wid => {
  if (!S.models.some(m => m.active !== false)) { toast(S.role === 'owner' ? 'Pehle Inventory → Models mein model jodo.' : 'Owner se pehle models add karwao.', true); return; }
  const w = S.workers.find(x => x.id === wid), c = cur(wid), p = c.prod || [];
  openModal({title: '🔧 ' + w.name + ' — ' + S.date, ok: 'Save',
    body: `<p class="small muted" style="margin-top:0">Is worker ne aaj kis model ke kitne pieces banaye?</p>
      <div id="pRows">${p.length ? p.map(x => prodRow(x.m, x.q)).join('') : prodRow()}</div>
      <button type="button" class="sm" onclick="addProdRow()">+ Aur model</button>`,
    onSubmit: async f => {
      const merged = {};
      f.querySelectorAll('.prow').forEach(r => { const m = r.querySelector('.pm').value, q = Math.round(num(r.querySelector('.pq').value)); if (m && q > 0) merged[m] = (merged[m] || 0) + q; });
      bg(writeRec(wid, {...cur(wid), prod: Object.keys(merged).map(m => ({m, q: merged[m]}))}));
    }});
};

/* ================= OWNER: REPORT & SALARY ================= */
async function fetchMonth(ym){
  const [w, p, a, ad, md] = await Promise.all([
    getDocs(collection(db, 'workers')), getDocs(collection(db, 'pay')),
    getDocs(query(collection(db, 'attendance'), where('date', '>=', ym + '-01'), where('date', '<=', ym + '-31'))),
    getDocs(query(collection(db, 'advances'), where('date', '>=', ym + '-01'), where('date', '<=', ym + '-31'))),
    getDocs(collection(db, 'models'))]);
  const pay = {}; p.docs.forEach(d => pay[d.id] = d.data());
  S.models = md.docs.map(d => ({id: d.id, ...d.data()})).sort(byName);   // report: hataye hue models ka naam bhi chahiye
  return {
    workers: w.docs.map(d => ({id: d.id, ...d.data(), ...(pay[d.id] || {})})),
    att: a.docs.map(d => d.data()),
    advances: ad.docs.map(d => ({id: d.id, ...d.data()}))
  };
}
/* Daily: rate × (P + ½H).  Monthly: salary ÷ days-in-month × (P + ½H + Off).  OT = hrs × OT rate.  Minus that month's advances. */
export function summary(w, d, ym){
  const c = {P:0, H:0, A:0, L:0, O:0, sun:0, ot:0, marked:0, hrs:0, pcs:0, prod:{}, late:0, lateDays:0, job:{}, jobMin:0};
  d.att.forEach(a => {
    if (a.workerId !== w.id) return;
    const sunW = S.set.sunOT !== false && isSun(a.date) && (a.s === 'P' || a.s === 'H');
    if (a.s) { if (sunW) c.sun++; else c[a.s]++; c.marked++; }
    c.ot += otOf(a); c.hrs += hours(a) || 0;
    const lt = lunchLate(a); if (lt) { c.late += lt; c.lateDays++; }
    (a.prod || []).forEach(x => { c.prod[x.m] = (c.prod[x.m] || 0) + num(x.q); c.pcs += num(x.q); });
    if (a.prod && a.prod.length) c.marked++;
    (a.jobs || []).forEach(j => { const m = jobMins(a, j); c.job[j.k] = (c.job[j.k] || 0) + m; c.jobMin += m; });
  });
  const workDays = c.P + 0.5 * c.H, rate = num(w.rate);
  const base = w.payType === 'monthly' ? rate / daysInMonth(ym) * (workDays + c.O + c.sun) : rate * workDays;   // Ravivar ka kaam: monthly ko chutti ka paisa + OT, daily ko sirf OT
  const otPay = c.ot * num(w.otRate);
  const adv = d.advances.filter(a => a.workerId === w.id).reduce((s, a) => s + num(a.amount), 0);
  const cut = r2(c.late / 60 * num(S.set.lunchCut));   // lunch late ka katna (setting 0 ho toh 0)
  return Object.assign(c, {base: r2(base), otPay: r2(otPay), adv, cut, net: r2(base + otPay - adv - cut)});
}
/* ================= BADLAV TAB (owner) ================= */
window.loadLog = async ym => {
  if (!ym) return; S.logMonth = ym; loading();
  try {
    const [ls, ws] = await Promise.all([getDocs(query(collection(db, 'att_log'), where('date', '>=', ym + '-01'), where('date', '<=', ym + '-31'))), getDocs(collection(db, 'workers'))]);
    S.log = ls.docs.map(d => d.data()); S.logW = Object.fromEntries(ws.docs.map(d => [d.id, d.data().name]));
    if (S.tab === 'att:log') renderLog();
  } catch (e) { if (S.tab === 'att:log') fail(e); }
};
window.logFilter = v => { S.logOnly = v; renderLog(); };
function renderLog(){
  const ym = S.logMonth, who = id => S.logW[id] || '(worker hataya)', ts = l => l.at && l.at.seconds ? new Date(l.at.seconds * 1000) : null;
  const all = S.log.slice().sort((a, b) => (ts(b)?.getTime() || 0) - (ts(a)?.getTime() || 0));
  const head = all.filter(l => l.by === 'head'), changed = head.filter(l => l.from && l.field !== 's'), manual = head.filter(l => l.how === 'haath' && l.field !== 's'), late = head.filter(l => l.on && l.on > l.date);
  const per = {}; changed.forEach(l => { per[l.workerId] = (per[l.workerId] || 0) + 1; });
  const show = S.logOnly === 'all' ? all : S.logOnly === 'manual' ? manual : changed;
  const tm = d => d ? d.toLocaleString('en-IN', {day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'}) : '';
  $('#view').innerHTML = `
  <div class="bar"><h2>📝 Badlav ka record</h2><input type="month" value="${ym}" onchange="loadLog(this.value)"></div>
  <p class="small muted">Head jab bhi time ya hazri lagata / badalta hai, yahan apne aap likha jata hai. Ise koi mita nahi sakta.</p>
  <div class="tot3"><div><b class="${changed.length ? 'bad' : ''}">${changed.length}</b><span>Head ne time badla</span></div><div><b>${manual.length}</b><span>Haath se time daala</span></div><div><b>${late.length}</b><span>Baad mein (pichhle din ka) badla</span></div></div>
  ${Object.keys(per).length ? `<div class="box"><h3>Kis worker ka kitni baar badla</h3><table>${Object.entries(per).sort((a, b) => b[1] - a[1]).map(([id, n]) => `<tr><td>${esc(who(id))}</td><td class="num"><b>${n}</b> baar</td></tr>`).join('')}</table></div>` : ''}
  <div class="seg2"><button class="${!S.logOnly || S.logOnly === 'changed' ? 'on' : ''}" onclick="logFilter('changed')">Badle hue (${changed.length})</button><button class="${S.logOnly === 'manual' ? 'on' : ''}" onclick="logFilter('manual')">Haath se (${manual.length})</button><button class="${S.logOnly === 'all' ? 'on' : ''}" onclick="logFilter('all')">Sab (${all.length})</button></div>
  <div class="box">${show.length ? show.map(l => `<div class="lg ${l.from && l.field !== 's' ? 'chg2' : ''}"><div><b>${esc(who(l.workerId))}</b> · ${esc(fmtD(l.date))} · ${LOGF[l.field] || l.field}: <s>${esc(l.from || '—')}</s> → <b>${esc(l.to || '—')}</b></div>
      <div class="small muted">${l.by === 'head' ? 'Head' : 'Owner'} ne ${HOW[l.how] || 'haath se'} · ${tm(ts(l))}${l.on && l.on > l.date ? ' · <span class="bad">baad mein badla</span>' : ''}</div></div>`).join('') : '<div class="empty">Is mahine kuch nahi.</div>'}</div>`;
}
window.loadMonth = async ym => { if (!ym) return; loading(); try { S.mon = await fetchMonth(ym); S.month = ym; if (S.tab === 'att:month') renderMonth(); } catch (e) { if (S.tab === 'att:month') fail(e); } };
function renderMonth(){
  const d = S.mon, ym = S.month, dates = monthDates(ym);
  const rows = d.workers.slice().sort(byName).map(w => ({w, s: summary(w, d, ym)})).filter(r => r.w.active !== false || r.s.marked);
  const t = rows.reduce((a, r) => ({g: a.g + r.s.base + r.s.otPay, adv: a.adv + r.s.adv + r.s.cut, net: a.net + r.s.net}), {g: 0, adv: 0, net: 0});
  const recOf = (wid, date) => d.att.find(a => a.workerId === wid && a.date === date);
  const usedModels = S.models.filter(m => rows.some(r => r.s.prod[m.id]));
  d.att.forEach(a => (a.prod || []).forEach(x => { if (!usedModels.some(m => m.id === x.m)) usedModels.push({id: x.m, name: modelName(x.m)}); }));
  const mTot = {}; rows.forEach(r => Object.keys(r.s.prod).forEach(m => mTot[m] = (mTot[m] || 0) + r.s.prod[m]));
  const allPcs = Object.values(mTot).reduce((a, b) => a + b, 0);
  $('#view').innerHTML = `
  <div class="bar"><h2>Report & Salary</h2><input type="month" value="${ym}" onchange="loadMonth(this.value)"></div>
  <div class="tot3"><div><b>${rs(t.g)}</b><span>Total salary</span></div><div><b>${rs(t.adv)}</b><span>Advance + late kata</span></div><div><b>${rs(t.net)}</b><span>Dena hai</span></div></div>
  <div class="box"><h3>Salary — ${monthLabel(ym)}</h3>${rows.length ? `<table>
    <tr><th>Worker</th><th class="num">P</th><th class="num">H</th><th class="num">A</th><th class="num">L</th><th class="num">Off</th><th class="num">Ghante</th><th class="num">OT h</th><th class="num">Lunch late</th><th class="num">Salary</th><th class="num">OT ₹</th><th class="num">Adv</th>${num(S.set.lunchCut) ? '<th class="num">Late kata</th>' : ''}<th class="num">Net</th></tr>
    ${rows.map(({w, s}) => `<tr><td><b>${esc(w.name)}</b><div class="small muted">${w.payType === 'monthly' ? rs(w.rate) + '/mo' : rs(w.rate) + '/day'}</div></td>
      <td class="num">${s.P}${s.sun ? `<div class="small">+${s.sun} Ravi</div>` : ''}</td><td class="num">${s.H}</td><td class="num">${s.A}</td><td class="num">${s.L}</td><td class="num">${s.O}</td><td class="num">${fmt(s.hrs)}</td><td class="num">${fmt(s.ot)}</td><td class="num ${s.late ? 'bad' : ''}">${s.late ? hm(s.late) + '<div class="small">' + s.lateDays + ' din</div>' : '—'}</td>
      <td class="num">${rs(s.base)}</td><td class="num">${rs(s.otPay)}</td><td class="num bad">${s.adv ? '−' + rs(s.adv) : '—'}</td>${num(S.set.lunchCut) ? `<td class="num bad">${s.cut ? '−' + rs(s.cut) : '—'}</td>` : ''}<td class="num"><b>${rs(s.net)}</b></td></tr>`).join('')}
  </table><p class="small muted">Daily: rate × (P + ½H). Monthly: salary ÷ ${daysInMonth(ym)} × (P + ½H + Off); Absent aur Leave katte hain. OT apne aap: ${fmt(num(S.set.shift) || 8)} ghante se zyada kaam${S.set.sunOT !== false ? ', aur Ravivar ka saara kaam' : ''} ("+ Ravi" = Ravivar ko aaya). OT ₹ = OT ghante × OT rate. Ghante = Aaya se Gaya tak, lunch ka time hata ke. Lunch late = lunch ${num(S.set.lunchMins)} min se jitna zyada liya${num(S.set.lunchCut) ? ` (₹${num(S.set.lunchCut)} per ghanta kata)` : ' (sirf dikhaya, kata nahi)'}.</p>` : '<div class="empty">Koi data nahi.</div>'}</div>
  <div class="box"><h3>🔧 Production — ${monthLabel(ym)} (total ${fmt(allPcs)} pcs)</h3>${usedModels.length ? `<table>
    <tr><th>Worker</th>${usedModels.map(m => `<th class="num">${esc(m.name)}</th>`).join('')}<th class="num">Total</th><th class="num">Pcs / ghanta</th></tr>
    ${rows.filter(r => r.s.pcs).sort((a, b) => b.s.pcs - a.s.pcs).map(({w, s}) => `<tr><td><b>${esc(w.name)}</b></td>${usedModels.map(m => `<td class="num">${s.prod[m.id] ? fmt(s.prod[m.id]) : '—'}</td>`).join('')}
      <td class="num"><b>${fmt(s.pcs)}</b></td><td class="num">${s.hrs ? fmt(r2(s.pcs / s.hrs)) : '—'}</td></tr>`).join('')}
    <tr><td><b>Total</b></td>${usedModels.map(m => `<td class="num"><b>${fmt(mTot[m.id] || 0)}</b></td>`).join('')}<td class="num"><b>${fmt(allPcs)}</b></td><td></td></tr>
  </table><p class="small muted">Sabse zyada pieces wala worker upar hai.</p>` : '<div class="empty">Is mahine koi production entry nahi.</div>'}</div>
  ${jobBox(rows, ym)}
  ${rows.length ? `<div class="box"><h3>Register</h3><table class="grid"><tr><th class="nm">Worker</th>${dates.map(x => `<th>${+x.slice(8)}<br>${DAYS[parse(x).getDay()][0]}</th>`).join('')}</tr>
    ${rows.map(({w}) => `<tr><td class="nm">${esc(w.name)}</td>${dates.map(x => { const r = recOf(w.id, x), s = r && r.s; return `<td class="${s ? 'c-' + s : ''}${lunchLate(r) ? ' lt' : ''}" title="${r && hours(r) ? hours(r) + 'h' : ''}${r && pcs(r) ? ' · ' + pcs(r) + ' pcs' : ''}">${s === 'O' ? '–' : (s || '')}</td>`; }).join('')}</tr>`).join('')}
  </table></div>` : ''}`;
}

function jobBox(rows, ym){
  const ks = []; rows.forEach(r => Object.keys(r.s.job).forEach(k => { if (!ks.includes(k)) ks.push(k); }));
  const L = jobList(); ks.sort((a, b) => ((L.indexOf(a) + 1) || 99) - ((L.indexOf(b) + 1) || 99));
  const tot = {}; rows.forEach(r => ks.forEach(k => tot[k] = (tot[k] || 0) + (r.s.job[k] || 0)));
  const h = m => m ? fmt(r2(m / 60)) : '—';
  return `<div class="box"><h3>🧰 Kaun sa kaam kitne ghante — ${monthLabel(ym)}</h3>${ks.length ? `<table>
    <tr><th>Worker</th>${ks.map(k => `<th class="num">${esc(k)}</th>`).join('')}<th class="num">Total</th></tr>
    ${rows.filter(r => r.s.jobMin).sort((a, b) => b.s.jobMin - a.s.jobMin).map(({w, s}) => `<tr><td><b>${esc(w.name)}</b></td>${ks.map(k => `<td class="num">${h(s.job[k])}</td>`).join('')}<td class="num"><b>${h(s.jobMin)}</b></td></tr>`).join('')}
    <tr><td><b>Total</b></td>${ks.map(k => `<td class="num"><b>${h(tot[k])}</b></td>`).join('')}<td class="num"><b>${h(Object.values(tot).reduce((a, b) => a + b, 0))}</b></td></tr>
  </table><p class="small muted">Ghante mein. Lunch ka time kaam mein nahi gina. Jo kaam band nahi hua, wo "Gaya" ke time tak gina.</p>` : '<div class="empty">Is mahine kisi ka kaam nahi likha.</div>'}</div>`;
}

/* ================= OWNER: ADVANCE ================= */
window.loadAdv = async ym => { if (!ym) return; loading(); try { S.adv = await fetchMonth(ym); S.advMonth = ym; if (S.tab === 'att:adv') renderAdv(); } catch (e) { if (S.tab === 'att:adv') fail(e); } };
function renderAdv(){
  const d = S.adv, wn = id => (d.workers.find(w => w.id === id) || {}).name || '(deleted)';
  const list = d.advances.slice().sort((a, b) => b.date.localeCompare(a.date));
  const total = list.reduce((s, a) => s + num(a.amount), 0);
  $('#view').innerHTML = `
  <div class="bar"><h2>Worker advance</h2><input type="month" value="${S.advMonth}" onchange="loadAdv(this.value)"><button class="primary" onclick="advModal()">+ Advance diya</button></div>
  <p class="small muted">Jis mahine diya, usi mahine ki salary se katega. Thekedar ka advance "Thekedar" tab mein 💵 Paisa diya se likho.</p>
  <div class="box"><h3>${monthLabel(S.advMonth)} — ${rs(total)}</h3>${list.length ? `<table><tr><th>Date</th><th>Worker</th><th class="num">Amount</th><th>Note</th><th></th></tr>
    ${list.map(a => `<tr><td>${esc(a.date)}</td><td>${esc(wn(a.workerId))}</td><td class="num"><b>${rs(a.amount)}</b></td><td class="small">${esc(a.note)}</td>
    <td><button class="sm del" onclick="delAdv('${a.id}')">Delete</button></td></tr>`).join('')}</table>` : '<div class="empty">Koi advance nahi.</div>'}</div>`;
}
window.advModal = () => {
  const ws = S.adv.workers.filter(w => w.active !== false).sort(byName);
  if (!ws.length) { toast('Pehle worker add karo.'); return; }
  openModal({title: 'Advance diya',
    body: `<label>Worker<select name="w">${ws.map(w => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select></label>
      <div class="two"><label>Amount ₹<input name="amt" type="number" min="1" step="1" required></label><label>Date<input name="date" type="date" value="${today()}" required></label></div>
      <label>Note<input name="note"></label>`,
    onSubmit: async f => {
      const amt = Math.round(num(val(f, 'amt'))); if (amt <= 0) return 'Amount daalo.';
      const date = val(f, 'date');
      bg(setDoc(doc(collection(db, 'advances')), {workerId: val(f, 'w'), amount: amt, date, note: val(f, 'note').trim().slice(0, 200), at: serverTimestamp()}));
      toast('✓ Saved'); loadAdv(date.slice(0, 7));
    }});
};
window.delAdv = id => { const a = S.adv.advances.find(x => x.id === id);
  confirmDelete('Advance ' + rs(a.amount), '', async () => { bg(deleteDoc(doc(db, 'advances', id))); toast('Deleted'); loadAdv(S.advMonth); }); };

/* ================= OWNER: WORKERS ================= */
async function fetchWorkers(){
  const [w, p] = await Promise.all([getDocs(collection(db, 'workers')), getDocs(collection(db, 'pay'))]);
  const pay = {}; p.docs.forEach(d => pay[d.id] = d.data());
  return w.docs.map(d => ({id: d.id, ...d.data(), ...(pay[d.id] || {})}));
}
window.loadWorkers = async () => { loading(); try { S.wl = await fetchWorkers(); if (S.tab === 'att:workers') renderWorkers(); } catch (e) { if (S.tab === 'att:workers') fail(e); } };
function renderWorkers(){
  const ws = S.wl.slice().sort((a, b) => (a.active === false) - (b.active === false) || byName(a, b));
  $('#view').innerHTML = `
  <div class="bar"><h2>Workers</h2><button class="primary" onclick="workerModal()">+ Naya worker</button></div>
  <p class="small muted">Head ko sirf naam aur kaam dikhta hai, salary nahi. Kaam chhod de toh <b>Inactive</b> karo, record bacha rahega.</p>
  <div class="box">${ws.length ? `<table><tr><th>Naam</th><th>Kaam</th><th>Pay</th><th class="num">OT/hr</th><th>Status</th><th></th></tr>
    ${ws.map(w => `<tr><td><b>${esc(w.name)}</b><div class="small muted">${esc(w.phone || '')}</div></td><td>${esc(w.role || '')}</td>
      <td>${rs(w.rate)}${w.payType === 'monthly' ? '/mo' : '/day'}</td><td class="num">${num(w.otRate) ? rs(w.otRate) : '—'}</td>
      <td>${w.active === false ? '<span class="pill p-grey">Inactive</span>' : '<span class="pill p-ok">Active</span>'}</td>
      <td><button class="sm" onclick="workerModal('${w.id}')">Edit</button><button class="sm" onclick="toggleActive('${w.id}')">${w.active === false ? 'Activate' : 'Inactive'}</button>
      <button class="sm del" onclick="delWorker('${w.id}')">Delete</button></td></tr>`).join('')}</table>` : '<div class="empty">Abhi koi worker nahi.</div>'}</div>`;
}
window.workerModal = id => {
  const w = id ? S.wl.find(x => x.id === id) : null;
  openModal({title: w ? 'Edit — ' + w.name : 'Naya worker',
    body: `<label>Naam<input name="nm" required value="${esc(w?.name)}"></label>
      <div class="two"><label>Kaam<input name="role" value="${esc(w?.role)}" placeholder="Winding, Assembly…"></label><label>Phone<input name="ph" type="tel" value="${esc(w?.phone)}"></label></div>
      <div class="two"><label>Pay type<select name="pt"><option value="daily" ${w?.payType !== 'monthly' ? 'selected' : ''}>Daily wage</option><option value="monthly" ${w?.payType === 'monthly' ? 'selected' : ''}>Monthly salary</option></select></label>
      <label>Rate ₹ (per day / month)<input name="rate" type="number" min="0" step="1" required value="${w ? esc(w.rate) : ''}"></label></div>
      <div class="two"><label>OT ₹ per hour<input name="ot" type="number" min="0" step="1" value="${w && num(w.otRate) ? esc(w.otRate) : ''}"></label><label>Joining date<input name="jd" type="date" value="${esc(w?.joined || '')}"></label></div>`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim(); if (!name) return 'Naam daalo.';
      if (S.wl.some(x => x.id !== w?.id && String(x.name).toLowerCase() === name.toLowerCase())) return 'Is naam ka worker pehle se hai. Naam ke saath kuch add karo (jaise "Ramesh 2").';
      const ref = w ? doc(db, 'workers', w.id) : doc(collection(db, 'workers'));
      const b = writeBatch(db);
      b.set(ref, {name: name.slice(0, 80), role: val(f, 'role').trim().slice(0, 60), active: w ? w.active !== false : true});
      b.set(doc(db, 'pay', ref.id), {payType: val(f, 'pt') === 'monthly' ? 'monthly' : 'daily', rate: Math.max(0, num(val(f, 'rate'))), otRate: Math.max(0, num(val(f, 'ot'))), phone: val(f, 'ph').trim().slice(0, 20), joined: val(f, 'jd')});
      bg(b.commit()); toast('✓ Saved'); loadWorkers();
    }});
};
window.toggleActive = id => { const w = S.wl.find(x => x.id === id); bg(setDoc(doc(db, 'workers', id), {active: w.active === false}, {merge: true})); loadWorkers(); };
window.delWorker = id => { const w = S.wl.find(x => x.id === id);
  confirmDelete(w.name, '<p class="small"><b>Uski saari attendance aur advance bhi delete hogi.</b> Sirf kaam chhoda hai toh Inactive karo.</p>', async () => {
    if (!navigator.onLine) throw new Error('Worker delete karne ke liye internet chahiye.');
    const [a, ad] = await Promise.all([getDocs(query(collection(db, 'attendance'), where('workerId', '==', id))), getDocs(query(collection(db, 'advances'), where('workerId', '==', id)))]);
    let sp = []; try { sp = (await getDocs(query(collection(db, 'sal_paid'), where('workerId', '==', id)))).docs.map(d => d.ref); } catch (e) {}
    const refs = [...sp, ...a.docs.map(d => d.ref), ...ad.docs.map(d => d.ref), doc(db, 'pay', id), doc(db, 'workers', id)];
    for (let i = 0; i < refs.length; i += 400) { const b = writeBatch(db); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); }
    toast('Deleted'); loadWorkers();
  }); };

/* ================= 💰 KUL DENA (owner): workers ki salary + thekedar ka baaki =================
   Worker: us mahine ki net salary − jo salary de di (sal_paid).  Thekedar: mahine ke aakhir tak ki kamai − ab tak jo bhi diya. */
const nextYm = ym => { let [y, m] = ym.split('-').map(Number); if (++m > 12) { m = 1; y++; } return y + '-' + pad(m); };
window.loadTotal = async ym => {
  if (!ym) return; loading(); S.totMonth = ym; S.tm = null;
  try {
    const [d, sp] = await Promise.all([fetchMonth(ym), getDocs(query(collection(db, 'sal_paid'), where('ym', '==', ym))).catch(e => { if (e.code === 'permission-denied') return null; throw e; })]);
    if (S.totMonth !== ym) return;
    d.paid = {}; d.noRules = !sp; if (sp) sp.docs.forEach(x => d.paid[x.data().workerId] = x.data()); S.tm = d; renderTotal();
  } catch (e) { if (S.tab === 'att:total') fail(e); }
};
const totRows = () => S.tm.workers.slice().sort(byName).map(w => { const s = summary(w, S.tm, S.totMonth), paid = num(S.tm.paid[w.id]?.amount); return {w, s, paid, left: Math.round(s.net) - paid}; }).filter(r => r.w.active !== false || r.s.marked);
function renderTotal(){
  if (S.tab !== 'att:total' || !S.tm || !S.thReady) return;
  loadOld(renderTotal);
  const ym = S.totMonth, now = ym === today().slice(0, 7), W = totRows(), T = thekList().map(t => ({t, b: book(t.id, nextYm(ym) + '-01', true)})), ready = T.every(x => x.b);
  const plus = x => Math.max(0, x), wL = W.reduce((a, r) => a + plus(r.left), 0), tL = ready ? Math.round(T.reduce((a, x) => a + plus(x.b.due), 0)) : null;
  const row = (name, parts, left, pay, warn = '') => `<div class="due"><div class="dl"><b>${name}</b><div class="small muted">${parts.filter((p, i) => !i || Math.round(p[1])).map(([l, v]) => `${l} ${v < 0 ? '−' : ''}${rs(Math.abs(v))}`).join(' · ')}</div>${warn ? `<div class="small bad">${warn}</div>` : ''}</div>
    <div class="dr">${left < 0 ? `<b class="bad">${rs(-left)}</b><span>zyada diya</span>` : left ? `<b class="ok">${rs(left)}</b><span>baaki</span>` : '<b class="muted">✓ ₹0</b><span>baaki nahi</span>'}</div><button class="sm okb" onclick="${pay}">💵 Diya</button></div>`;
  $('#view').innerHTML = `
  <div class="bar"><h2>💰 Kul dena — ${esc(monthLabel(ym))}</h2><input type="month" value="${ym}" max="${today().slice(0, 7)}" onchange="loadTotal(this.value)"></div>
  <div class="bigdue"><span>Kul kitna dena baaki hai</span><b>${tL === null ? '…' : rs(wL + tL)}</b><div><span>Workers <b>${rs(wL)}</b></span><span>+</span><span>Thekedar <b>${tL === null ? '…' : rs(tL)}</b></span></div></div>
  ${now ? '<p class="small muted">Mahina chal raha hai, isliye ye aaj tak ka hisaab hai. Roz ki attendance aur kaam se badhta rahega.</p>' : ''}
  ${S.tm.noRules ? '<div class="box warnbox small">Salary "Diya" likhne ke liye naye Firestore Rules (v15) publish karo.</div>' : ''}
  <div class="box"><h3 class="duh">🕒 Workers <b>${rs(wL)}</b></h3>${W.length ? W.map(r => row(esc(r.w.name), [['Salary + OT', r.s.base + r.s.otPay - r.s.cut], ['Advance', -r.s.adv], ['Diya', -r.paid]], r.left, `salModal('${r.w.id}')`)).join('') : '<div class="empty">Koi worker nahi. Workers tab mein jodo.</div>'}</div>
  <div class="box"><h3 class="duh">👷 Thekedar <b>${tL === null ? '…' : rs(tL)}</b></h3>${T.length ? T.map(({t, b}) => b ? row(`<a href="#" onclick="TK.khata('${t.id}');return false">${esc(t.name)}</a>`, [['Kul kamai', b.kamai], ['Purana baaki', b.open], ['Diya', -b.paid]], Math.round(b.due), `TK.payModal(null,'${t.id}')`, b.noRate ? fmt(b.noRate) + ' pieces ka rate nahi laga, wo nahi jude' : '') : `<div class="due"><b>${esc(t.name)}</b> …</div>`).join('') : '<div class="empty">Koi thekedar nahi.</div>'}
    <p class="small muted" style="margin-bottom:0">Thekedar ki kamai shuru se ${now ? 'aaj' : 'is mahine ke aakhir'} tak ki hai (purana baaki mila ke). Kisi ko zyada diya hua ho toh wo kul mein se nahi ghatata.</p></div>`;
}
window.salModal = wid => {
  const r = totRows().find(x => x.w.id === wid), ym = S.totMonth;
  openModal({title: '💵 ' + r.w.name + ' ko salary di', ok: 'Save',
    body: `<div class="ledger"><div><span>${esc(monthLabel(ym))} ki net salary</span><b>${rs(r.s.net)}</b></div>${r.paid ? `<div><span>Pehle de chuke</span><b>${rs(r.paid)}</b></div>` : ''}<div class="tot"><span>Baaki</span><b>${rs(Math.max(0, r.left))}</b></div></div>
      <label style="margin-top:10px">Abhi kitna diya ₹<input name="amt" type="number" min="0" step="1" inputmode="numeric" value="${Math.max(0, r.left) || ''}"></label>
      ${r.paid ? '<label class="tick"><input type="checkbox" name="z"> Galat likha tha: is mahine ka "Diya" 0 kar do</label>' : ''}
      <p class="small muted" style="margin-bottom:0">Mahine ke beech ka advance yahan nahi, "Worker advance" tab mein likho.</p>`,
    onSubmit: async f => {
      const ref = doc(db, 'sal_paid', ym + '_' + wid), z = !!f.elements.z?.checked, amt = Math.round(num(val(f, 'amt')));
      if (!z && amt <= 0) return 'Kitna diya, likho.';
      if (z) await deleteDoc(ref); else await setDoc(ref, {ym, workerId: wid, amount: r.paid + amt, date: today(), at: serverTimestamp()});
      if (S.totMonth === ym && S.tm) { if (z) delete S.tm.paid[wid]; else S.tm.paid[wid] = {amount: r.paid + amt}; }
      toast('✓ Saved'); renderTotal();
    }});
};

/* ================= section: Attendance + Thekedar ek saath ================= */
const own = ['owner'], th = Object.fromEntries(TH.tabs.map(t => [t.k, {...t, sec: 'th'}]));
function openDay(){ if (S.date === S.day0 && S.day0 !== today()) S.date = today(); S.day0 = today(); loadSettings(); watchDay(); }   // app raat bhar khuli rahe toh subah aaj ki date
export const SECTION = {key: 'att', label: 'Attendance', icon: '🕒', tabs: [
  {k: 'day', label: 'Attendance', roles: ['owner', 'head'], open: openDay},
  {k: 'total', label: '💰 Kul dena', roles: own, open: async () => { S.thReady = false; watchTh(() => { S.thReady = true; renderTotal(); }); await loadSettings(); loadTotal(S.totMonth); }},
  th.list, th.jobs, th.work, th.mine,
  {k: 'month', label: 'Salary report', roles: own, open: async () => { await loadSettings(); loadMonth(S.month); }},
  {k: 'adv', label: 'Worker advance', roles: own, open: () => loadAdv(S.advMonth)},
  {k: 'workers', label: 'Workers', roles: own, open: () => loadWorkers()},
  {k: 'log', label: 'Badlav', roles: own, open: () => loadLog(S.logMonth || S.month)}
]};
