const T = {
  ar: { title: 'اطلب 4 مرات، والخامس علينا', expiryNote: 'ملاحظة: صلاحية البطاقة 7 أيام من آخر طلب على الآيفون والأندرويد؛ إذا لم تطلب خلالها يتم تصفير البطاقة تلقائياً.', scan: 'صوّر / ارفع الفاتورة', count: n => `طلباتك الحالية: ${n} من 4`, mockTitle: 'الوضع التجريبي (رمز الكاشير 1234)', min: 'الحد الأدنى (ريال)', mOk: 'فاتورة صالحة', mLow: 'أقل من الحد', mDup: 'كرر آخر فاتورة', first: 'اقبل فاتورة صالحة أولاً', gNo: 'رقم الطلب', gDate: 'التاريخ والوقت', gTotal: 'المجموع النهائي', gallery: 'من المعرض', close: 'إغلاق', rTitle: 'طلبك الخامس علينا 🎁', rNote: 'اعرض الشاشة للكاشير، ويدخل رمزه بعد الصرف', redeem: 'تأكيد تسليم الهدية', gift: v => `الهدية بقيمة ${v} ريال`, sar: 'ريال', pinHint: 'رمز الكاشير', show: 'اعرض الهدية للكاشير', done: 'تم تسليم الهدية وبدأت بطاقة جديدة', LOCKED: 'محاولات خاطئة كثيرة. انتظر 15 دقيقة', NOT_FULL: 'تم صرف هذه الهدية مسبقاً أو البطاقة غير مكتملة', reading: 'جاري قراءة الفاتورة…',
    OK: 'تم قبول الفاتورة', DUPLICATE: 'هذه الفاتورة مستخدمة مسبقاً', MIN: m => `المبلغ أقل من الحد الأدنى (${m} ريال)`, UNREADABLE: 'تعذرت قراءة الفاتورة. صوّرها كاملة وبإضاءة أوضح', FULL: 'بطاقتك مكتملة، اصرف المكافأة أولاً', PIN: 'رمز الكاشير غير صحيح', ERR: 'حدث خطأ، تحقق من الاتصال وحاول مجدداً' },
  en: { title: 'Order 4 times, the 5th is on us', expiryNote: 'Note: Your card stays active for 7 days after your last order on both iPhone and Android; if you do not order within 7 days, it resets automatically.', scan: 'Scan / upload receipt', count: n => `Your orders: ${n} of 4`, mockTitle: 'Test mode (cashier PIN 1234)', min: 'Minimum (SAR)', mOk: 'Valid receipt', mLow: 'Under minimum', mDup: 'Repeat last receipt', first: 'Accept a valid receipt first', gNo: 'Order number', gDate: 'Date and time', gTotal: 'Final total', gallery: 'Gallery', close: 'Close', rTitle: 'Your 5th order is free 🎁', rNote: 'Show this to the cashier, who enters their PIN', redeem: 'Confirm gift delivery', gift: v => `Gift worth ${v} SAR`, sar: 'SAR', pinHint: 'Cashier PIN', show: 'Show gift to cashier', done: 'Gift delivered. New card started', LOCKED: 'Too many wrong tries. Wait 15 minutes', NOT_FULL: 'This gift was already redeemed or the card is not full', reading: 'Reading receipt…',
    OK: 'Receipt accepted', DUPLICATE: 'This receipt has already been used', MIN: m => `Below the minimum (${m} SAR)`, UNREADABLE: 'Could not read it. Capture the whole receipt in better light', FULL: 'Card is full. Redeem your reward first', PIN: 'Wrong cashier PIN', ERR: 'Something went wrong. Check your connection and retry' }
};
const $ = s => document.querySelector(s);
let lang = Store.get('lang') || 'ar', stamps = 0, last, stream, busy = false;
let id = Store.get('cid') || (crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
Store.set('cid', id);
if (CONFIG.MOCK) CONFIG.MIN_TOTAL = +(Store.get('min50') ?? CONFIG.MIN_TOTAL);

function render() {
  const t = T[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t.title;
  $('#lang').textContent = lang === 'ar' ? 'EN' : 'AR';
  document.querySelectorAll('[data-t]').forEach(e => e.textContent = t[e.dataset.t]);
  $('#slots').innerHTML = [1, 2, 3, 4].map(i => `<i class="${i <= stamps ? 'on' : ''}"><b>${CONFIG.MIN_TOTAL}</b><small>${t.sar}</small></i>`).join('')
    + `<i class="gift${stamps >= 4 ? ' on' : ''}"><b>🎁</b></i>`;
  $('#count').textContent = t.count(stamps);
  $('#gift').textContent = $('#value').textContent = t.gift(CONFIG.GIFT_VALUE);
  $('#scan').textContent = stamps >= 4 ? t.show : t.scan;
  $('#pin').placeholder = t.pinHint;
}
function say(key, good) {
  const v = T[lang][key] || T[lang].ERR;
  $('#msg').textContent = typeof v === 'function' ? v(CONFIG.MIN_TOTAL) : v;
  $('#msg').className = good ? 'good' : 'bad';
}
function showReward() {
  $('#pinMsg').textContent = '';
  $('#pin').value = '';
  $('#code').textContent = 'FREE-' + id.slice(0, 4).toUpperCase();
  $('#reward').hidden = false;
}

async function submit(getReceipt) {
  if (busy) return;
  busy = true;
  try {
    say('reading', true);
    const r = await getReceipt();
    if (r.total < CONFIG.MIN_TOTAL && !CONFIG.SUPABASE_URL) throw Error('MIN');
    stamps = await DB.addReceipt(id, r, CONFIG.MIN_TOTAL);
    last = r; Store.set('last', JSON.stringify(r));
    render(); say('OK', true);
    if (stamps >= 4) showReward();
  } catch (e) { say(e.message); }
  busy = false;
}

function closeCamera() {
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  const v = $('#video');
  if (v) v.srcObject = null;
  $('#camera').hidden = true;
}
$('#scan').onclick = async () => {
  if (stamps >= 4) return showReward();
  $('#camera').hidden = false;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if ($('#camera').hidden) return closeCamera();
    $('#video').srcObject = stream;
  } catch { closeCamera(); $('#file').click(); }
};
$('#shot').onclick = () => {
  const v = $('#video');
  if (!v.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  closeCamera(); submit(() => OCR.read(c));
};
$('#gallery').onclick = () => { closeCamera(); $('#file').click(); };
$('#close').onclick = closeCamera;
$('#file').onchange = e => {
  const f = e.target.files[0];
  if (f) submit(() => OCR.read(f));
  e.target.value = '';
};
$('#lang').onclick = () => { lang = lang === 'ar' ? 'en' : 'ar'; Store.set('lang', lang); $('#msg').textContent = ''; render(); };
$('#later').onclick = () => $('#reward').hidden = true;
$('#redeem').onclick = async () => {
  const pin = $('#pin').value.trim();
  if (!pin || busy) return;
  busy = true; $('#redeem').disabled = true;
  try {
    await DB.redeem(id, pin);
    stamps = 0; $('#reward').hidden = true; render(); say('done', true);
  } catch (e) {
    $('#pinMsg').textContent = T[lang][e.message] || T[lang].ERR;
    if (e.message === 'NOT_FULL') DB.getCard(id).then(n => { stamps = n; render(); }).catch(() => {});
  }
  busy = false; $('#redeem').disabled = false; $('#pin').value = '';
};
document.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
  const m = b.dataset.m;
  if (m === 'dup') {
    const r = last || JSON.parse(Store.get('last') || 'null');
    return r ? submit(async () => r) : say('first');
  }
  submit(async () => mockReceipt(m === 'low' ? Math.max(0, CONFIG.MIN_TOTAL - 5) : CONFIG.MIN_TOTAL + 25));
});
$('#mock').hidden = !CONFIG.MOCK;
$('#min').value = CONFIG.MIN_TOTAL;
$('#min').onchange = e => { CONFIG.MIN_TOTAL = +e.target.value; Store.set('min50', e.target.value); };
setInterval(() => $('#clock').textContent = new Date().toLocaleString('en-GB'), 1000);
render();
DB.getCard(id).then(n => { stamps = n; render(); }).catch(() => say('ERR'));
