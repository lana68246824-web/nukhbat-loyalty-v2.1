const CONFIG = {
  MOCK: false,            // false = قراءة حقيقية للفواتير
  MIN_TOTAL: 50,          // الحد الأدنى لكل فاتورة
  GIFT_VALUE: 40,         // قيمة الهدية بالريال
  SUPABASE_URL: 'https://slgingliwqtomxyxzose.supabase.co',
  SUPABASE_KEY: 'sb_publishable_gra4IEszypj8NfZ0bpRzkA_J1cuIf4i',
  AI_OCR_FN: 'read-receipt'
};

const COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const IDLE_RESET_MS = 1000 * 60 * 60 * 24 * 7;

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
    if (pin !== '1234') throw Error('PIN');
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
const DB = CONFIG.MOCK || !CONFIG.SUPABASE_URL ? LocalDB : RemoteDB;

function mockReceipt(total = 45) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}`, order: String(Math.floor(Math.random() * 9000) + 1), total };
}

async function imageToDataUrl(image, maxSide = 1280) {
  const c = document.createElement('canvas');
  if (image instanceof HTMLCanvasElement) {
    const k = Math.min(1, maxSide / Math.max(image.width, image.height));
    c.width = Math.round(image.width * k); c.height = Math.round(image.height * k);
    c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  }
  const bmp = await createImageBitmap(image);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.82);
}

const OCR = {
  async read(image) {
    if (CONFIG.MOCK) return mockReceipt();
    if (!CONFIG.SUPABASE_URL || !CONFIG.AI_OCR_FN) throw Error('UNREADABLE');
    const dataUrl = await imageToDataUrl(image);
    const res = await fetch(`${CONFIG.SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/${CONFIG.AI_OCR_FN}`, {
      method: 'POST',
      headers: {
        apikey: CONFIG.SUPABASE_KEY,
        Authorization: `Bearer ${CONFIG.SUPABASE_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ image: dataUrl })
    });
    if (!res.ok) throw Error('UNREADABLE');
    const data = await res.json().catch(() => null);
    if (!data?.date || !data?.time || !data?.order || data?.total == null) throw Error('UNREADABLE');
    return data;
  }
};
