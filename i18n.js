// BILGON — Hindi mode. App ka text Hinglish (Roman Hindi) mein likha hai, isliye har shabd ko Devanagari mein badal dete hain.
// Data (naam, numbers) jaisa hai waisa rehta hai. Bhasha har phone pe alag set hoti hai (localStorage).
const KEY = 'bilgon_lang';
export const lang = () => { try { return localStorage.getItem(KEY) === 'hi' ? 'hi' : 'en'; } catch (e) { return 'en'; } };
export const setLang = l => { try { localStorage.setItem(KEY, l); } catch (e) {} location.reload(); };

// Pehle ye phrases (lambe pehle), phir akele shabd
const P = {
  'final goods': 'तैयार माल',
  'recently deleted': 'हाल में हटाए गए', 'delete forever': 'हमेशा के लिए हटाओ', 'permanently delete': 'हमेशा के लिए हटाओ', 'permanently deleted': 'हमेशा के लिए हट गया',
  'raw material': 'कच्चा माल', 'physical count': 'गिनती करो', 'reorder level': 'कम स्टॉक की हद', 'reorder qty': 'कितना मंगवाना', 'lead time': 'आने में दिन',
  'purchase order': 'खरीद ऑर्डर', 'purchase orders': 'खरीद ऑर्डर', 'customer orders': 'ग्राहक ऑर्डर', 'ready stock': 'तैयार स्टॉक', 'stock value': 'स्टॉक की कीमत',
  'maal mila': 'माल मिला', 'roz ka kaam': 'रोज़ का काम', 'mera kaam': 'मेरा काम', 'kiya hua kaam': 'किया हुआ काम', 'company details': 'कंपनी की जानकारी',
  'payment terms': 'पेमेंट की शर्तें', 'due date': 'आखिरी तारीख', 'order date': 'ऑर्डर की तारीख', 'dispatch date': 'भेजने की तारीख', 'report card': 'रिपोर्ट कार्ड',
  'bank transfer': 'बैंक ट्रांसफर', 'mobile number': 'मोबाइल नंबर', 'login id': 'लॉगिन ID', 'e.g.': 'जैसे', 'etc.': 'वगैरह', 'kab tak': 'कब तक'
};
const W = {
  'toota': 'टूटा', 'jal': 'जल', 'quality': 'क्वालिटी', 'zang': 'ज़ंग', 'geela': 'गीला', 'taiyaar': 'तैयार', 'nuksaan': 'नुकसान', 'likhne': 'लिखने', 'daalna': 'डालना', 'daalni': 'डालनी', 'yahin': 'यहीं', 'wajah': 'वजह', 'galti': 'गलती', 'lage': 'लगे', 'nikala': 'निकाला', 'likhoge': 'लिखोगे', 'jaana': 'जाना',
  // roz ke Hindi shabd
  pichhle: 'पिछले', juda: 'जुड़ा', jodna: 'जोड़ना',
  'shuru': 'शुरू', 'badlo': 'बदलो', 'unloading': 'अनलोडिंग', 'safai': 'सफ़ाई', 'line': 'लाइन', 'takra': 'टकरा', 'chunta': 'चुनता', 'dopahar': 'दोपहर', 'present': 'हाज़िर', 'absent': 'गैरहाज़िर', 'leave': 'छुट्टी', 'half': 'आधा', 'off': 'छुट्टी', 'ghante': 'घंटे', 'ghanta': 'घंटा', 'lunch': 'लंच', 'salary': 'तनख्वाह', 'worker': 'कारीगर', 'workers': 'कारीगर', 'register': 'रजिस्टर', 'rename': 'नाम बदलो', 'wage': 'दिहाड़ी', 'daily': 'रोज़ाना', 'monthly': 'महीने की', 'joining': 'जॉइनिंग', 'sync': 'सिंक', 'offline': 'ऑफ़लाइन', 'setting': 'सेटिंग', 'kata': 'कटा', 'katna': 'कटना', 'kaato': 'काटो', 'katega': 'कटेगा', 'katte': 'कटते', 'jitna': 'जितना', 'hataye': 'हटाए', 'lagana': 'लगाना', 'lagao': 'लगाओ', 'log': 'लोग', 'min': 'मिनट', 'attendance': 'हाज़िरी', 'bhar': 'भर', 'bharo': 'भरो', 'haath': 'हाथ', 'pichle': 'पिछले', 'mat': 'मत', 'dikhao': 'दिखाओ', 'dikhaya': 'दिखाया', 'hours': 'घंटे', 'hrs': 'घंटे', 'mo': 'महीना', 'day': 'दिन', 'ot': 'OT', 'chuke': 'चुके', 'jiska': 'जिसका', 'hazri': 'हाज़िरी', 'isi': 'इसी', 'jis': 'जिस', 'banaye': 'बनाए', 'sabse': 'सबसे', 'chhod': 'छोड़', 'de': 'दे', 'adv': 'एडवांस', 'net': 'देना', 'jaye': 'जाए', 'records': 'रिकॉर्ड', 'hr': 'घंटा', 'shift': 'शिफ्ट', 'ravivar': 'रविवार', 'ravi': 'रवि', 'badla': 'बदला', 'badle': 'बदले', 'mita': 'मिटा',
  isliye: 'इसलिए', badhta: 'बढ़ता', ghatata: 'घटता', wo: 'वो', milna: 'मिलना', jude: 'जुड़े', laga: 'लगा', thekedaron: 'ठेकेदारों', liya: 'लिया', nikal: 'निकाल',
  munafa: 'मुनाफ़ा', lagat: 'लागत', parties: 'पार्टियाँ', bike: 'बिके', dealer: 'डीलर', andaaza: 'अंदाज़ा', andaazan: 'अंदाज़न', ghatao: 'घटाओ', bikne: 'बिकने', leti: 'लेती', aakhri: 'आख़िरी', sale: 'सेल', bills: 'बिल',
  code: 'कोड', rack: 'रैक', jagah: 'जगह', rakha: 'रखा',
  aaj: 'आज', aage: 'आगे', aane: 'आने', aap: 'आप', aate: 'आते', aaya: 'आया', aaye: 'आए', aayega: 'आएगा', aayi: 'आई', ab: 'अब', abhi: 'अभी', alag: 'अलग', apna: 'अपना', apne: 'अपने', apni: 'अपनी',
  asli: 'असली', aur: 'और', baad: 'बाद', baaki: 'बाकी', baar: 'बार', bachega: 'बचेगा', bachne: 'बचने', bachta: 'बचता', bache: 'बचे', bacha: 'बचा', bahut: 'बहुत', ban: 'बन', bana: 'बना', banana: 'बनाना', banao: 'बनाओ',
  band: 'बंद', bane: 'बने', banega: 'बनेगा', bata: 'बता', bataya: 'बताया', batao: 'बताओ', beech: 'बीच', bhej: 'भेज', bheja: 'भेजा', bheje: 'भेजे', bhejna: 'भेजना', bhejo: 'भेजो', bhi: 'भी', bina: 'बिना',
  chahiye: 'चाहिए', chal: 'चल', chalu: 'चालू', cheez: 'चीज़', cheezein: 'चीज़ें', chhapti: 'छपती', chhodo: 'छोड़ो', chuno: 'चुनो', daalo: 'डालो', dabane: 'दबाने', dabao: 'दबाओ', dekh: 'देख', dekho: 'देखो',
  dekhta: 'देखता', dekhte: 'देखते', der: 'देर', dikh: 'दिख', dikhega: 'दिखेगा', dikhta: 'दिखता', dikhti: 'दिखती', din: 'दिन', diya: 'दिया', diye: 'दिए', do: 'दो', dobara: 'दोबारा', doge: 'दोगे', doosra: 'दूसरा',
  dugna: 'दुगना', ek: 'एक', gaadi: 'गाड़ी', galat: 'गलत', gaya: 'गया', gaye: 'गए', gayi: 'गई', gin: 'गिन', gini: 'गिनी', gina: 'गिना', godown: 'गोदाम', haal: 'हाल', haan: 'हाँ', hai: 'है', hain: 'हैं',
  hamesha: 'हमेशा', har: 'हर', hata: 'हटा', hatao: 'हटाओ', hisaab: 'हिसाब', ho: 'हो', honge: 'होंगे', hota: 'होता', hoti: 'होती', hua: 'हुआ', hue: 'हुए', hui: 'हुई', is: 'इस', iska: 'इसका', iske: 'इसके',
  iski: 'इसकी', itna: 'इतना', jaati: 'जाती', jaise: 'जैसे', jayega: 'जाएगा', jayengi: 'जाएँगी', jo: 'जो', jode: 'जोड़े', jodo: 'जोड़ो', jud: 'जुड़', juda: 'जुड़ा', judega: 'जुड़ेगा', ka: 'का', kaam: 'काम',
  kab: 'कब', kahin: 'कहीं', kaho: 'कहो', kam: 'कम', karega: 'करेगा', karke: 'करके', karna: 'करना', karo: 'करो', karoge: 'करोगे', karta: 'करता', karte: 'करते', kaunsa: 'कौनसा', ke: 'के', khaali: 'खाली',
  kharab: 'खराब', kharch: 'खर्च', kharid: 'खरीद', kharida: 'खरीदा', kharidna: 'खरीदना', kharidne: 'खरीदने', khata: 'खाता', khatam: 'खत्म', khud: 'खुद', khula: 'खुला', kholo: 'खोलो', ki: 'की', kis: 'किस',
  kisi: 'किसी', kitna: 'कितना', kitne: 'कितने', kiya: 'किया', ko: 'को', koi: 'कोई', kuch: 'कुछ', kul: 'कुल', kya: 'क्या', laga: 'लगा', lagne: 'लगने', lagte: 'लगते', likh: 'लिख', likha: 'लिखा', likho: 'लिखो',
  liye: 'लिए', lo: 'लो', maal: 'माल', mahine: 'महीने', mahina: 'महीना', mangwana: 'मंगवाना', mangwao: 'मंगवाओ', mein: 'में', mera: 'मेरा', mere: 'मेरे', meri: 'मेरी', mila: 'मिला', mile: 'मिले', mit: 'मिट',
  naam: 'नाम', nahi: 'नहीं', naya: 'नया', nayi: 'नई', naye: 'नए', ne: 'ने', neeche: 'नीचे', nikla: 'निकला', paisa: 'पैसा', pahunchega: 'पहुँचेगा', pe: 'पे', pehle: 'पहले', phir: 'फिर', poora: 'पूरा',
  poore: 'पूरे', puri: 'पूरी', purana: 'पुराना', purane: 'पुराने', purani: 'पुरानी', raaste: 'रास्ते', raha: 'रहा', rahe: 'रहे', rahi: 'रही', roz: 'रोज़', rukega: 'रुकेगा', saath: 'साथ', sab: 'सब', sahi: 'सही',
  sakega: 'सकेगा', sakta: 'सकता', sakte: 'सकते', se: 'से', sirf: 'सिर्फ', tak: 'तक', theek: 'ठीक', thoda: 'थोड़ा', thodi: 'थोड़ी', toh: 'तो', tum: 'तुम', tumhe: 'तुम्हें', unhe: 'उन्हें', upar: 'ऊपर',
  usi: 'उसी', uska: 'उसका', uske: 'उसके', uski: 'उसकी', usse: 'उससे', wale: 'वाले', wala: 'वाला', wali: 'वाली', wapas: 'वापस', warna: 'वरना', woh: 'वो', ya: 'या', yahan: 'यहाँ', yahi: 'यही', ye: 'ये',
  zaroor: 'ज़रूर', zaroori: 'ज़रूरी', zyada: 'ज़्यादा', aise: 'ऐसे', kaise: 'कैसे', kyun: 'क्यों', wahan: 'वहाँ', isme: 'इसमें', kaun: 'कौन', lagi: 'लगी', lagta: 'लगता', pada: 'पड़ा', padi: 'पड़ी',
  // kaam ke shabd (English → Hindi / Devanagari)
  access: 'एक्सेस', account: 'अकाउंट', activate: 'चालू करो', add: 'जोड़ो', address: 'पता', adjust: 'एडजस्ट', advance: 'एडवांस', alert: 'चेतावनी', all: 'सब', allow: 'चालू', amount: 'रकम', amt: 'रकम',
  app: 'ऐप', assembly: 'असेंबली', assign: 'सौंपो', authentication: 'Authentication', auto: 'अपने आप', bank: 'बैंक', bill: 'बिल', box: 'बॉक्स', browser: 'ब्राउज़र', cancel: 'रद्द', cancelled: 'रद्द',
  capital: 'कैपिटल', card: 'कार्ड', cash: 'नकद', category: 'श्रेणी', challan: 'चालान', check: 'जाँच', close: 'बंद', closed: 'बंद', company: 'कंपनी', confirm: 'पक्का', count: 'गिनती', current: 'अभी का',
  customer: 'ग्राहक', data: 'डेटा', date: 'तारीख', default: 'आम', delete: 'हटाओ', deleted: 'हटाया', details: 'जानकारी', digit: 'अंक', dispatch: 'भेजो', dispatched: 'भेज दिया', done: 'हो गया',
  due: 'बाकी', edit: 'बदलो', empty: 'खाली', enough: 'काफी', entries: 'एंट्री', entry: 'एंट्री', factory: 'फैक्ट्री', finish: 'खत्म', firm: 'फर्म', for: 'के लिए', forever: 'हमेशा के लिए', grand: 'कुल',
  head: 'हेड', history: 'हिस्ट्री', home: 'होम', id: 'ID', inactive: 'बंद', internet: 'इंटरनेट', inventory: 'इन्वेंटरी', item: 'आइटम', items: 'आइटम', job: 'काम', jobs: 'काम', last: 'आखिरी', late: 'देर से',
  latest: 'नया', lead: 'समय', letters: 'अक्षर', level: 'लेवल', list: 'लिस्ट', loading: 'लोड हो रहा', login: 'लॉगिन', logout: 'लॉगआउट', mainline: 'मेनलाइन', mark: 'मार्क', material: 'मटीरियल',
  materials: 'मटीरियल', max: 'ज़्यादा से ज़्यादा', minus: 'माइनस', mobile: 'मोबाइल', mode: 'तरीका', model: 'मॉडल', models: 'मॉडल', new: 'नया', no: 'नं.', note: 'नोट', number: 'नंबर', open: 'चालू',
  opening: 'शुरुआती', optional: 'ज़रूरी नहीं', order: 'ऑर्डर', orders: 'ऑर्डर', owner: 'मालिक', party: 'पार्टी', password: 'पासवर्ड', pay: 'भुगतान', payment: 'पेमेंट', payments: 'पेमेंट', pcs: 'पीस',
  pending: 'बाकी', per: 'प्रति', permanent: 'हमेशा', permanently: 'हमेशा के लिए', permission: 'अनुमति', phone: 'फ़ोन', physical: 'असली', piece: 'पीस', pieces: 'पीस', plus: 'प्लस', popup: 'पॉपअप',
  print: 'प्रिंट', produce: 'बनाओ', produced: 'बनाया', product: 'प्रोडक्ट', production: 'उत्पादन', products: 'प्रोडक्ट', purchase: 'खरीद', qty: 'मात्रा', quantity: 'मात्रा', rate: 'रेट', raw: 'कच्चा',
  ready: 'तैयार', reason: 'वजह', receive: 'लो', recently: 'हाल में', record: 'रिकॉर्ड', registered: 'रजिस्टर', reject: 'रिजेक्ट', rejected: 'रिजेक्ट', reorder: 'रीऑर्डर', replacement: 'बदली',
  report: 'रिपोर्ट', restore: 'वापस लाओ', safety: 'सेफ्टी', sample: 'सैंपल', save: 'सेव', saved: 'सेव हो गया', short: 'कम', show: 'दिखाओ', sold: 'बिका', stabilizer: 'स्टेबलाइज़र',
  stabilizers: 'स्टेबलाइज़र', starting: 'शुरुआती', status: 'हालत', stock: 'स्टॉक', suggested: 'सुझाया', supplier: 'सप्लायर', suppliers: 'सप्लायर', tab: 'टैब', terms: 'शर्तें', thekedar: 'ठेकेदार',
  thekedars: 'ठेकेदार', tick: 'टिक', time: 'समय', tip: 'सलाह', title: 'नाम', to: 'तक', today: 'आज', total: 'कुल', transfer: 'ट्रांसफर', try: 'कोशिश', type: 'टाइप', unit: 'यूनिट', untick: 'टिक हटाओ',
  update: 'अपडेट', updated: 'अपडेट हो गया', use: 'इस्तेमाल', used: 'इस्तेमाल हुआ', value: 'कीमत', verified: 'जाँचा', view: 'देखो', work: 'काम', winding: 'वाइंडिंग', transformer: 'ट्रांसफॉर्मर',
  relay: 'रिले', motor: 'मोटर', copper: 'कॉपर', electronics: 'इलेक्ट्रॉनिक्स', cabinet: 'कैबिनेट', kg: 'किलो', meter: 'मीटर', other: 'दूसरा', more: 'और', search: 'खोजो',
  week: 'हफ़्ता', month: 'महीना', year: 'साल', sum: 'जोड़', welcome: 'स्वागत', step: 'कदम', alerts: 'चेतावनी', grey: 'ग्रे', hindi: 'हिंदी', english: 'English',
  andaazan: 'अंदाज़न', badlav: 'बदलाव', badalna: 'बदलना', badalni: 'बदलनी', badalta: 'बदलता', badha: 'बढ़ा', badhna: 'बढ़ना', bhejne: 'भेजने', chupke: 'चुपके', laal: 'लाल', pichla: 'पिछला', saari: 'सारी',
  share: 'शेयर', chalta: 'चलता', chune: 'चुने', chuki: 'चुकी', dena: 'देना', dhoondo: 'ढूँढो', ginti: 'गिनती', hatta: 'हटता', jata: 'जाता', joda: 'जोड़ा', karne: 'करने', kharcha: 'खर्चा', likhit: 'लिखित',
  manga: 'मंगा', milne: 'मिलने', na: 'ना', pata: 'पता', rahega: 'रहेगा', waqt: 'वक़्त', wise: 'के हिसाब से', body: 'बॉडी', cheque: 'चेक', payega: 'पाएगा', wire: 'तार', closing: 'आखिरी', expected: 'आने की तारीख',
  active: 'चालू', between: 'बीच', by: 'ने', low: 'कम', match: 'मिलान', need: 'ज़रूरत', not: 'नहीं', wrong: 'गलत', at: 'पर',
  wiring: 'वायरिंग', fitting: 'फिटिंग', testing: 'टेस्टिंग', painting: 'पेंटिंग', packing: 'पैकिंग', soldering: 'सोल्डरिंग', options: 'विकल्प', option: 'विकल्प',
  store: 'स्टोर', humne: 'हमने', hamari: 'हमारी',
  kamai: 'कमाई', banata: 'बनाता', banane: 'बनाने', judti: 'जुड़ती', badloge: 'बदलोगे', lagega: 'लगेगा', product: 'प्रोडक्ट', kul: 'कुल',
  udhaar: 'उधार', rakam: 'रकम', diya: 'दिया', paisa: 'पैसा', katauti: 'कटौती',
  // din aur mahine
  sun: 'रवि', mon: 'सोम', tue: 'मंगल', wed: 'बुध', thu: 'गुरु', fri: 'शुक्र', sat: 'शनि',
  january: 'जनवरी', february: 'फ़रवरी', march: 'मार्च', april: 'अप्रैल', may: 'मई', june: 'जून', july: 'जुलाई', august: 'अगस्त', september: 'सितंबर', october: 'अक्टूबर', november: 'नवंबर', december: 'दिसंबर',
  jan: 'जन', feb: 'फ़र', mar: 'मार्च', apr: 'अप्रै', jun: 'जून', jul: 'जुल', aug: 'अग', sep: 'सित', oct: 'अक्टू', nov: 'नव', dec: 'दिस', am: 'सुबह', pm: 'शाम'
};
const PH = Object.keys(P).sort((a, b) => b.length - a.length).map(k => [new RegExp('(^|[^A-Za-z])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z])', 'gi'), P[k]]);

