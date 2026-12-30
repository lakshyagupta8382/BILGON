// BILGON — Thekedar: owner kaam assign karta hai → thekedar ke app mein dikhta hai → thekedar roz apna kiya hua kaam khud likhta hai (th_work) aur "poora" batata hai
import { CONFIG, F, db, $, esc, num, fmt, today, byName, byModel, sizeOf, alive, rs, r2, docs, toast, fail, S, isOwner, staff, openModal, val, trash, myEmail, toEmail, daysBetween, monthLabel } from './core.js';

const TK = {}; window.TK = TK;
const DEF_KAAM = ['Winding', 'Assembly', 'Wiring', 'Fitting', 'Testing', 'Painting', 'Packing'];
const st = {theks: [], jobs: [], models: [], work: [], pays: [], raw: [], rates: {}, ratesOk: false, payErr: false, old: null, oldFrom: '', kaam: DEF_KAAM, me: null, filter: 'open', wTh: '', wMonth: today().slice(0, 7)};
const thek = id => st.theks.find(t => t.id === id) || {name: '(thekedar hata diya)'};
const mine = col => F.query(F.collection(db, col), F.where('loginEmail', '==', myEmail()), F.where('deleted', '==', false));

function watch(after){
  const need = isOwner() ? ['t', 'j', 'm', 'w', 'o', 'p', 'r'] : staff() ? ['t', 'j', 'm', 'w', 'o'] : ['j', 'w', 'o', 't', 'p', 'r'];
  const got = {}; const done = k => { got[k] = 1; if (need.every(x => got[x])) after(); };
  F.getDoc(F.doc(db, 'meta', 'th_options')).then(d => { const k = d.exists() && d.data().kaam; if (Array.isArray(k) && k.length) st.kaam = k; done('o'); }).catch(() => done('o'));
  const on = (q, set, k) => S.unsubs.push(F.onSnapshot(q, s => { set(docs(s).filter(alive)); done(k); }, fail));
  if (staff()) {
    S.unsubs.push(F.onSnapshot(F.collection(db, 'thekedars'), s => { st.raw = docs(s); mergeRates(); moveRates(); done('t'); }, fail));
    if (isOwner()) S.unsubs.push(F.onSnapshot(F.collection(db, 'th_rates'), s => { const was = st.rates; st.rates = Object.fromEntries(docs(s).map(d => [d.id, d])); if (Object.keys(was).some(k => num(was[k].opening) !== num(st.rates[k]?.opening))) st.oldFrom = '';   /* purana data hata ho toh dobara gino */ st.ratesOk = s.metadata?.fromCache !== true; mergeRates(); moveRates(); done('r'); }, () => { st.rates = {}; st.ratesOk = false; done('r'); }));
    on(F.collection(db, 'th_jobs'), v => st.jobs = v, 'j');
    on(F.collection(db, 'models'), v => st.models = v.sort(byModel), 'm');
    // sirf pichhle ~4 mahine (ya chuna hua mahina) — purani entries roz download na hon, Firebase ki free limit bachi rahe
    const back = new Date(); back.setDate(back.getDate() - 120); const from = [back.toISOString().slice(0, 10), (st.wMonth || '9') + '-01'].sort()[0];
    on(F.query(F.collection(db, 'th_work'), F.where('date', '>=', from)), v => st.work = v, 'w'); st.from = from;
    if (isOwner()) on(F.collection(db, 'th_payments'), v => st.pays = v, 'p');   // advance / payment — sirf owner
  } else { on(mine('th_jobs'), v => st.jobs = v, 'j'); on(mine('th_work'), v => st.work = v, 'w');
    // apni kamai dekhne ke liye: apna rate + apna mila hua paisa (rules sirf apna hi dete hain)
    S.unsubs.push(F.onSnapshot(F.doc(db, 'thekedars', st.me.id), d => { const x = d.exists() ? {id: d.id, ...d.data()} : null; st.raw = x ? [x] : []; mergeRates(); if (x) st.me.catalog = x.catalog || []; done('t'); }, () => done('t')));
    S.unsubs.push(F.onSnapshot(F.doc(db, 'th_rates', st.me.id), d => { st.rates = d.exists() ? {[st.me.id]: d.data()} : {}; mergeRates(); done('r'); }, () => done('r')));
    S.unsubs.push(F.onSnapshot(F.query(F.collection(db, 'th_payments'), F.where('thekedarId', '==', st.me.id), F.where('deleted', '==', false)), s => { st.pays = docs(s); st.payErr = false; done('p'); }, () => { st.payErr = true; done('p'); }));
  }
}
/* ---- rate aur purana baaki alag collection (th_rates) mein: sirf owner + wahi thekedar padh sakta hai, head / store head nahi ---- */
function mergeRates(){ st.theks = st.raw.filter(alive).map(t => st.rates[t.id] ? {...t, rateHist: st.rates[t.id].rateHist || {}, opening: num(st.rates[t.id].opening)} : t).sort(byName); }
async function moveRates(){   // pehle rate thekedar ke card mein hi tha: ek baar mein alag taale mein shift
  if (!isOwner() || !st.ratesOk || st.moving) return;
  const list = st.raw.filter(t => ('rateHist' in t || 'opening' in t) && !st.rates[t.id]); if (!list.length) return; st.moving = true;
  try { const b = F.writeBatch(db); list.slice(0, 200).forEach(t => { b.set(F.doc(db, 'th_rates', t.id), {rateHist: t.rateHist || {}, opening: num(t.opening)}); b.update(F.doc(db, 'thekedars', t.id), {rateHist: F.deleteField(), opening: F.deleteField()}); }); await b.commit(); }
  catch (e) {} finally { st.moving = false; }
}
export async function thekedarMe(){
  const d = await F.getDoc(F.doc(db, 'th_logins', myEmail()));
  if (!d.exists()) return null;
  st.me = {id: d.data().thekedarId, name: d.data().name || 'Thekedar', catalog: d.data().catalog || []}; return st.me;
}

const pill = j => j.status === 'Done' ? '<span class="pill p-ok">✓ Poora</span>'
  : j.dueDate && j.dueDate < today() ? `<span class="pill p-bad">Late ${daysBetween(j.dueDate, today())} din</span>` : '<span class="pill p-info">Chal raha</span>';
/* ---- thekedar ke apne products: ped (tree) — Product › Range › Size. Har level pe owner order set karta hai ---- */
const nid = () => Math.random().toString(36).slice(2, 9);
const walk = (nodes, fn, path = []) => (nodes || []).forEach(n => { fn(n, path); walk(n.children, fn, [...path, n]); });
const pathTo = (nodes, id) => { let r = null; walk(nodes, (n, p) => { if (n.id === id) r = [...p, n]; }); return r; };
const countLeaves = nodes => { let c = 0; walk(nodes, n => { if (!(n.children || []).length) c++; }); return c; };
const catOf = tid => (S.role === 'thekedar' ? st.me?.catalog : thek(tid).catalog) || [];
/* ---- per piece rate: kisi bhi level pe (jaise "1-50 Amp" pe ₹12 = uske andar sab sizes ₹12); neeche wala rate upar wale se zyada pakka.
   Rate badla toh aaj se naya; purani entries purane rate pe ---- */
