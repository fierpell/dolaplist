import { CATEGORIES, UNITS, addDaysToDateStr, formatLocalDate, parseDateStr } from './inventory.js';

export const STORAGE_KEY = 'dolaplist.state.v1';

export function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createSampleState(todayStr = formatLocalDate()) {
  return {
    version: 1,
    fridge: [
      {
        id: createId(),
        name: 'Günlük Süt',
        category: 'dairy',
        qty: 1,
        unit: 'L',
        expiryDate: addDaysToDateStr(todayStr, 1),
        addedAt: addDaysToDateStr(todayStr, -4),
      },
      {
        id: createId(),
        name: 'Tavuk Göğsü',
        category: 'protein',
        qty: 500,
        unit: 'g',
        expiryDate: addDaysToDateStr(todayStr, 2),
        addedAt: addDaysToDateStr(todayStr, -1),
      },
      {
        id: createId(),
        name: 'Süzme Yoğurt',
        category: 'dairy',
        qty: 1,
        unit: 'paket',
        expiryDate: addDaysToDateStr(todayStr, -1),
        addedAt: addDaysToDateStr(todayStr, -10),
      },
      {
        id: createId(),
        name: 'Çeri Domates',
        category: 'produce',
        qty: 1,
        unit: 'paket',
        expiryDate: addDaysToDateStr(todayStr, 4),
        addedAt: addDaysToDateStr(todayStr, -2),
      },
      {
        id: createId(),
        name: 'Gezen Tavuk Yumurtası',
        category: 'protein',
        qty: 6,
        unit: 'adet',
        expiryDate: addDaysToDateStr(todayStr, 11),
        addedAt: addDaysToDateStr(todayStr, -3),
      },
      {
        id: createId(),
        name: 'Eski Kaşar Peyniri',
        category: 'dairy',
        qty: 350,
        unit: 'g',
        expiryDate: addDaysToDateStr(todayStr, 19),
        addedAt: addDaysToDateStr(todayStr, -5),
      },
    ],
    basket: [
      {
        id: createId(),
        name: 'Tam Buğday Ekmeği',
        category: 'pantry',
        qty: 1,
        unit: 'adet',
        checked: false,
        note: 'Dilimli',
        sourceReason: 'manual',
      },
      {
        id: createId(),
        name: 'Zeytinyağı',
        category: 'pantry',
        qty: 1,
        unit: 'L',
        checked: true,
        note: 'Soğuk sıkım',
        sourceReason: 'manual',
      },
      {
        id: createId(),
        name: 'Muz',
        category: 'produce',
        qty: 1,
        unit: 'kg',
        checked: false,
        note: '',
        sourceReason: 'manual',
      },
    ],
  };
}

function sanitizeFridgeItem(raw, todayStr) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = String(raw.name || '').trim().slice(0, 80);
  if (!name) return null;
  const category = CATEGORIES.includes(raw.category) ? raw.category : 'other';
  const unit = UNITS.includes(raw.unit) ? raw.unit : 'adet';
  const qty = Math.min(9999, Math.max(0.1, Number(raw.qty) || 1));
  const expiryDate = parseDateStr(raw.expiryDate) ? raw.expiryDate : addDaysToDateStr(todayStr, 7);
  const addedAt = parseDateStr(raw.addedAt) ? raw.addedAt : todayStr;
  const id = typeof raw.id === 'string' && raw.id.length <= 64 ? raw.id : createId();

  return { id, name, category, qty, unit, expiryDate, addedAt };
}

function sanitizeBasketItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = String(raw.name || '').trim().slice(0, 80);
  if (!name) return null;
  const category = CATEGORIES.includes(raw.category) ? raw.category : 'other';
  const unit = UNITS.includes(raw.unit) ? raw.unit : 'adet';
  const qty = Math.min(9999, Math.max(0.1, Number(raw.qty) || 1));
  const checked = Boolean(raw.checked);
  const note = String(raw.note || '').trim().slice(0, 80);
  const sourceReason = ['manual', 'expired', 'urgent', 'low'].includes(raw.sourceReason)
    ? raw.sourceReason
    : 'manual';
  const id = typeof raw.id === 'string' && raw.id.length <= 64 ? raw.id : createId();

  return { id, name, category, qty, unit, checked, note, sourceReason };
}

export function sanitizeImportedState(rawText, todayStr = formatLocalDate()) {
  if (typeof rawText !== 'string' || rawText.length > 500_000) {
    throw new Error('Geçersiz veya çok büyük yedek dosyası.');
  }
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON formatı beklenen yapıda değil.');
  }
  const fridge = Array.isArray(parsed.fridge)
    ? parsed.fridge.slice(0, 400).map((x) => sanitizeFridgeItem(x, todayStr)).filter(Boolean)
    : [];
  const basket = Array.isArray(parsed.basket)
    ? parsed.basket.slice(0, 400).map((x) => sanitizeBasketItem(x)).filter(Boolean)
    : [];

  return { version: 1, fridge, basket };
}

export function loadState(todayStr = formatLocalDate()) {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSampleState(todayStr);
    return sanitizeImportedState(raw, todayStr);
  } catch {
    return createSampleState(todayStr);
  }
}

export function saveState(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      fridge: state.fridge,
      basket: state.basket,
    }));
  } catch {
    // Ignore quota/private-mode storage errors cleanly
  }
}
