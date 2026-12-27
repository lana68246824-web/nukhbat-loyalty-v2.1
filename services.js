const CONFIG = {
  MOCK: false,            // false = قراءة حقيقية للفواتير
  MIN_TOTAL: 50,          // الحد الأدنى لكل فاتورة
  GIFT_VALUE: 40,         // قيمة الهدية بالريال
  SUPABASE_URL: 'https://slgingliwqtomxyxzose.supabase.co',      // اتركه فارغاً للحفظ المحلي على الجهاز فقط
  SUPABASE_KEY: 'sb_publishable_gra4IEszypj8NfZ0bpRzkA_J1cuIf4i'       // مفتاح anon / publishable العام فقط
};

const COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 أيام (الحد الأقصى لكوكيز Safari ITP)
const IDLE_RESET_MS = 1000 * 60 * 60 * 24 * 7; // 7 أيام بدون طلب لتصفير البطاقة

const Store = {
  get(k) {
    try { const v = localStorage.getItem(k); if (v) return v; } catch {}
    const m = document.cookie.match('(?:^|; )' + k + '=([^;]*)');
    return m ? decodeURIComponent(m[1]) : null;
  },
  set(k, v) {
    try { localStorage.setItem(k, v); } catch {}
    document.cookie = `${k}=${encodeURIComponent(v)};max-age=${COOKIE_MAX_AGE};path=/;SameSite=Lax`;
  }
};

const fingerprint = r => `${r.date}_${r.time}_${r.order}`;

/* ---------- قاعدة البيانات ---------- */
const LocalDB = {
  read() {
    try { return JSON.parse(localStorage.getItem('db')) || { cards: {}, used: {}, lastSeen: {} }; }
    catch { return { cards: {}, used: {}, lastSeen: {} }; }
  },
  write(d) { try { localStorage.setItem('db', JSON.stringify(d)); } catch {} },
  async getCard(id) {
    const d = this.read();
    d.lastSeen = d.lastSeen || {};
    const last = d.lastSeen[id] || 0;
    if (last && Date.now() - last > IDLE_RESET_MS) {
      d.cards[id] = 0;
      delete d.lastSeen[id];
      this.write(d);
    }
    return d.cards[id] || 0;
  },
  async addReceipt(id, r, min) {
    const d = this.read(), n = await this.getCard(id), fp = fingerprint(r);
    if (d.used[fp]) throw Error('DUPLICATE');
    if (r.total < min) throw Error('MIN');
    if (n >= 4) throw Error('FULL');
    d.used[fp] = id;
    d.cards[id] = n + 1;
    d.lastSeen = d.lastSeen || {};
    d.lastSeen[id] = Date.now();
    this.write(d);
    return n + 1;
  },
  async redeem(id, pin) {
    if (pin !== '1234') throw Error('PIN');   // رمز تجريبي
    const d = this.read();
    if ((d.cards[id] || 0) < 4) throw Error('NOT_FULL');
    d.cards[id] = 0;
    if (d.lastSeen) delete d.lastSeen[id];
    this.write(d);
  }
};

async function rpc(fn, body) {
  const res = await fetch(`${CONFIG.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: CONFIG.SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await res.text(), data = text ? JSON.parse(text) : null;
  if (!res.ok) throw Error(data?.code === '23505' ? 'DUPLICATE' : data?.message);
  return data;
}
const RemoteDB = {
  getCard: id => rpc('get_card', { p_card: id }),
  addReceipt: (id, r) => rpc('add_receipt', { p_card: id, p_fp: fingerprint(r), p_total: r.total }),
  async redeem(id, pin) {
    const status = await rpc('redeem', { p_card: id, p_pin: pin });
    if (status !== 'OK') throw Error(status || 'ERR');
  }
};
const DB = CONFIG.MOCK || !CONFIG.SUPABASE_URL ? LocalDB : RemoteDB; // التجربة لا تكتب في القاعدة الحقيقية

/* ---------- قراءة الفاتورة (OCR) ---------- */
function parseReceipt(raw) {
  const s = raw.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/[\u200e\u200f]/g, '');
  const pad = n => String(n).padStart(2, '0');
  let date, m;
  if ((m = s.match(/(20\d\d)[\/.-](\d\d?)[\/.-](\d\d?)/))) date = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  else if ((m = s.match(/(\d\d?)[\/.-](\d\d?)[\/.-](20\d\d)/))) date = `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  const t = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::\d\d)?\s*(AM|PM|ص|م)?/i);
  let time;
  if (t) {
    let h = +t[1];
    if (t[3]) h = h % 12 + (/pm|م/i.test(t[3]) ? 12 : 0);
    time = `${pad(h)}:${t[2]}`;
  }
  const order = s.match(/(?:رقم\s*الطلب|طلب\s*رقم|order\s*(?:no|number)?)\s*[.#:]*\s*(\d{1,5})/i)?.[1];
  const line = s.split('\n').filter(l => /(الإجمالي|الاجمالي|المجموع|total)/i.test(l) && !/(قبل|الفرعي|sub|الضريبة\s*:)/i.test(l)).pop();
  const total = line?.match(/\d+(\.\d{1,2})?/g)?.pop();
  if (!date || !time || !order || !total) throw Error('UNREADABLE');
  return { date, time, order: String(+order), total: +total };
}

function mockReceipt(total = 45) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}`, order: String(Math.floor(Math.random() * 9000) + 1), total };
}

const OCR = {
  async read(image) {
    if (CONFIG.MOCK) return mockReceipt();
    if (!window.Tesseract) await new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      s.onload = ok; s.onerror = no; document.head.append(s);
    });
    const { data } = await Tesseract.recognize(image, 'ara+eng');
    return parseReceipt(data.text);
  }
};