export function tr(s){
  if (!s || !/[A-Za-z]/.test(s)) return s;
  PH.forEach(([re, h]) => { s = s.replace(re, (m, pre) => pre + h); });
  return s.replace(/[A-Za-z][A-Za-z']*/g, w => {
    if (/^[A-Z]{2,}$/.test(w) || w === 'kVA' || w === 'BILGON') return w;   // PO, GST, OK, IN, OUT, DELETE jaise shabd waise hi
    const h = W[w.toLowerCase()];
    return h === undefined ? w : h;
  });
}

const SKIP = 'script,style,textarea,[data-noi18n]';
function doText(n){
  const p = n.parentElement; if (!p || p.closest(SKIP)) return;
  const v = n.nodeValue, t = tr(v); if (t !== v) n.nodeValue = t;
}
function walk(node){
  if (node.nodeType === 3) return doText(node);
  if (node.nodeType !== 1 || node.closest('[data-noi18n],script,style')) return;
  const els = [node, ...node.querySelectorAll('[placeholder],[title]')];
  els.forEach(el => { if (el.closest('[data-noi18n]')) return; ['placeholder', 'title'].forEach(a => { const v = el.getAttribute(a); if (v) { const t = tr(v); if (t !== v) el.setAttribute(a, t); } }); });
  const it = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); let n; const list = [];
  while ((n = it.nextNode())) list.push(n);
  list.forEach(doText);
}

export function startI18n(){
  const btns = document.querySelectorAll('.langBtn');
  btns.forEach(b => { b.setAttribute('data-noi18n', ''); b.textContent = lang() === 'hi' ? 'English' : 'हिंदी'; b.onclick = () => setLang(lang() === 'hi' ? 'en' : 'hi'); });
  if (lang() !== 'hi') return;
  document.documentElement.lang = 'hi';
  walk(document.body);
  new MutationObserver(ms => ms.forEach(m => {
    if (m.type === 'characterData') doText(m.target);
    else if (m.type === 'attributes') walk(m.target);
    else m.addedNodes.forEach(walk);
  })).observe(document.body, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title']});
}
