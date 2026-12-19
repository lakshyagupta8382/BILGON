// BILGON — Thekedar (simple): owner kaam assign karta hai → thekedar ke app mein dikhta hai → thekedar "kitna hua / poora" batata hai
import { CONFIG, F, db, $, esc, num, fmt, today, byName, alive, docs, toast, fail, S, isOwner, staff, openModal, val, trash, myEmail, toEmail, daysBetween } from './core.js';

const TK = {}; window.TK = TK;
const st = {theks: [], jobs: [], models: [], me: null, filter: 'open'};
const thek = id => st.theks.find(t => t.id === id) || {name: '(thekedar hata diya)'};
const mine = col => F.query(F.collection(db, col), F.where('loginEmail', '==', myEmail()), F.where('deleted', '==', false));

function watch(after){
  const need = staff() ? ['t', 'j', 'm'] : ['j'];
  const got = {}; const done = k => { got[k] = 1; if (need.every(x => got[x])) after(); };
  const on = (q, set, k) => S.unsubs.push(F.onSnapshot(q, s => { set(docs(s).filter(alive)); done(k); }, fail));
  if (staff()) {
    on(F.collection(db, 'thekedars'), v => st.theks = v.sort(byName), 't');
    on(F.collection(db, 'th_jobs'), v => st.jobs = v, 'j');
    on(F.collection(db, 'models'), v => st.models = v.sort(byName), 'm');
  } else on(mine('th_jobs'), v => st.jobs = v, 'j');
}
export async function thekedarMe(){
  const d = await F.getDoc(F.doc(db, 'th_logins', myEmail()));
  if (!d.exists()) return null;
  st.me = {id: d.data().thekedarId, name: d.data().name || 'Thekedar'}; return st.me;
}

const pill = j => j.status === 'Done' ? '<span class="pill p-ok">✓ Poora</span>'
  : j.dueDate && j.dueDate < today() ? `<span class="pill p-bad">Late ${daysBetween(j.dueDate, today())} din</span>` : '<span class="pill p-info">Chal raha</span>';
