// BILGON — Thekedar: owner kaam assign karta hai → thekedar ke app mein dikhta hai → thekedar roz apna kiya hua kaam khud likhta hai (th_work) aur "poora" batata hai
import { CONFIG, F, db, $, esc, num, fmt, today, byName, alive, docs, toast, fail, S, isOwner, staff, openModal, val, trash, myEmail, toEmail, daysBetween, monthLabel } from './core.js';

const TK = {}; window.TK = TK;
const DEF_KAAM = ['Winding', 'Assembly', 'Wiring', 'Fitting', 'Testing', 'Painting', 'Packing'];
const st = {theks: [], jobs: [], models: [], work: [], kaam: DEF_KAAM, me: null, filter: 'open', wTh: '', wMonth: today().slice(0, 7)};
const thek = id => st.theks.find(t => t.id === id) || {name: '(thekedar hata diya)'};
const mine = col => F.query(F.collection(db, col), F.where('loginEmail', '==', myEmail()), F.where('deleted', '==', false));

function watch(after){
  const need = staff() ? ['t', 'j', 'm', 'w', 'o'] : ['j', 'w', 'm', 'o'];
  const got = {}; const done = k => { got[k] = 1; if (need.every(x => got[x])) after(); };
  F.getDoc(F.doc(db, 'meta', 'th_options')).then(d => { const k = d.exists() && d.data().kaam; if (Array.isArray(k) && k.length) st.kaam = k; done('o'); }).catch(() => done('o'));
  const on = (q, set, k) => S.unsubs.push(F.onSnapshot(q, s => { set(docs(s).filter(alive)); done(k); }, fail));
  if (staff()) {
    on(F.collection(db, 'thekedars'), v => st.theks = v.sort(byName), 't');
    on(F.collection(db, 'th_jobs'), v => st.jobs = v, 'j');
    on(F.collection(db, 'models'), v => st.models = v.sort(byName), 'm');
    on(F.collection(db, 'th_work'), v => st.work = v, 'w');
  } else { on(mine('th_jobs'), v => st.jobs = v, 'j'); on(mine('th_work'), v => st.work = v, 'w'); on(F.collection(db, 'models'), v => st.models = v.sort(byName), 'm'); }
}
export async function thekedarMe(){
  const d = await F.getDoc(F.doc(db, 'th_logins', myEmail()));
  if (!d.exists()) return null;
  st.me = {id: d.data().thekedarId, name: d.data().name || 'Thekedar'}; return st.me;
}

