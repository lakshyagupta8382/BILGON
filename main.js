// BILGON — login, role detection, navigation
import { F, db, auth, $, esc, toEmail, errMsg, loading, S, stopWatch, myEmail } from './core.js';
import { signInWithEmailAndPassword, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { SECTION as HOME } from './home.js';
import { SECTION as INV } from './inventory.js';
import { SECTION as SUP, supplierMe } from './suppliers.js';
import { SECTION as TH, thekedarMe } from './thekedar.js';
import { SECTION as SALES } from './sales.js';
import { SECTION as TRASH } from './trash.js';
import { startI18n } from './i18n.js';
startI18n();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
const SECTIONS = [HOME, INV, SALES, SUP, TH, TRASH];
const ROLE_NAME = {store: 'Store head', owner: 'Owner', head: 'Head', supplier: 'Supplier', thekedar: 'Thekedar'};

/* Role comes from the Firebase rules (no phone numbers in this public code):
   owner can read customer orders, head can read stock, suppliers/thekedars have a login card. */
async function detectRole(){
  const probe = async q => { try { await F.getDocs(q); return true; } catch (e) { if (e.code === 'permission-denied') return false; throw e; } };
  try { const d = await F.getDoc(F.doc(db, 'store_logins', myEmail())); if (d.exists()) return 'store'; } catch (e) { if (e.code !== 'permission-denied') throw e; }
  if (await probe(F.query(F.collection(db, 'inv_orders'), F.limit(1)))) return 'owner';
  if (await probe(F.query(F.collection(db, 'inv_items'), F.limit(1)))) return 'head';
  const me = myEmail();
  try { if (await supplierMe()) return 'supplier'; } catch (e) { if (e.code !== 'permission-denied') throw e; }
  try { if (await thekedarMe()) return 'thekedar'; } catch (e) { if (e.code !== 'permission-denied') throw e; }
  return me ? '' : '';
}

/* ---------- login ---------- */
$('#loginBtn').onclick = async () => {
  const raw = $('#lnum').value.trim(), pw = $('#lpw').value;
  $('#loginErr').textContent = '';
  if (!raw) { $('#loginErr').textContent = 'Mobile number / ID daalo.'; return; }
  if (!pw) { $('#loginErr').textContent = 'Password daalo.'; return; }
  $('#loginBtn').disabled = true;
  try { await signInWithEmailAndPassword(auth, toEmail(raw), pw); } catch (e) { $('#loginErr').textContent = errMsg(e); }
  finally { $('#loginBtn').disabled = false; }
};
$('#lpw').addEventListener('keydown', e => { if (e.key === 'Enter') $('#loginBtn').click(); });
$('#logoutBtn').onclick = () => { stopWatch(); signOut(auth); };

// Cover poster: kam se kam 1.5 sec, phir dheere se gayab
const T0 = Date.now();
function hideSplash(){ const sp = $('#splash'); if (!sp || sp.classList.contains('hide')) return; setTimeout(() => { sp.classList.add('hide'); setTimeout(() => sp.remove(), 500); }, Math.max(0, 1500 - (Date.now() - T0))); }
onAuthStateChanged(auth, async user => {
  hideSplash(); stopWatch();
  if (!user) { $('#app').style.display = 'none'; $('#login').style.display = 'flex'; return; }
  $('#login').style.display = 'none'; $('#app').style.display = 'block'; $('#secs').innerHTML = ''; $('#tabs').innerHTML = ''; $('#who').textContent = ''; loading();
  let role = '';
  try { role = await detectRole(); }
  catch (e) { $('#view').innerHTML = `<div class="empty bad">${esc(errMsg(e))}<br><br><button class="primary" onclick="location.reload()">Dobara try karo</button></div>`; return; }
  if (!role) { $('#view').innerHTML = '<div class="empty">Is account ko BILGON ka access nahi hai.<br>Owner se kaho ki tumhe Supplier ya Thekedar list mein login ID ke saath jode.<br><br><button class="primary" id="noacc">Logout</button></div>'; $('#noacc').onclick = () => signOut(auth); return; }
  S.role = role; $('#who').textContent = ROLE_NAME[role];
  const last = (() => { try { return localStorage.getItem('bilgon_tab_' + role); } catch (e) { return null; } })();
  const all = allowed().flatMap(s => s.tabs.map(t => s.key + ':' + t.k));
  open(all.includes(last) ? last : all[0]);
});

/* ---------- navigation ---------- */
const allowed = () => SECTIONS.map(s => ({...s, tabs: s.tabs.filter(t => t.roles.includes(S.role))})).filter(s => s.tabs.length);
function open(key){
  const [sk, tk] = key.split(':'), secs = allowed(), sec = secs.find(s => s.key === sk) || secs[0], tab = sec.tabs.find(t => t.k === tk) || sec.tabs[0];
  stopWatch(); S.section = sec.key; S.tab = sec.key + ':' + tab.k;
  try { localStorage.setItem('bilgon_tab_' + S.role, S.tab); } catch (e) {}
  $('#secs').innerHTML = secs.length > 1 ? secs.map(s => `<button data-s="${s.key}" title="${s.label}" class="${s.key === sec.key ? 'active' : ''}">${s.icon}${s.short ? '' : `<span>${s.label}</span>`}</button>`).join('') : '';
  $('#secs').style.display = secs.length > 1 ? 'flex' : 'none';
  $('#secs').querySelectorAll('button').forEach(b => b.onclick = () => open(b.dataset.s + ':'));
  $('#tabs').innerHTML = sec.tabs.length > 1 ? sec.tabs.map(t => `<button data-t="${t.k}" class="${t.k === tab.k ? 'active' : ''}">${t.label}</button>`).join('') : '';
  $('#tabs').style.display = sec.tabs.length > 1 ? 'flex' : 'none';
  $('#tabs').querySelectorAll('button').forEach(b => b.onclick = () => open(sec.key + ':' + b.dataset.t));
  $('#view').innerHTML = ''; loading(); window.scrollTo(0, 0);
  tab.open();
}
window.BILGON = {reload: () => open(S.tab), open};