function card(j){
  const isTh = S.role === 'thekedar', pct = Math.min(100, Math.round(num(j.done) / (num(j.qty) || 1) * 100));
  return `<div class="ei"><div class="l1"><b>#${esc(j.no)} ${esc(j.title)}</b>${pill(j)}</div>
    <div class="l2"><span>${isTh ? '' : '👷 <b>' + esc(thek(j.thekedarId).name) + '</b> · '}${fmt(j.qty)} pcs · Kab tak: <b>${esc(j.dueDate || '—')}</b></span><span>${esc(j.issueDate || '')}</span></div>
    ${num(j.qty) ? `<div class="l2"><span>Ho gaye: <b>${fmt(j.done || 0)}</b> / ${fmt(j.qty)}</span></div><div class="bar2"><i style="width:${pct}%"></i></div>` : ''}
    ${j.note ? `<div class="small" style="margin-top:4px">📝 ${esc(j.note)}</div>` : ''}
    ${j.thNote ? `<div class="small muted">Thekedar: ${esc(j.thNote)}</div>` : ''}
    <div class="acts">${isTh
      ? (j.status === 'Open' ? `<button class="sm" onclick="TK.progress('${j.id}')">✋ Kitna hua</button><button class="sm okb" onclick="TK.finish('${j.id}')">✓ Poora ho gaya</button>` : '')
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
  $('#view').innerHTML = `
  <div class="bar"><h2>Thekedar</h2><button class="primary" onclick="TK.thModal()">+ Naya thekedar</button></div>
  <p class="small muted">Login ID doge toh thekedar apne phone pe apna kaam dekh sakega aur "kitna hua / poora" bata sakega.</p>
  <div class="box">${st.theks.length ? `<div class="elist">${st.theks.map(t => { const js = st.jobs.filter(j => j.thekedarId === t.id && j.status === 'Open'), late = js.filter(j => j.dueDate && j.dueDate < today()).length;
    return `<div class="ei"><div class="l1"><b>${esc(t.name)}</b><span>${js.length} kaam chal rahe${late ? ` · <span class="bad">${late} late</span>` : ''}</span></div>
    <div class="l2"><span>${esc(t.kaam || '')}${t.phone ? ' · 📞 ' + esc(t.phone) : ''}</span><span>${t.loginEmail ? 'Login ✓' : 'Login nahi'}</span></div>
    <div class="acts"><button class="sm" onclick="TK.thModal('${t.id}')">Edit</button><button class="sm del" onclick="TK.delTh('${t.id}')">Delete</button></div></div>`; }).join('')}</div>`
    : '<div class="empty">Abhi koi thekedar nahi.</div>'}</div>`;
}
TK.thModal = id => {
  const t = id ? st.theks.find(x => x.id === id) : null;
  openModal({title: t ? 'Edit — ' + t.name : 'Naya thekedar',
    body: `<label>Naam<input name="nm" required value="${esc(t?.name)}"></label>
      <div class="two"><label>Kaam<input name="kaam" value="${esc(t?.kaam)}" placeholder="Winding, Assembly…"></label><label>Phone<input name="ph" type="tel" value="${esc(t?.phone)}"></label></div>
      <label>Login ID (app ke liye)<input name="lid" value="${esc(String(t?.loginEmail || '').replace('@' + CONFIG.emailDomain, ''))}" placeholder="e.g. 98xxxxxxxx"></label>
      <p class="small muted" style="margin-top:-6px">Pehle Firebase → Authentication mein <b>id@${CONFIG.emailDomain}</b> + password bana lo.</p>`,
    onSubmit: async f => {
      const name = val(f, 'nm').trim().slice(0, 80); if (!name) return 'Naam daalo.';
      const lid = val(f, 'lid').trim(), email = lid ? toEmail(lid) : '';
      if (email && st.theks.some(x => x.id !== t?.id && x.loginEmail === email)) return 'Ye login ID kisi aur ka hai.';
      const ref = t ? F.doc(db, 'thekedars', t.id) : F.doc(F.collection(db, 'thekedars'));
      await F.setDoc(ref, {name, kaam: val(f, 'kaam').trim(), phone: val(f, 'ph').trim(), loginEmail: email, active: true, deleted: false});
      if (t?.loginEmail && t.loginEmail !== email) await F.deleteDoc(F.doc(db, 'th_logins', t.loginEmail));
      if (email) await F.setDoc(F.doc(db, 'th_logins', email), {thekedarId: ref.id, name});
      if (t && t.loginEmail !== email) {   // purane kaam naye login pe dikhte rahein
        const js = st.jobs.filter(j => j.thekedarId === t.id);
        for (let i = 0; i < js.length; i += 400) { const b = F.writeBatch(db); js.slice(i, i + 400).forEach(j => b.update(F.doc(db, 'th_jobs', j.id), {loginEmail: email})); await b.commit(); }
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
function renderMine(){
  if (S.tab !== 'th:mine') return;
  const open = st.jobs.filter(j => j.status === 'Open').sort((a, b) => String(a.dueDate || '9').localeCompare(String(b.dueDate || '9'))), done = st.jobs.filter(j => j.status !== 'Open').sort((a, b) => num(b.no) - num(a.no)).slice(0, 10);
  $('#view').innerHTML = `
  <div class="bar"><h2>👷 Mera kaam</h2></div>
  <div class="box"><h3>Karna hai (${open.length})</h3>${open.length ? `<div class="elist">${open.map(card).join('')}</div>` : '<div class="empty">Abhi koi kaam nahi.</div>'}</div>
  ${done.length ? `<div class="box"><h3>Poore hue</h3><div class="elist">${done.map(card).join('')}</div></div>` : ''}`;
}
TK.progress = id => {
  const j = st.jobs.find(x => x.id === id);
  openModal({title: '✋ #' + j.no + ' ' + j.title,
    body: `<label>Ab tak kitne ho gaye${num(j.qty) ? ' (kul ' + fmt(j.qty) + ')' : ''}<input name="d" type="number" min="0" step="1" value="${num(j.done) || ''}" required></label><label>Note (material kam hai, etc.)<input name="n" value="${esc(j.thNote)}"></label>`,
    onSubmit: async f => {
      const d = Math.floor(num(val(f, 'd'))); if (d < 0 || (num(j.qty) && d > num(j.qty))) return `0 se ${fmt(j.qty)} ke beech daalo.`;
      await F.updateDoc(F.doc(db, 'th_jobs', j.id), {done: d, thNote: val(f, 'n').trim().slice(0, 120)}); toast('✓ Owner ko dikh jayega');
    }});
};
TK.finish = id => {
  const j = st.jobs.find(x => x.id === id);
  openModal({title: '✓ #' + j.no + ' poora ho gaya?', ok: 'Haan, poora',
    body: `<p style="margin-top:0">${esc(j.title)}${num(j.qty) ? ' — ' + fmt(j.qty) + ' pcs' : ''}</p><label>Note (optional)<input name="n" value="${esc(j.thNote)}"></label>`,
    onSubmit: async f => { await F.updateDoc(F.doc(db, 'th_jobs', j.id), {status: 'Done', done: num(j.qty), thNote: val(f, 'n').trim().slice(0, 120), doneAt: F.serverTimestamp()}); toast('✓ Owner ko bata diya'); }});
};

export const SECTION = {key: 'th', label: 'Thekedar', icon: '👷', tabs: [
  {k: 'jobs', label: 'Kaam', roles: ['owner', 'head'], open: () => watch(renderJobs)},
  {k: 'list', label: 'Thekedar', roles: ['owner'], open: () => watch(renderTheks)},
  {k: 'mine', label: 'Mera kaam', roles: ['thekedar'], open: () => watch(renderMine)}
]};