const pill = j => j.status === 'Done' ? '<span class="pill p-ok">✓ Poora</span>'
  : j.dueDate && j.dueDate < today() ? `<span class="pill p-bad">Late ${daysBetween(j.dueDate, today())} din</span>` : '<span class="pill p-info">Chal raha</span>';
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
  $('#view').innerHTML = `
  <div class="bar"><h2>Thekedar</h2><button class="primary" onclick="TK.thModal()">+ Naya thekedar</button></div>
  <div class="box"><div class="bar" style="margin:0"><b style="margin-right:auto">Kaam ke options</b><button class="sm" onclick="TK.kaamModal()">Edit</button></div>
    <div class="small muted" style="margin-top:6px">${st.kaam.map(esc).join(' · ')}</div></div>
  <p class="small muted">Login ID doge toh thekedar apne phone pe apna kaam dekh sakega, roz ka kiya hua kaam khud likh sakega aur "poora" bata sakega.</p>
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
      <label>Login ID (app ke liye)<input name="lid" value="${esc(String(t?.loginEmail || '').replace('@' + CONFIG.emailDomain, ''))}" placeholder="e.g. raju (sirf naam, @factory.com nahi)"></label>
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
        const rows = [...st.jobs.filter(j => j.thekedarId === t.id).map(j => ['th_jobs', j.id]), ...st.work.filter(w => w.thekedarId === t.id).map(w => ['th_work', w.id])];
        for (let i = 0; i < rows.length; i += 400) { const b = F.writeBatch(db); rows.slice(i, i + 400).forEach(([c, id]) => b.update(F.doc(db, c, id), {loginEmail: email})); await b.commit(); }
      }
      toast('✓ Saved');
    }});
};
TK.kaamModal = () => openModal({title: 'Kaam ke options',
  body: `<p class="small muted" style="margin-top:0">Thekedar "Kya kaam kiya" mein inme se chunega. Har line pe ek kaam.</p><label>Options<textarea name="k" rows="8">${esc(st.kaam.join('\n'))}</textarea></label>`,
  onSubmit: async f => {
    const k = [...new Set(val(f, 'k').split(/\n|,/).map(x => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 40);
    if (!k.length) return 'Kam se kam ek kaam likho.';
    await F.setDoc(F.doc(db, 'meta', 'th_options'), {kaam: k}); st.kaam = k; renderTheks(); toast('✓ Saved');
  }});
TK.delTh = async id => {
  const t = st.theks.find(x => x.id === id);
  if (st.jobs.some(j => j.thekedarId === id && j.status === 'Open')) { toast('Iske kaam abhi chal rahe hain. Pehle unhe poora karo ya delete karo.', true); return; }
  try { await trash('thekedars', id, t.name); if (t.loginEmail) await F.deleteDoc(F.doc(db, 'th_logins', t.loginEmail)); } catch (e) { toast(e.message, true); }
};

/* ================= THEKEDAR KA APNA APP ================= */
function workRow(w, showTh){
  const canEdit = isOwner() || (S.role === 'thekedar' && w.by === 'thekedar');
  const job = w.jobId ? st.jobs.find(j => j.id === w.jobId) : null;
  return `<div class="ei"><div class="l1"><b>${esc(w.title)}</b><b>${fmt(w.qty)} pcs</b></div>
    <div class="l2"><span>${showTh ? '👷 <b>' + esc(thek(w.thekedarId).name) + '</b> · ' : ''}${esc(w.date)}${job ? ' · Kaam #' + esc(job.no) : ''}${w.by === 'owner' ? ' · Owner ne likha' : ''}</span></div>
    ${w.note ? `<div class="small muted">📝 ${esc(w.note)}</div>` : ''}
    ${canEdit ? `<div class="acts"><button class="sm" onclick="TK.logModal('${w.id}')">Edit</button>${isOwner() ? `<button class="sm del" onclick="TK.delWork('${w.id}')">Delete</button>` : ''}</div>` : ''}</div>`;
}
function renderMine(){
  if (S.tab !== 'th:mine') return;
  const open = st.jobs.filter(j => j.status === 'Open').sort((a, b) => String(a.dueDate || '9').localeCompare(String(b.dueDate || '9'))), done = st.jobs.filter(j => j.status !== 'Open').sort((a, b) => num(b.no) - num(a.no)).slice(0, 10);
  const ym = today().slice(0, 7), mw = st.work.filter(w => String(w.date).startsWith(ym)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const tdy = st.work.filter(w => w.date === today()).reduce((a, w) => a + num(w.qty), 0), mon = mw.reduce((a, w) => a + num(w.qty), 0);
  $('#view').innerHTML = `
  <div class="bar"><h2>👷 Mera kaam</h2></div>
  <button class="primary wide" style="padding:14px;font-size:16px;margin-bottom:12px" onclick="TK.logModal()">✍ Aaj ka kaam likho</button>
  <div class="kpis"><div><b>${fmt(tdy)}</b><span>Aaj ke pieces</span></div><div><b>${fmt(mon)}</b><span>Is mahine ke pieces</span></div></div>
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
  const jobOpts = tid => jobsFor(tid).map(j => `<option value="${j.id}" ${j.id === jid0 ? 'selected' : ''}>#${esc(j.no)} ${esc(j.title)}</option>`).join('') + `<option value="" ${jid0 ? '' : 'selected'}>Naya / doosra kaam (neeche chuno)</option>`;
  const k0 = w && !w.jobId ? (w.kaam || '') : '', kIn = !k0 || st.kaam.includes(k0);
  const prods = st.models.filter(m => m.active !== false || m.id === w?.modelId);
  openModal({title: w ? 'Edit — kiya hua kaam' : '✍ Kiya hua kaam likho',
    body: `${isTh ? '' : `<label>Thekedar<select name="tid" onchange="TK.logJobs(this.value)">${st.theks.map(t => `<option value="${t.id}" ${t.id === tid0 ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>`}
      <label>Kaunsa kaam<select name="jid" id="wJob" onchange="TK.logTitle()">${jobOpts(tid0)}</select></label>
      <div id="wTitleL">
        <label>Kaunsa product<select name="mid"><option value="">— Koi product nahi —</option>${prods.map(m => `<option value="${m.id}" ${w && !w.jobId && m.id === w.modelId ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
        <label>Kya kaam kiya<select name="kaam" id="wKaam" onchange="TK.logOther()"><option value="">— Chuno —</option>${st.kaam.map(k => `<option ${k === k0 ? 'selected' : ''}>${esc(k)}</option>`).join('')}<option value="__other" ${kIn ? '' : 'selected'}>Kuch aur (likho)</option></select></label>
        <label id="wOtherL">Kaam likho<input name="other" id="wOther" value="${kIn ? '' : esc(k0)}" placeholder="e.g. Soldering"></label>
      </div>
      <div class="two"><label>Kitne pieces<input name="qty" type="number" min="1" step="1" required value="${w ? esc(w.qty) : ''}" inputmode="numeric"></label><label>Date<input name="date" type="date" max="${today()}" value="${esc(w?.date || today())}" required></label></div>
      <label>Note (optional)<input name="note" value="${esc(w?.note)}" placeholder="e.g. material kam pada"></label>`,
    onSubmit: async f => {
      const tid = isTh ? st.me?.id : val(f, 'tid'), t = isTh ? {id: tid, loginEmail: myEmail()} : thek(tid);
      const jid = val(f, 'jid'), job = jid ? st.jobs.find(j => j.id === jid) : null;
      const ksel = val(f, 'kaam'), kaam = job ? '' : (ksel === '__other' ? val(f, 'other').trim() : ksel).slice(0, 40);
      const mid = job ? (job.modelId || '') : val(f, 'mid'), prod = mid ? (st.models.find(m => m.id === mid)?.name || '') : '';
      if (!job && !kaam) return 'Kya kaam kiya, chuno.';
      const title = (job ? job.title : (prod ? prod + ' — ' + kaam : kaam)).slice(0, 80), qty = Math.floor(num(val(f, 'qty'))), date = val(f, 'date');
      if (qty <= 0) return 'Kitne pieces bane, likho.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) return 'Date sahi daalo (aage ki date nahi).';
      const data = {thekedarId: tid, loginEmail: t.loginEmail || '', date, jobId: jid, modelId: mid, kaam, title, qty, note: val(f, 'note').trim().slice(0, 120), by: w ? w.by : (isTh ? 'thekedar' : 'owner'), at: F.serverTimestamp(), deleted: false};
      if (w) await F.setDoc(F.doc(db, 'th_work', w.id), data);
      else await F.setDoc(F.doc(F.collection(db, 'th_work')), data);
      toast(isTh ? '✓ Likh diya — owner ko dikh jayega' : '✓ Saved');
    }});
  TK.logTitle();
  TK.logJobs = tid => { $('#wJob').innerHTML = jobOpts(tid); TK.logTitle(); };
};
TK.logTitle = () => { const j = $('#wJob'), l = $('#wTitleL'); if (j && l) l.style.display = j.value ? 'none' : ''; TK.logOther(); };
TK.logOther = () => { const k = $('#wKaam'), l = $('#wOtherL'); if (k && l) l.style.display = k.value === '__other' ? '' : 'none'; };
TK.delWork = async id => { const w = st.work.find(x => x.id === id); try { await trash('th_work', id, w.title + ' (' + fmt(w.qty) + ' pcs)'); } catch (e) { toast(e.message, true); } };

/* ================= ROZ KA KAAM — owner / head report ================= */
TK.wf = (k, v) => { st[k] = v; renderWork(); };
function renderWork(){
  if (S.tab !== 'th:work') return;
  const ym = st.wMonth || today().slice(0, 7);
  const list = st.work.filter(w => String(w.date).startsWith(ym) && (!st.wTh || w.thekedarId === st.wTh))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(thek(a.thekedarId).name).localeCompare(thek(b.thekedarId).name));
  const total = list.reduce((a, w) => a + num(w.qty), 0), todayQ = list.filter(w => w.date === today()).reduce((a, w) => a + num(w.qty), 0);
  const sum = {};   // thekedar → kaam → pcs
  list.forEach(w => { const k = w.thekedarId; sum[k] = sum[k] || {}; sum[k][w.title] = (sum[k][w.title] || 0) + num(w.qty); });
  $('#view').innerHTML = `
  <div class="bar"><h2>✍ Roz ka kaam</h2>${isOwner() ? '<button class="primary" onclick="TK.logModal()">+ Entry</button>' : ''}</div>
  <p class="small muted">Thekedar apne phone se roz jo kaam karta hai, woh yahan dikhta hai.</p>
  <div class="bar"><select onchange="TK.wf('wTh',this.value)" style="width:auto"><option value="">Sab thekedar</option>${st.theks.map(t => `<option value="${t.id}" ${t.id === st.wTh ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
    <input type="month" value="${ym}" max="${today().slice(0, 7)}" onchange="TK.wf('wMonth',this.value)" style="width:auto"></div>
  <div class="kpis"><div><b>${fmt(total)}</b><span>Is mahine ke pieces</span></div><div><b>${fmt(todayQ)}</b><span>Aaj ke pieces</span></div><div><b>${list.length}</b><span>Entries</span></div></div>
  ${Object.keys(sum).length ? `<div class="box"><h3>Hisaab — ${esc(monthLabel(ym))}</h3><table><tr><th>Thekedar</th><th>Kaam</th><th class="num">Pieces</th></tr>
    ${Object.entries(sum).map(([tid, ks]) => Object.entries(ks).map(([k, q], i) => `<tr><td>${i ? '' : '<b>' + esc(thek(tid).name) + '</b>'}</td><td>${esc(k)}</td><td class="num">${fmt(q)}</td></tr>`).join('')).join('')}</table></div>` : ''}
  <div class="box"><h3>Entries</h3>${list.length ? `<div class="elist">${list.map(w => workRow(w, true)).join('')}</div>` : '<div class="empty">Is mahine koi entry nahi.</div>'}</div>`;
}
TK.finish = id => {
  const j = st.jobs.find(x => x.id === id);
  openModal({title: '✓ #' + j.no + ' poora ho gaya?', ok: 'Haan, poora',
    body: `<p style="margin-top:0">${esc(j.title)}${num(j.qty) ? ' — ' + fmt(j.qty) + ' pcs' : ''}</p><label>Note (optional)<input name="n" value="${esc(j.thNote)}"></label>`,
    onSubmit: async f => { await F.updateDoc(F.doc(db, 'th_jobs', j.id), {status: 'Done', done: Math.max(num(j.done), num(j.qty)), thNote: val(f, 'n').trim().slice(0, 120), doneAt: F.serverTimestamp()}); toast('✓ Owner ko bata diya'); }});
};

export const SECTION = {key: 'th', label: 'Thekedar', icon: '👷', tabs: [
  {k: 'jobs', label: 'Kaam', roles: ['owner', 'head'], open: () => watch(renderJobs)},
  {k: 'work', label: 'Roz ka kaam', roles: ['owner', 'head'], open: () => watch(renderWork)},
  {k: 'list', label: 'Thekedar', roles: ['owner'], open: () => watch(renderTheks)},
  {k: 'mine', label: 'Mera kaam', roles: ['thekedar'], open: () => watch(renderMine)}
]};