const rateAt = (h, date) => { h = (h || []).slice().sort((a, b) => a.from.localeCompare(b.from)); if (!h.length) return null; let r = h[0].rate; h.forEach(x => { if (x.from <= date) r = x.rate; }); return r === null || r === undefined ? null : num(r); };
const curRate = (t, key) => { const h = ((t.rateHist || {})[key] || []).slice().sort((a, b) => a.from.localeCompare(b.from)); return h.length && h[h.length - 1].rate !== null ? num(h[h.length - 1].rate) : null; };
const wMid = w => w.modelId || (w.jobId ? (st.jobs.find(j => j.id === w.jobId) || {}).modelId : '') || '';
export const earn = w => {
  const t = thek(w.thekedarId), rh = t.rateHist || {};
  for (const k of [...(w.path || [])].reverse()) { const r = rateAt(rh[k], w.date); if (r !== null) return r2(r * num(w.qty)); }
  const r = rateAt(rh[wMid(w)], w.date); return r === null ? null : r2(r * num(w.qty));   // purani entries (model wala rate)
};
const rateOf = w => { const e = earn(w); return e === null ? null : r2(e / (num(w.qty) || 1)); };
/* ---- poora khata (shuru se ab tak): purana baaki + kamai − diya = baaki ----
   Owner ki list sirf pichhle ~4 mahine live rakhti hai; usse purani entries ek hi baar aati hain (loadOld) */
export async function loadOld(after){
  if (st.oldFrom === st.from) return; const from = st.oldFrom = st.from; st.old = null;
  try { const v = docs(await F.getDocs(F.query(F.collection(db, 'th_work'), F.where('date', '<', from)))).filter(alive); if (st.oldFrom === from) st.old = v; }
  catch (e) { if (st.oldFrom === from) st.oldFrom = ''; toast('Purana hisaab load nahi hua. Internet dekh ke dobara kholo.', true); return; }
  after();
}
export const thekAll = () => st.raw.map(t => st.rates[t.id] ? {...t, rateHist: st.rates[t.id].rateHist, opening: st.rates[t.id].opening} : t), ratesReady = () => st.ratesOk && !st.raw.some(t => ('rateHist' in t || 'opening' in t) && !st.rates[t.id]);
export const watchTh = after => watch(after), thekList = () => st.theks;
export function book(tid, before = '', allPaid = false){   // before = 'YYYY-MM-01' → us din se pehle tak ka
  const isTh = S.role === 'thekedar'; if (!isTh && !st.old) return null;
  const ok = d => !before || String(d) < before;
  let kamai = 0, noRate = 0;
  (isTh ? st.work : [...st.old, ...st.work]).forEach(w => { if (w.thekedarId !== tid || !ok(w.date)) return; const e = earn(w); if (e === null) noRate += num(w.qty); else kamai += e; });
  const paid = r2(st.pays.filter(x => x.thekedarId === tid && (allPaid || ok(x.date))).reduce((a, x) => a + num(x.amount), 0)), open = num(thek(tid).opening);
  kamai = r2(kamai); return {open, kamai, paid, noRate, due: r2(open + kamai - paid)};
}
const dueTxt = d => d < 0 ? `<b class="bad">${rs(-d)} advance zyada</b>` : `<b class="${d > 0 ? 'ok' : ''}">${rs(d)}</b>`;
const logged = jid => st.work.filter(w => w.jobId === jid).reduce((a, w) => a + num(w.qty), 0);
const doneOf = j => Math.max(num(j.done), logged(j.id));
function card(j){
  const isTh = S.role === 'thekedar', dn = doneOf(j), pct = Math.min(100, Math.round(dn / (num(j.qty) || 1) * 100));
  return `<div class="ei"><div class="l1"><b>#${esc(j.no)} ${esc(j.title)}</b>${pill(j)}</div>
    <div class="l2"><span>${isTh ? '' : '👷 <b>' + esc(thek(j.thekedarId).name) + '</b> · '}${fmt(j.qty)} pcs · Kab tak: <b>${esc(j.dueDate || '—')}</b></span><span>${esc(j.issueDate || '')}</span></div>
    ${num(j.qty) ? `<div class="l2"><span>Ho gaye: <b>${fmt(dn)}</b> / ${fmt(j.qty)}</span></div><div class="bar2"><i style="width:${pct}%"></i></div>` : ''}
    ${j.note ? `<div class="small" style="margin-top:4px">📝 ${esc(j.note)}</div>` : ''}
    ${j.thNote ? `<div class="small muted">Thekedar: ${esc(j.thNote)}</div>` : ''}
    <div class="acts">${isTh
      ? (j.status === 'Open' ? `<button class="sm primary" onclick="TK.logModal(null,'${j.id}')">✍ Kaam likho</button><button class="sm okb" onclick="TK.finish('${j.id}')">✓ Poora ho gaya</button>` : '')
      : isOwner() ? (j.status === 'Open' ? `<button class="sm okb" onclick="TK.setStatus('${j.id}','Done')">✓ Poora</button><button class="sm" onclick="TK.jobModal('${j.id}')">Edit</button>` : `<button class="sm" onclick="TK.setStatus('${j.id}','Open')">Dobara kholo</button>`) + `<button class="sm del" onclick="TK.delJob('${j.id}')">Delete</button>` : ''}</div></div>`;
}

