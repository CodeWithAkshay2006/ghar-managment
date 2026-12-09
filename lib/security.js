import crypto from 'node:crypto';

export const GHAR_CONSTANTS = {
  DEFAULT_GEMINI_MODEL: 'gemini-3.8-flash',
  CATEGORIES: [
    'Kitchen and Groceries',
    'Snacks and Beverages',
    'Dairy and Fridge',
    'Fruits and Vegetables',
    'Cleaning',
    'Personal Care',
    'Medicine and First Aid',
    'Utilities and Pooja'
  ],
  UNITS: [
    'kg',
    'g',
    'litre',
    'ml',
    'packet',
    'piece',
    'dozen',
    'bottle',
    'pack',
    'box'
  ],
  ALLOWED_SETTINGS_KEYS: [
    'household_name',
    'owner_name',
    'default_language',
    'expiring_soon_days',
    'theme_mode'
  ],
  SUPPORTED_INTENTS: [
    'ADD_STOCK',
    'CONSUME_STOCK',
    'SET_QUANTITY',
    'GET_STOCK',
    'GET_LOW_STOCK',
    'ADD_SHOPPING_ITEM',
    'REMOVE_SHOPPING_ITEM',
    'GET_SHOPPING_LIST',
    'GET_EXPIRING_ITEMS',
    'UNKNOWN'
  ]
};

/**
 * Reads sensitive server configuration strictly from environment variables.
 * Never returns secrets to the frontend.
 */
export function getServerConfig(env = process.env) {
  const spreadsheetId = String(env.SPREADSHEET_ID || '').trim();
  const serviceEmail = String(env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const privateKeyRaw = String(env.GOOGLE_PRIVATE_KEY || '').trim();
  const privateKey = privateKeyRaw.replace(/\\n/g, '\n');
  const geminiApiKey = String(env.GEMINI_API_KEY || '').trim();
  const geminiModel = String(env.GEMINI_MODEL || GHAR_CONSTANTS.DEFAULT_GEMINI_MODEL).trim();
  const appPasscode = String(env.APP_PASSCODE || '').trim();

  if (!spreadsheetId) {
    throw new Error('SPREADSHEET_ID is not configured in server environment variables.');
  }
  if (!serviceEmail || !privateKey) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY are required for Google Sheets access.');
  }

  return {
    spreadsheetId,
    serviceEmail,
    privateKey,
    geminiApiKey,
    geminiModel: geminiModel || GHAR_CONSTANTS.DEFAULT_GEMINI_MODEL,
    appPasscode
  };
}

/**
 * Protects against spreadsheet formula injection.
 */