/* ================= KAAM (owner + head dekhte hain, owner assign karta hai) ================= */
TK.filter = v => { st.filter = v; renderJobs(); };
function renderJobs(){
  if (S.tab !== 'th:jobs') return;
  const open = st.jobs.filter(j => j.status === 'Open'), late = open.filter(j => j.dueDate && j.dueDate < today());
  const list = st.jobs.filter(j => st.filter === 'all' || (st.filter === 'open' ? j.status === 'Open' : j.status !== 'Open'))
    .sort((a, b) => (a.status === 'Open' ? 0 : 1) - (b.status === 'Open' ? 0 : 1) || String(a.dueDate || '9').localeCompare(String(b.dueDate || '9')) || num(b.no) - num(a.no));
  $('#view').innerHTML = `
  <div class="bar"><h2>👷 Thekedar ka kaam</h2>${isOwner() ? '<button class="primary" onclick="TK.jobModal()">+ Kaam do</button>' : ''}</div>
  <div class="kpis"><div><b>${open.length}</b><span>Chal rahe kaam</span></div><div><b class="${late.length ? 'bad' : ''}">${late.length}</b><span>Late</span></div></div>
  <div class="bar"><select onchange="TK.filter(this.value)" style="width:auto"><option value="open" ${st.filter === 'open' ? 'selected' : ''}>Chal rahe</option><option value="closed" ${st.filter === 'closed' ? 'selected' : ''}>Poore</option><option value="all" ${st.filter === 'all' ? 'selected' : ''}>Sab</option></select></div>
  <div class="box">${list.length ? `<div class="elist">${list.map(card).join('')}</div>` : `<div class="empty">Koi kaam nahi.${isOwner() ? ' "+ Kaam do" se thekedar ko kaam assign karo.' : ''}</div>`}</div>`;
}
TK.jobModal = id => {
  const j = id ? st.jobs.find(x => x.id === id) : null;
  if (!st.theks.length) { toast('Pehle "Thekedar" tab mein thekedar jodo.', true); return; }
  openModal({title: j ? 'Edit kaam #' + j.no : '👷 Thekedar ko kaam do',
    body: `<label>Thekedar<select name="tid">${st.theks.map(t => `<option value="${t.id}" ${t.id === j?.thekedarId ? 'selected' : ''}>${esc(t.name)}${t.kaam ? ' — ' + esc(t.kaam) : ''}</option>`).join('')}</select></label>
      <label>Model (optional)<select name="mid" onchange="TK.autoTitle(this)"><option value="">— Koi model nahi —</option>${st.models.filter(m => m.active !== false).map(m => `<option value="${m.id}" ${m.id === j?.modelId ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      <label>Kya kaam hai<input name="title" id="jTitle" required value="${esc(j?.title)}" placeholder="e.g. 5 kVA assembly / Transformer winding"></label>
      <div class="two"><label>Kitne pieces<input name="qty" type="number" min="0" step="1" value="${j ? esc(j.qty) : ''}"></label><label>Kab tak<input name="due" type="date" value="${esc(j?.dueDate || '')}"></label></div>
      <label>Note (thekedar ko dikhega)<input name="note" value="${esc(j?.note)}" placeholder="e.g. 20 piece pehle chahiye"></label>`,
    onSubmit: async f => {
      const t = thek(val(f, 'tid')), title = val(f, 'title').trim().slice(0, 80); if (!title) return 'Kaam likho.';
      const data = {thekedarId: t.id, loginEmail: t.loginEmail || '', modelId: val(f, 'mid'), title, qty: Math.max(0, Math.floor(num(val(f, 'qty')))), dueDate: val(f, 'due'), note: val(f, 'note').trim().slice(0, 200)};
      if (j) { await F.updateDoc(F.doc(db, 'th_jobs', j.id), data); toast('✓ Saved'); return; }
      const no = Math.max(0, ...st.jobs.map(x => num(x.no))) + 1;
      await F.setDoc(F.doc(F.collection(db, 'th_jobs')), {...data, no, issueDate: today(), status: 'Open', done: 0, thNote: '', deleted: false, at: F.serverTimestamp()});
      toast(`✓ Kaam #${no} ${t.name} ko diya${t.loginEmail ? ' — uske app mein dikh jayega' : ''}`);
    }});
};
TK.autoTitle = sel => { const t = $('#jTitle'); if (t && !t.value && sel.value) t.value = sel.selectedOptions[0].textContent + ' — assembly'; };
TK.setStatus = async (id, status) => { try { await F.updateDoc(F.doc(db, 'th_jobs', id), {status}); toast(status === 'Done' ? '✓ Poora mark kiya' : 'Dobara khula'); } catch (e) { toast(e.message, true); } };
TK.delJob = async id => { try { await trash('th_jobs', id, 'Kaam #' + st.jobs.find(x => x.id === id).no); } catch (e) { toast(e.message, true); } };

/* ================= THEKEDAR LIST (owner) ================= */
function renderTheks(){
  if (S.tab !== 'th:list') return;
  loadOld(renderTheks);
  const books = st.theks.map(t => book(t.id)), totDue = st.old ? r2(books.reduce((a, b) => a + Math.max(0, b.due), 0)) : null, totAdv = st.old ? r2(books.reduce((a, b) => a + Math.max(0, -b.due), 0)) : null;
  $('#view').innerHTML = `
  <div class="bar"><h2>Thekedar</h2><button class="primary" onclick="TK.thModal()">+ Naya thekedar</button></div>
  <p class="small muted">Login ID doge toh thekedar apne phone pe apna kaam dekh sakega, roz ka kiya hua kaam khud likh sakega aur "poora" bata sakega.</p>
  ${st.theks.length ? `<div class="kpis"><div><b>${totDue === null ? '…' : rs(totDue)}</b><span>Thekedaron ko dena baaki</span></div>${totAdv ? `<div><b class="bad">${rs(totAdv)}</b><span>Advance zyada diya hua</span></div>` : ''}</div>` : ''}
  <div class="box">${st.theks.length ? `<div class="elist">${st.theks.map((t, ti) => { const B = books[ti], js = st.jobs.filter(j => j.thekedarId === t.id && j.status === 'Open'), late = js.filter(j => j.dueDate && j.dueDate < today()).length;
    return `<div class="ei"><div class="l1"><b>${esc(t.name)}</b><span>${js.length} kaam chal rahe${late ? ` · <span class="bad">${late} late</span>` : ''}</span></div>
    <div class="l2"><span>${esc(t.kaam || '')}${t.phone ? ' · 📞 ' + esc(t.phone) : ''}</span><span>${t.loginEmail ? 'Login ✓' : 'Login nahi'}</span></div>
    <div class="small muted">🛠 ${(t.catalog || []).length ? (t.catalog || []).map(n => esc(n.name)).join(' · ') : 'Abhi koi product nahi'}</div>
    <div class="thm"><div><span>Kul kamai</span><b>${B ? rs(B.kamai) : '…'}</b></div><div><span>Diya</span><b>${B ? rs(B.paid) : '…'}</b></div><div><span>Baaki</span>${B ? dueTxt(B.due) : '<b>…</b>'}</div></div>
    ${B && B.open ? `<div class="small muted">${B.open < 0 ? 'Purana advance ' + rs(-B.open) + ' bhi baaki mein se kata hai' : 'Purana baaki ' + rs(B.open) + ' bhi baaki mein juda hai'}</div>` : ''}
    ${B && B.noRate ? `<div class="small bad">${fmt(B.noRate)} pieces ka rate nahi laga, wo kamai mein nahi jude. 🛠 Products mein ₹/pc daalo.</div>` : ''}
    <div class="acts"><button class="sm okb" onclick="TK.payModal(null,'${t.id}')">💵 Paisa diya</button><button class="sm" onclick="TK.khata('${t.id}')">Khata</button><button class="sm primary" onclick="TK.catModal('${t.id}')">🛠 Products${(t.catalog || []).length ? ' (' + countLeaves(t.catalog) + ')' : ''}</button><button class="sm" onclick="TK.thModal('${t.id}')">Edit</button><button class="sm del" onclick="TK.delTh('${t.id}')">Delete</button></div></div>`; }).join('')}</div>`
    : '<div class="empty">Abhi koi thekedar nahi.</div>'}</div>`;
}
TK.thModal = id => {
  const t = id ? st.theks.find(x => x.id === id) : null;
  openModal({title: t ? 'Edit — ' + t.name : 'Naya thekedar',
    body: `<label>Naam<input name="nm" required value="${esc(t?.name)}"></label>
      <div class="two"><label>Kaam<input name="kaam" value="${esc(t?.kaam)}" placeholder="Winding, Assembly…"></label><label>Phone<input name="ph" type="tel" value="${esc(t?.phone)}"></label></div>
      <label>Login ID (app ke liye)<input name="lid" value="${esc(String(t?.loginEmail || '').replace('@' + CONFIG.emailDomain, ''))}" placeholder="e.g. raju (sirf naam, @factory.com nahi)"></label>
      <p class="small muted" style="margin-top:-6px">Pehle Firebase → Authentication mein <b>id@${CONFIG.emailDomain}</b> + password bana lo.</p>
      <label>Purana baaki ₹ (app se pehle ka, optional)<input name="op" type="number" step="any" inputmode="decimal" value="${num(t?.opening) || ''}" placeholder="0"></label>
      <p class="small muted" style="margin-top:-6px">Thekedar ko pehle se dena hai toh rakam likho. Usne pehle se advance le rakha hai toh minus mein, jaise -2000.</p>
      <p class="small muted">Products aur rate: save karke thekedar ke card pe <b>🛠 Products</b> dabao.</p>`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim().slice(0, 80); if (!name) return 'Naam daalo.';
      const lid = val(f, 'lid').trim(), email = lid ? toEmail(lid) : '';
      if (email && st.theks.some(x => x.id !== t?.id && x.loginEmail === email)) return 'Ye login ID kisi aur ka hai.';
      const ref = t ? F.doc(db, 'thekedars', t.id) : F.doc(F.collection(db, 'thekedars'));
      const catalog = t?.catalog || [], rateHist = t?.rateHist || {};
      const b0 = F.writeBatch(db); b0.set(ref, {name, kaam: val(f, 'kaam').trim(), phone: val(f, 'ph').trim(), loginEmail: email, catalog, active: true, deleted: false});
      if (st.ratesOk) b0.set(F.doc(db, 'th_rates', ref.id), {rateHist, opening: r2(num(val(f, 'op')))}); else b0.update(ref, {rateHist, opening: r2(num(val(f, 'op')))});
      await b0.commit();
      if (t?.loginEmail && t.loginEmail !== email) await F.deleteDoc(F.doc(db, 'th_logins', t.loginEmail));
      if (email) await F.setDoc(F.doc(db, 'th_logins', email), {thekedarId: ref.id, name, catalog});
      if (t && t.loginEmail !== email) {   // purane kaam naye login pe dikhte rahein
        const rows = [...st.jobs.filter(j => j.thekedarId === t.id).map(j => ['th_jobs', j.id]), ...st.work.filter(w => w.thekedarId === t.id).map(w => ['th_work', w.id])];
        for (let i = 0; i < rows.length; i += 400) { const b = F.writeBatch(db); rows.slice(i, i + 400).forEach(([c, id]) => b.update(F.doc(db, c, id), {loginEmail: email})); await b.commit(); }
      }
      toast('✓ Saved');
    }});
};
TK.delTh = async id => {
  const t = st.theks.find(x => x.id === id);
  if (st.jobs.some(j => j.thekedarId === id && j.status === 'Open')) { toast('Iske kaam abhi chal rahe hain. Pehle unhe poora karo ya delete karo.', true); return; }
  try { await trash('thekedars', id, t.name); if (t.loginEmail) await F.deleteDoc(F.doc(db, 'th_logins', t.loginEmail)); } catch (e) { toast(e.message, true); }
};

/* ================= THEKEDAR KA APNA APP ================= */
function workRow(w, showTh){
  const canEdit = isOwner() || (S.role === 'thekedar' && w.by === 'thekedar');
  const job = w.jobId ? st.jobs.find(j => j.id === w.jobId) : null;
  const e = (isOwner() && showTh) || S.role === 'thekedar' ? earn(w) : null;
  return `<div class="ei"><div class="l1"><b>${esc(w.title)}</b><b>${fmt(w.qty)} pcs${e !== null ? ` · <span class="ok">${rs(e)}</span>` : ''}</b></div>
    <div class="l2"><span>${showTh ? '👷 <b>' + esc(thek(w.thekedarId).name) + '</b> · ' : ''}${esc(w.date)}${job ? ' · Kaam #' + esc(job.no) : ''}${w.by === 'owner' ? ' · Owner ne likha' : ''}</span></div>
    ${w.note ? `<div class="small muted">📝 ${esc(w.note)}</div>` : ''}
    ${canEdit ? `<div class="acts"><button class="sm" onclick="TK.logModal('${w.id}')">Edit</button>${isOwner() ? `<button class="sm del" onclick="TK.delWork('${w.id}')">Delete</button>` : ''}</div>` : ''}</div>`;
}
function renderMine(){
  if (S.tab !== 'th:mine') return;
  const open = st.jobs.filter(j => j.status === 'Open').sort((a, b) => String(a.dueDate || '9').localeCompare(String(b.dueDate || '9'))), done = st.jobs.filter(j => j.status !== 'Open').sort((a, b) => num(b.no) - num(a.no)).slice(0, 10);
  const ym = today().slice(0, 7), mw = st.work.filter(w => String(w.date).startsWith(ym)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const tdy = st.work.filter(w => w.date === today()).reduce((a, w) => a + num(w.qty), 0), mon = mw.reduce((a, w) => a + num(w.qty), 0);
  const me = st.me.id, B = book(me), monE = r2(mw.reduce((a, w) => a + (earn(w) || 0), 0)), got = st.pays.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $('#view').innerHTML = `
  <div class="bar"><h2>👷 Mera kaam</h2></div>
  <button class="primary wide" style="padding:14px;font-size:16px;margin-bottom:12px" onclick="TK.logModal()">✍ Aaj ka kaam likho</button>
  <div class="kpis"><div><b>${fmt(tdy)}</b><span>Aaj ke pieces</span></div><div><b>${fmt(mon)}</b><span>Is mahine ke pieces</span></div><div><b class="ok">${rs(monE)}</b><span>Is mahine ki kamai</span></div></div>
  <div class="box"><h3>💰 Mera paisa</h3><div class="ledger">
      ${B.open ? `<div><span>${B.open < 0 ? 'Purana advance' : 'Purana baaki'}</span><b>${B.open < 0 ? '−' : ''}${rs(Math.abs(B.open))}</b></div>` : ''}
      <div><span>Kul kamai (ab tak)</span><b>${rs(B.kamai)}</b></div>
      ${st.payErr ? '' : `<div><span>− Paisa mila</span><b>${rs(B.paid)}</b></div>
      <div class="tot"><span>${B.due < 0 ? 'Advance zyada liya hua' : 'Baaki milna hai'}</span><b class="${B.due < 0 ? 'bad' : 'ok'}">${rs(Math.abs(B.due))}</b></div>`}</div>
    ${st.payErr ? '<p class="small muted" style="margin-bottom:0">Kitna paisa mila, ye abhi nahi dikh raha. Owner se kaho.</p>' : ''}
    ${B.noRate ? `<p class="small bad" style="margin-bottom:0">${fmt(B.noRate)} pieces ka rate abhi nahi laga, isliye wo kamai mein nahi jude.</p>` : ''}
    ${got.length && !st.payErr ? `<div class="elist" style="margin-top:8px">${got.slice(0, 15).map(p => `<div class="ei"><div class="l1"><b>${p.type === 'Advance' ? '🟠 Advance' : '🟢 Payment'} · ${esc(p.date)}</b><b>${rs(p.amount)}</b></div>${p.note ? `<div class="small muted">📝 ${esc(p.note)}</div>` : ''}</div>`).join('')}</div>` : ''}</div>
  <div class="box"><h3>Karna hai (${open.length})</h3>${open.length ? `<div class="elist">${open.map(card).join('')}</div>` : '<div class="empty">Abhi koi kaam nahi.</div>'}</div>
  <div class="box"><h3>Mera likha hua kaam — ${esc(monthLabel(ym))}</h3>${mw.length ? `<div class="elist">${mw.slice(0, 40).map(w => workRow(w, false)).join('')}</div>` : '<div class="empty">Is mahine abhi kuch nahi likha. Upar "✍ Aaj ka kaam likho" dabao.</div>'}</div>
  ${done.length ? `<div class="box"><h3>Poore hue</h3><div class="elist">${done.map(card).join('')}</div></div>` : ''}`;
}

/* ================= ROZ KA KAAM (thekedar khud likhta hai; owner bhi likh sakta hai) ================= */
TK.logModal = (id, jobId) => {
  const w = id ? st.work.find(x => x.id === id) : null, isTh = S.role === 'thekedar';
  if (!isTh && !st.theks.length) { toast('Pehle "Thekedar" tab mein thekedar jodo.', true); return; }
  const tid0 = w?.thekedarId || (isTh ? st.me?.id : (st.wTh || st.theks[0].id));
  const jobsFor = tid => st.jobs.filter(j => j.thekedarId === tid && (j.status === 'Open' || j.id === w?.jobId));
  const one = jobsFor(tid0).filter(j => j.status === 'Open');
  const jid0 = w ? w.jobId : (jobId || (one.length === 1 ? one[0].id : ''));   // ek hi kaam chal raha ho toh wahi chuna hua
  const jobOpts = tid => jobsFor(tid).map(j => `<option value="${j.id}" ${j.id === jid0 ? 'selected' : ''}>#${esc(j.no)} ${esc(j.title)}</option>`).join('') + `<option value="" ${jid0 ? '' : 'selected'}>Bina assign kiya kaam (neeche chuno)</option>`;
  TR.tid = tid0; TR.pid = w && !w.jobId ? (w.pid || '') : ''; TR.at = [];
  openModal({title: w ? 'Edit — kiya hua kaam' : '✍ Kiya hua kaam likho',
    body: `${isTh ? '' : `<label>Thekedar<select name="tid" onchange="TK.logJobs(this.value)">${st.theks.map(t => `<option value="${t.id}" ${t.id === tid0 ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>`}
      <label>Kaunsa kaam<select name="jid" id="wJob" onchange="TK.logTitle()">${jobOpts(tid0)}</select></label>
      <div id="wTitleL">
        <div id="wTree"></div>
      </div>
      <div class="two"><label>Kitne pieces<input name="qty" type="number" min="1" step="1" required value="${w ? esc(w.qty) : ''}" inputmode="numeric"></label><label>Date<input name="date" type="date" max="${today()}" value="${esc(w?.date || today())}" required></label></div>
      <label>Note (optional)<input name="note" value="${esc(w?.note)}" placeholder="e.g. material kam pada"></label>`,
    onSubmit: async f => {
      const tid = isTh ? st.me?.id : val(f, 'tid'), t = isTh ? {id: tid, loginEmail: myEmail()} : thek(tid);
      const jid = val(f, 'jid'), job = jid ? st.jobs.find(j => j.id === jid) : null;
      const kaam = '', size = null, mid = job ? (job.modelId || '') : '';
      const p = job ? null : pathTo(catOf(tid), TR.pid);
      if (!job && !(p && !(p[p.length - 1].children || []).length)) return 'Kya banaya — poora chuno (aakhri option tak).';
      const pid = p ? p[p.length - 1].id : '', path = p ? p.map(n => n.id) : [];
      const title = (job ? job.title : (w && !w.jobId && w.pid === pid ? w.title : (p.length > 2 ? [p[0], p[p.length - 1]] : p).map(n => n.name).join(' › '))).slice(0, 80), qty = Math.floor(num(val(f, 'qty'))), date = val(f, 'date');
      if (qty <= 0) return 'Kitne pieces bane, likho.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) return 'Date sahi daalo (aage ki date nahi).';
      const data = {thekedarId: tid, loginEmail: t.loginEmail || '', date, jobId: jid, modelId: mid, pid, path, size, kaam, title, qty, note: val(f, 'note').trim().slice(0, 120), by: w ? w.by : (isTh ? 'thekedar' : 'owner'), at: F.serverTimestamp(), deleted: false};
      if (w) await F.setDoc(F.doc(db, 'th_work', w.id), data);
      else await F.setDoc(F.doc(F.collection(db, 'th_work')), data);
      toast(isTh ? '✓ Likh diya — owner ko dikh jayega' : '✓ Saved');
    }});
  TK.logTitle();
  TK.logJobs = tid => { $('#wJob').innerHTML = jobOpts(tid); TR.tid = tid; TR.pid = ''; TR.at = []; TK.logTitle(); };
};
/* ---- product picker: thekedar level-by-level chunta hai (jaise 1-300 Amp › 1-50 Amp › 1-10 Amp › 6 Amp) ---- */
const TR = {tid: '', pid: '', at: []};
TK.trDraw = () => {
  const box = $('#wTree'); if (!box) return;
  if ($('#wJob')?.value) { box.innerHTML = ''; return; }
  const cat = catOf(TR.tid);
  if (!cat.length) { box.innerHTML = `<div class="empty small">${S.role === 'thekedar' ? 'Owner ne abhi aapke products nahi banaye.' : 'Is thekedar ke products nahi bane — Thekedar tab → 🛠 Products.'}</div>`; return; }
  if (TR.pid) { const p = pathTo(cat, TR.pid); if (p) { box.innerHTML = `<div class="szsel">✓ <b>${p.map(n => esc(n.name)).join(' › ')}</b> <button type="button" class="sm" onclick="TK.trReset()">Badlo</button></div>`; return; } TR.pid = ''; }
  const path = TR.at.map(id => pathTo(cat, id)?.pop()).filter(Boolean), kids = path.length ? (path[path.length - 1].children || []) : cat;
  box.innerHTML = `<div class="szhd"><b>${path.length ? path.map(n => esc(n.name)).join(' › ') : 'Kya banaya?'}</b>${path.length ? ' <button type="button" class="sm" onclick="TK.trBack()">← Peeche</button>' : ''}</div>
    <div class="szg">${kids.map(n => `<button type="button" class="szb ${(n.children || []).length ? '' : 'n'}" onclick="TK.trGo('${n.id}')">${esc(n.name)}${(n.children || []).length ? ' ›' : ''}</button>`).join('')}</div>`;
};
TK.trGo = id => { const p = pathTo(catOf(TR.tid), id); if (!p) return; const n = p[p.length - 1]; if ((n.children || []).length) TR.at = p.map(x => x.id); else TR.pid = id; TK.trDraw(); };
TK.trBack = () => { TR.at.pop(); TK.trDraw(); };
TK.trReset = () => { const p = pathTo(catOf(TR.tid), TR.pid); TR.pid = ''; TR.at = p ? p.slice(0, -1).map(n => n.id) : []; TK.trDraw(); };

/* ================= 🛠 PRODUCTS EDITOR (owner): har thekedar ka apna ped, har level pe ↑↓, rate ================= */
const CE = {};
const cloneTree = n => JSON.parse(JSON.stringify(n || []));
const ceFind = id => { let r = null; const go = (arr, par) => arr.forEach((n, i) => { if (n.id === id) r = {n, arr, i, par}; go(n.children || [], n); }); go(CE.tree, null); return r; };
TK.catModal = tid => {
  const t = thek(tid); CE.tid = tid; CE.tree = cloneTree(t.catalog); CE.open = new Set(CE.tree.map(n => n.id)); CE.rates = {}; CE.rng = '';
  walk(CE.tree, n => { const r = curRate(t, n.id); if (r !== null) CE.rates[n.id] = r; });
  openModal({title: '🛠 ' + t.name + ' ke products', ok: 'Save',
    body: `<p class="small muted" style="margin-top:0">Jo ye thekedar banata hai, wahi yahan banao. Andar options bhi bana sakte ho (jaise 1-300 Amp › 1-50 Amp › 1-10 Amp › 6 Amp). ↑ ↓ se order — thekedar ko isi order mein dikhega. <b>₹/pc</b> kisi bhi level pe daalo, andar wale sab pe lagega (andar alag rate daaloge toh wo chalega).</p>
      <div id="catBox"></div>
      <div class="two" style="margin-top:8px"><input id="ceNew" placeholder="Naya product, e.g. 1-300 Amp Dimmer"><button type="button" class="primary" onclick="TK.ceAdd(null)">+ Product</button></div>`,
    onSubmit: async () => {
      document.querySelectorAll('#catBox input[data-name]').forEach(i => { const x = ceFind(i.dataset.name); if (x) x.n.name = i.value.trim().slice(0, 50) || x.n.name; });
      document.querySelectorAll('#catBox input[data-rate]').forEach(i => { const v = i.value.trim(); if (v === '') delete CE.rates[i.dataset.rate]; else CE.rates[i.dataset.rate] = r2(Math.max(0, num(v))); });
      const rateHist = JSON.parse(JSON.stringify(t.rateHist || {}));
      Object.entries(CE.rates).forEach(([k, r]) => { const h = rateHist[k] || [], last = h.length ? h.slice().sort((a, b) => a.from.localeCompare(b.from)).pop() : null;
        if (last && num(last.rate) === r) return; h.push({from: h.length ? today() : '2000-01-01', rate: r}); rateHist[k] = h; });   // pehla rate purani entries pe bhi
      walk(CE.tree, n => { if (!(n.id in CE.rates) && rateHist[n.id]?.length && curRate({rateHist}, n.id) !== null) { /* rate hataya: aaj se rate nahi */ rateHist[n.id].push({from: today(), rate: null}); } });
      const catalog = CE.tree, b = F.writeBatch(db);
      b.update(F.doc(db, 'thekedars', tid), {catalog});
      if (st.ratesOk) b.set(F.doc(db, 'th_rates', tid), {rateHist, opening: num(t.opening)}); else b.update(F.doc(db, 'thekedars', tid), {rateHist});
      if (t.loginEmail) b.set(F.doc(db, 'th_logins', t.loginEmail), {thekedarId: tid, name: t.name, catalog});   // thekedar ko rate nahi, sirf list
      await b.commit(); toast('✓ Products saved');
    }});
  TK.ceDraw();
};
function ceRow(n, depth){
  const kids = n.children || [], open = CE.open.has(n.id);
  return `<div class="cer" style="margin-left:${depth * 18}px">
    <button type="button" class="tg" onclick="TK.ceTog('${n.id}')">${kids.length ? (open ? '▾' : '▸') : '•'}</button>
    <input class="cen" data-name="${n.id}" value="${esc(n.name)}" onchange="TK.ceName('${n.id}',this.value)">
    <input class="cer-r" data-rate="${n.id}" type="number" min="0" step="any" inputmode="decimal" placeholder="₹/pc" value="${CE.rates[n.id] ?? ''}" onchange="TK.ceRate('${n.id}',this.value)">
    <button type="button" class="sm" title="Upar" onclick="TK.ceMove('${n.id}',-1)">↑</button><button type="button" class="sm" title="Neeche" onclick="TK.ceMove('${n.id}',1)">↓</button>
    <button type="button" class="sm" title="Andar option jodo" onclick="TK.ceKid('${n.id}')">＋</button>
    <button type="button" class="sm" title="Number range banao" onclick="TK.ceRng('${n.id}')">1-N</button>
    <button type="button" class="sm del" title="Hatao" onclick="TK.ceDel('${n.id}')">✕</button></div>
    ${CE.rng === n.id ? `<div class="cerng" style="margin-left:${depth * 18 + 26}px"><b class="small">Andar number range banao</b>
      <div class="rr"><input id="rgA" type="number" placeholder="Se (1)"><input id="rgB" type="number" placeholder="Tak (300)"><input id="rgU" placeholder="Unit (Amp)" value="${esc((n.name.match(/amp|kva|watt/i) || ['Amp'])[0])}"></div>
      <label class="ck" style="margin:6px 0"><input type="checkbox" id="rgBand" checked> Beech ki range bhi banao (50-50, phir 10-10)</label>
      <button type="button" class="primary sm" onclick="TK.ceRngGo('${n.id}')">Banao</button> <button type="button" class="sm" onclick="TK.ceRng('')">Cancel</button></div>` : ''}
    ${open ? kids.map(k => ceRow(k, depth + 1)).join('') : ''}`;
}
TK.ceDraw = () => { const b = $('#catBox'); if (b) b.innerHTML = CE.tree.length ? CE.tree.map(n => ceRow(n, 0)).join('') : '<div class="empty small">Abhi koi product nahi. Neeche naam likh ke + Product dabao.</div>'; };
TK.ceName = (id, v) => { const x = ceFind(id); if (x) x.n.name = v.trim().slice(0, 50) || x.n.name; };
TK.ceRate = (id, v) => { if (v.trim() === '') delete CE.rates[id]; else CE.rates[id] = r2(Math.max(0, num(v))); };
TK.ceTog = id => { CE.open.has(id) ? CE.open.delete(id) : CE.open.add(id); TK.ceDraw(); };
TK.ceMove = (id, d) => { const x = ceFind(id); if (!x) return; const j = x.i + d; if (j < 0 || j >= x.arr.length) return; [x.arr[x.i], x.arr[j]] = [x.arr[j], x.arr[x.i]]; TK.ceDraw(); };
TK.ceAdd = () => { const i = $('#ceNew'), v = i.value.trim().slice(0, 50); if (!v) return; const n = {id: nid(), name: v, children: []}; CE.tree.push(n); CE.open.add(n.id); i.value = ''; TK.ceDraw(); };
TK.ceKid = id => { const x = ceFind(id); if (!x) return; const k = {id: nid(), name: 'Naya option', children: []}; (x.n.children = x.n.children || []).push(k); CE.open.add(id); TK.ceDraw(); const i = document.querySelector(`#catBox input[data-name="${k.id}"]`); if (i) { i.focus(); i.select(); } };
TK.ceDel = id => { const x = ceFind(id); if (!x) return; if ((x.n.children || []).length && !confirm(x.n.name + ' aur uske andar ke saare options hatayein?')) return; x.arr.splice(x.i, 1); TK.ceDraw(); };
TK.ceRng = id => { CE.rng = id; if (id) CE.open.add(id); TK.ceDraw(); };
TK.ceRngGo = id => {
  const x = ceFind(id), a = Math.round(num($('#rgA').value)), b2 = Math.round(num($('#rgB').value)), u = $('#rgU').value.trim().slice(0, 10), band = $('#rgBand').checked;
  if (!x || !(b2 >= a) || b2 - a > 2000) { toast('Se / Tak sahi daalo (max 2000 numbers).', true); return; }
  const leaf = n => ({id: nid(), name: n + (u ? ' ' + u : ''), children: []});
  const build = (lo, hi) => { const span = hi - lo + 1, step = !band ? 1 : span > 100 ? 50 : span > 20 ? 10 : 1;
    if (step === 1) { const r = []; for (let n = lo; n <= hi; n++) r.push(leaf(n)); return r; }
    const r = []; for (let q = lo; q <= hi; q += step) { const e = Math.min(hi, q + step - 1); r.push({id: nid(), name: q + '-' + e + (u ? ' ' + u : ''), children: build(q, e)}); } return r; };
  x.n.children = [...(x.n.children || []), ...build(a, b2)]; CE.rng = ''; CE.open.add(id); TK.ceDraw();
};
TK.logTitle = () => { const j = $('#wJob'), l = $('#wTitleL'); if (j && l) l.style.display = j.value ? 'none' : ''; TK.trDraw(); };
TK.delWork = async id => { const w = st.work.find(x => x.id === id); try { await trash('th_work', id, w.title + ' (' + fmt(w.qty) + ' pcs)'); } catch (e) { toast(e.message, true); } };

/* ================= ROZ KA KAAM — owner / head report ================= */
TK.wf = (k, v) => { st[k] = v; if (k === 'wMonth') window.BILGON.reload(); else renderWork(); };
/* ================= ADVANCE / PAYMENT (sirf owner) =================
   Kamai (pieces × rate) − Advance − Payment = Dena baaki. Ek thekedar chuno toh pichhle mahino ka baaki bhi judta hai. */
const PTYPE = {Advance: 'Advance', Payment: 'Payment', Cut: 'Katauti'};
const paysIn = (tid, ym) => st.pays.filter(p => p.thekedarId === tid && String(p.date).startsWith(ym));
function moneyBox(ym, list){
  const tids = st.wTh ? [st.wTh] : [...new Set([...list.map(w => w.thekedarId), ...st.pays.filter(p => String(p.date).startsWith(ym)).map(p => p.thekedarId)])].sort((a, b) => String(thek(a).name).localeCompare(thek(b).name));
  const row = tid => { const k = r2(list.filter(w => w.thekedarId === tid).reduce((a, w) => a + (earn(w) || 0), 0)), ps = paysIn(tid, ym);
    const adv = ps.filter(p => p.type === 'Advance').reduce((a, p) => a + num(p.amount), 0), pay = ps.filter(p => p.type !== 'Advance').reduce((a, p) => a + num(p.amount), 0);
    return {k, adv, pay, bal: r2(k - adv - pay), ps}; };
  const head = `<div class="bar" style="margin:0 0 8px"><h3 style="margin:0">💰 Paisa — ${esc(monthLabel(ym))}</h3><button class="primary sm" onclick="TK.payModal()">+ Advance / Payment</button></div>`;
  if (!st.wTh) {
    if (!tids.length) return `<div class="box">${head}<div class="empty small">Is mahine na kamai, na advance.</div></div>`;
    const rows = tids.map(tid => [tid, row(tid)]);
    return `<div class="box">${head}<table><tr><th>Thekedar</th><th class="num">Kamai</th><th class="num">Advance</th><th class="num">Payment</th><th class="num">Ab kul baaki</th></tr>
      ${rows.map(([tid, r]) => `<tr><td><a href="#" onclick="TK.wf('wTh','${tid}');return false"><b>${esc(thek(tid).name)}</b></a></td><td class="num">${rs(r.k)}</td><td class="num">${r.adv ? '−' + rs(r.adv) : '—'}</td><td class="num">${r.pay ? '−' + rs(r.pay) : '—'}</td><td class="num">${st.old ? dueTxt(book(tid).due) : '…'}</td></tr>`).join('')}
      </table><p class="small muted" style="margin-bottom:0">Kamai, Advance, Payment is mahine ke hain. "Ab kul baaki" shuru se aaj tak ka hai. Poora khata dekhne ke liye naam pe click karo.</p></div>`;
  }
  const tid = st.wTh, r = row(tid), B0 = book(tid, ym + '-01'), op = B0 ? B0.due : null;
  const total = op === null ? null : r2(op + r.bal);
  return `<div class="box">${head}
    <div class="ledger">
      <div><span>Pichhle mahino ka baaki</span><b class="${op < 0 ? 'bad' : ''}">${op === null ? '…' : (op < 0 ? '−' + rs(-op) + ' (udhaar)' : rs(op))}</b></div>
      <div><span>+ Is mahine ki kamai</span><b>${rs(r.k)}</b></div>
      <div><span>− Advance diya</span><b>${r.adv ? rs(r.adv) : '—'}</b></div>
      <div><span>− Payment diya</span><b>${r.pay ? rs(r.pay) : '—'}</b></div>
      <div class="tot"><span>${total !== null && total < 0 ? 'Thekedar pe udhaar (advance zyada)' : 'Kul dena baaki'}</span><b class="${total !== null && total < 0 ? 'bad' : 'ok'}">${total === null ? '…' : rs(Math.abs(total))}</b></div>
    </div>
    ${r.ps.length ? `<div class="elist" style="margin-top:8px">${r.ps.sort((a, b) => String(b.date).localeCompare(a.date)).map(p => `<div class="ei"><div class="l1"><b>${p.type === 'Advance' ? '🟠 Advance' : '🟢 Payment'} · ${esc(p.date)}</b><b>${rs(p.amount)}</b></div>${p.note ? `<div class="small muted">📝 ${esc(p.note)}</div>` : ''}<div class="acts"><button class="sm" onclick="TK.payModal('${p.id}')">Edit</button><button class="sm del" onclick="TK.delPay('${p.id}')">Delete</button></div></div>`).join('')}</div>` : ''}</div>`;
}
TK.khata = tid => { st.wTh = tid; window.BILGON.open('th:work'); };
TK.payCalc = () => {   // "abhi baaki → dene ke baad"
  const f = $('#dlgForm'), el = $('#payInfo'); if (!f || !el) return;
  const tid = f.elements.tid.value, B = book(tid), amt = num(f.elements.amt.value), old = st.pays.find(x => x.id === el.dataset.id);
  if (!B) { el.innerHTML = 'Baaki nikal raha hun…'; return; }
  const now = r2(B.due + (old && old.thekedarId === tid ? num(old.amount) : 0));
  el.innerHTML = `<div><span>${old ? 'Isse pehle baaki' : 'Abhi baaki'}</span>${dueTxt(now)}</div>${amt > 0 ? `<div class="tot"><span>Dene ke baad baaki</span>${dueTxt(r2(now - amt))}</div>` : ''}`;
};
TK.payModal = (id, tidIn) => {
  const p = id ? st.pays.find(x => x.id === id) : null;
  if (!st.theks.length) { toast('Pehle thekedar jodo.', true); return; }
  const tid0 = p?.thekedarId || tidIn || st.wTh || st.theks[0].id, B = book(tid0), payDef = p ? p.type !== 'Advance' : !!(B && B.due > 0);
  openModal({title: p ? 'Edit — ' + (p.type === 'Advance' ? 'Advance' : 'Payment') : '💰 Advance / Payment diya',
    body: `<label>Thekedar<select name="tid" onchange="TK.payCalc()">${st.theks.map(t => `<option value="${t.id}" ${t.id === tid0 ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
      <label>Kya diya<select name="type"><option value="Advance" ${payDef ? '' : 'selected'}>Advance (kaam se pehle)</option><option value="Payment" ${payDef ? 'selected' : ''}>Payment (kaam ka paisa)</option></select></label>
      <div class="two"><label>Rakam ₹<input name="amt" type="number" min="1" step="any" inputmode="decimal" required value="${p ? esc(p.amount) : ''}" oninput="TK.payCalc()"></label><label>Date<input name="date" type="date" max="${today()}" value="${esc(p?.date || today())}" required></label></div>
      <label>Note (optional)<input name="note" value="${esc(p?.note)}" placeholder="e.g. cash / UPI / Diwali advance"></label>
      <div class="ledger" id="payInfo" data-id="${p ? p.id : ''}"></div>`,
    onSubmit: async f => {
      const amount = r2(num(val(f, 'amt'))), date = val(f, 'date');
      if (amount <= 0) return 'Rakam daalo.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) return 'Date sahi daalo.';
      const data = {thekedarId: val(f, 'tid'), type: val(f, 'type'), amount, date, note: val(f, 'note').trim().slice(0, 120), at: F.serverTimestamp(), deleted: false};
      if (p) await F.setDoc(F.doc(db, 'th_payments', p.id), data); else await F.setDoc(F.doc(F.collection(db, 'th_payments')), data);
      toast('✓ Saved');
    }});
  TK.payCalc();
  if (!st.old) loadOld(TK.payCalc);
};
TK.delPay = async id => { const p = st.pays.find(x => x.id === id); try { await trash('th_payments', id, (p.type === 'Advance' ? 'Advance ' : 'Payment ') + rs(p.amount)); } catch (e) { toast(e.message, true); } };

function renderWork(){
  if (S.tab !== 'th:work') return;
  if (isOwner()) loadOld(renderWork);
  const ym = st.wMonth || today().slice(0, 7);
  const list = st.work.filter(w => String(w.date).startsWith(ym) && (!st.wTh || w.thekedarId === st.wTh))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(thek(a.thekedarId).name).localeCompare(thek(b.thekedarId).name));
  const total = list.reduce((a, w) => a + num(w.qty), 0), todayQ = list.filter(w => w.date === today()).reduce((a, w) => a + num(w.qty), 0);
  const own = isOwner(), sum = {};   // thekedar → product → {q, e, rates}
  list.forEach(w => { const k = w.thekedarId, p = w.title, e = earn(w), r = rateOf(w);
    sum[k] = sum[k] || {}; const x = sum[k][p] = sum[k][p] || {q: 0, e: 0, rates: new Set(), noRate: 0, pid: w.pid || '', mid: wMid(w)};
    x.q += num(w.qty); if (e === null) x.noRate += num(w.qty); else { x.e += e; x.rates.add(r); } });
  const thList = Object.keys(sum).sort((a, b) => String(thek(a).name).localeCompare(thek(b).name));
  const allEarn = r2(list.reduce((a, w) => a + (earn(w) || 0), 0));
  const ord = {}; st.theks.forEach(t => { let i = 0; walk(t.catalog, n => { ord[n.id] = i++; }); });
  const mOrder = x => x.pid && ord[x.pid] !== undefined ? ord[x.pid] : 9999 + Math.max(0, st.models.findIndex(m => m.id === x.mid));
  $('#view').innerHTML = `
  <div class="bar"><h2>✍ Roz ka kaam</h2>${own ? '<button class="primary" onclick="TK.logModal()">+ Entry</button>' : ''}</div>
  <p class="small muted">Thekedar apne phone se roz jo kaam karta hai, woh yahan dikhta hai.</p>
  <div class="bar"><select onchange="TK.wf('wTh',this.value)" style="width:auto"><option value="">Sab thekedar</option>${st.theks.map(t => `<option value="${t.id}" ${t.id === st.wTh ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
    <input type="month" value="${ym}" max="${today().slice(0, 7)}" onchange="TK.wf('wMonth',this.value)" style="width:auto"></div>
  <div class="kpis"><div><b>${fmt(total)}</b><span>Is mahine ke pieces</span></div>${own ? `<div><b class="ok">${rs(allEarn)}</b><span>Is mahine ki kamai${st.wTh ? '' : ' (sab thekedar)'}</span></div>` : ''}<div><b>${fmt(todayQ)}</b><span>Aaj ke pieces</span></div><div><b>${list.length}</b><span>Entries</span></div></div>
  ${thList.length ? `<div class="box"><h3>Hisaab — ${esc(monthLabel(ym))}</h3><table><tr><th>Thekedar</th><th>Product</th><th class="num">Pieces</th>${own ? '<th class="num">Rate</th><th class="num">Kamai</th>' : ''}</tr>
    ${thList.map(tid => { const ps = Object.entries(sum[tid]).sort((a, b) => mOrder(a[1]) - mOrder(b[1]) || a[0].localeCompare(b[0], undefined, {numeric: true})), tq = ps.reduce((a, [, x]) => a + x.q, 0), te = r2(ps.reduce((a, [, x]) => a + x.e, 0)), miss = ps.some(([, x]) => x.noRate);
      return ps.map(([p, x], i) => `<tr><td>${i ? '' : '<b>' + esc(thek(tid).name) + '</b>'}</td><td>${esc(p)}</td><td class="num">${fmt(x.q)}</td>${own ? `<td class="num">${x.rates.size ? [...x.rates].map(r => rs(r)).join(' / ') : '<span class="bad small">rate nahi</span>'}</td><td class="num">${x.e ? rs(r2(x.e)) : '—'}</td>` : ''}</tr>`).join('')
        + `<tr class="tot"><td></td><td><b>Kul — ${esc(thek(tid).name)}</b></td><td class="num"><b>${fmt(tq)}</b></td>${own ? `<td></td><td class="num"><b class="ok">${rs(te)}</b>${miss ? '<div class="small bad">kuch ka rate nahi</div>' : ''}</td>` : ''}</tr>`; }).join('')}</table>
    ${own ? '<p class="small muted" style="margin-bottom:0">Rate: Thekedar tab → thekedar ke card pe 🛠 Products → ₹ / piece. "rate nahi" wale ka rate daalo, kamai apne aap jud jayegi.</p>' : ''}</div>` : ''}
  ${own ? moneyBox(ym, list) : ''}
  <div class="box"><h3>Entries</h3>${list.length ? `<div class="elist">${list.map(w => workRow(w, true)).join('')}</div>` : '<div class="empty">Is mahine koi entry nahi.</div>'}</div>`;
}
TK.finish = id => {
  const j = st.jobs.find(x => x.id === id);
  openModal({title: '✓ #' + j.no + ' poora ho gaya?', ok: 'Haan, poora',
    body: `<p style="margin-top:0">${esc(j.title)}${num(j.qty) ? ' — ' + fmt(j.qty) + ' pcs' : ''}</p><label>Note (optional)<input name="n" value="${esc(j.thNote)}"></label>`,
    onSubmit: async f => { await F.updateDoc(F.doc(db, 'th_jobs', j.id), {status: 'Done', done: Math.max(num(j.done), num(j.qty)), thNote: val(f, 'n').trim().slice(0, 120), doneAt: F.serverTimestamp()}); toast('✓ Owner ko bata diya'); }});
};

export const SECTION = {key: 'th', label: 'Thekedar', icon: '👷', tabs: [
  {k: 'jobs', label: 'Thekedar ka kaam', roles: ['owner', 'head', 'store'], open: () => watch(renderJobs)},
  {k: 'work', label: 'Thekedar ki entry', roles: ['owner', 'head', 'store'], open: () => watch(renderWork)},
  {k: 'list', label: 'Thekedar', roles: ['owner'], open: () => watch(renderTheks)},
  {k: 'mine', label: 'Mera kaam', roles: ['thekedar'], open: () => watch(renderMine)}
]};