export function sanitizeForSheet(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const str = String(value);
  if (/^[\s\u0000-\u001F]*[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function normalizeText(value, maxLen = 160) {
  if (value === null || value === undefined) return '';
  let cleaned = String(value)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length > maxLen) {
    cleaned = cleaned.slice(0, maxLen).trim();
  }
  return cleaned;
}

export function normalizeKey(value) {
  return normalizeText(value, 200)
    .toLowerCase()
    .replace(/[()[\]{}'".,!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateQuantity(value, opts = {}) {
  const fieldName = opts.fieldName || 'Quantity';
  const allowZero = opts.allowZero !== false;
  const max = typeof opts.max === 'number' ? opts.max : 100000;

  if (value === '' || value === null || value === undefined) {
    throw new Error(`${fieldName} is required.`);
  }

  const num = Number(value);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    throw new Error(`${fieldName} must be a valid number.`);
  }
  if (allowZero ? num < 0 : num <= 0) {
    throw new Error(`${fieldName}${allowZero ? ' cannot be negative.' : ' must be greater than zero.'}`);
  }
  if (num > max) {
    throw new Error(`${fieldName} exceeds the allowed maximum (${max}).`);
  }
  return Math.round(num * 1000) / 1000;
}

export function normalizeUnit(rawUnit) {
  const cleaned = normalizeKey(rawUnit);
  if (!cleaned) return 'piece';

  const map = {
    kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', 'किलो': 'kg',
    g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', 'ग्राम': 'g',
    l: 'litre', ltr: 'litre', ltrs: 'litre', liter: 'litre', liters: 'litre', litre: 'litre', litres: 'litre', 'लीटर': 'litre',
    ml: 'ml', milliliter: 'ml', millilitre: 'ml',
    packet: 'packet', packets: 'packet', pkt: 'packet', pkts: 'packet', 'पैकेट': 'packet',
    piece: 'piece', pieces: 'piece', pc: 'piece', pcs: 'piece', unit: 'piece', units: 'piece', nag: 'piece', 'पीस': 'piece',
    dozen: 'dozen', dozens: 'dozen', dz: 'dozen', darjan: 'dozen', 'दर्जन': 'dozen',
    bottle: 'bottle', bottles: 'bottle', btl: 'bottle', 'बोतल': 'bottle',
    pack: 'pack', packs: 'pack', 'पैक': 'pack',
    box: 'box', boxes: 'box', dibba: 'box', dabba: 'box', 'डिब्बा': 'box'
  };

  if (map[cleaned]) return map[cleaned];
  if (GHAR_CONSTANTS.UNITS.includes(cleaned)) return cleaned;
  return 'piece';
}

export function normalizeCategory(rawCategory) {
  const cleaned = normalizeText(rawCategory, 80);
  if (!cleaned) return 'Utilities and Pooja';
  const lower = cleaned.toLowerCase();
  const exact = GHAR_CONSTANTS.CATEGORIES.find((c) => c.toLowerCase() === lower);
  if (exact) return exact;

  const aliases = {
    kitchen: 'Kitchen and Groceries',
    groceries: 'Kitchen and Groceries',
    grocery: 'Kitchen and Groceries',
    'grocery and kitchen': 'Kitchen and Groceries',
    snacks: 'Snacks and Beverages',
    beverages: 'Snacks and Beverages',
    dairy: 'Dairy and Fridge',
    fridge: 'Dairy and Fridge',
    refrigerator: 'Dairy and Fridge',
    fruits: 'Fruits and Vegetables',
    vegetables: 'Fruits and Vegetables',
    produce: 'Fruits and Vegetables',
    'cleaning supplies': 'Cleaning',
    'personal-care': 'Personal Care',
    medicine: 'Medicine and First Aid',
    'first aid': 'Medicine and First Aid',
    'first-aid': 'Medicine and First Aid',
    other: 'Utilities and Pooja',
    household: 'Utilities and Pooja',
    pooja: 'Utilities and Pooja',
    utilities: 'Utilities and Pooja'
  };
  return aliases[lower] || 'Utilities and Pooja';
}

export function validateIsoDate(rawDate) {
  const text = normalizeText(rawDate, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new Error('Expiry date must be in YYYY-MM-DD format.');
  }
  const [year, month, day] = text.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    throw new Error('Invalid expiry calendar date.');
  }
  return text;
}

export function generateId(prefix) {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `${prefix}_${ts}_${rand}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function parseSheetBool(val) {
  if (typeof val === 'boolean') return val;
  const s = String(val || '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}

/* =========================================================
 * Optional Personal Household Passcode Gate (HMAC Cookie)
 * ========================================================= */

const AUTH_COOKIE_NAME = 'ghar_session';

function signToken(secret, payload) {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function createSessionCookieHeader(passcode, isHttps = true) {
  const payload = 'owner_ok';
  const sig = signToken(passcode, payload);
  const value = `${payload}.${sig}`;
  const attrs = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=2592000'
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

export function verifyPasscodeString(candidate, expected) {
  const a = Buffer.from(String(candidate || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  const parts = String(cookieHeader).split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function isRequestAuthorized(req, env = process.env) {
  const expected = String(env.APP_PASSCODE || '').trim();
  if (!expected) return true; // Passcode optional; open if unset

  const headerCode = req.headers?.['x-ghar-passcode'];
  if (headerCode && verifyPasscodeString(headerCode, expected)) {
    return true;
  }

  const cookies = parseCookies(req.headers?.cookie || '');
  const token = cookies[AUTH_COOKIE_NAME] || '';
  const dotIdx = token.indexOf('.');
  if (dotIdx === -1) return false;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = signToken(expected, payload);
  return payload === 'owner_ok' && verifyPasscodeString(sig, expectedSig);
}

/**
 * Simple in-process async mutex to serialize concurrent read-modify-write calls
 * within the same Node/serverless instance.
 */
let mutexChain = Promise.resolve();
export function withProcessLock(fn) {
  const next = mutexChain.then(() => fn(), () => fn());
  mutexChain = next.catch(() => {});
  return next;
}
