export const CATEGORIES = [
  'dairy',
  'produce',
  'protein',
  'drinks',
  'pantry',
  'frozen',
  'other',
];

export const UNITS = ['adet', 'paket', 'kg', 'g', 'L', 'mL'];

const CATEGORY_DEFAULT_SHELF_DAYS = {
  dairy: 7,
  produce: 5,
  protein: 3,
  drinks: 14,
  pantry: 60,
  frozen: 45,
  other: 14,
};

export function formatLocalDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateStr(dateStr, days) {
  const parsed = parseDateStr(dateStr);
  if (!parsed) return formatLocalDate();
  const next = new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d + Number(days || 0)));
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateStr(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() + 1 !== mo || check.getUTCDate() !== d) {
    return null;
  }
  return { y, m: mo, d, utcMs: check.getTime() };
}

export function daysUntilExpiry(expiryDate, todayStr = formatLocalDate()) {
  const target = parseDateStr(expiryDate);
  const today = parseDateStr(todayStr);
  if (!target || !today) return null;
  return Math.round((target.utcMs - today.utcMs) / 86_400_000);
}

export function getExpiryStatus(expiryDate, todayStr = formatLocalDate()) {
  const days = daysUntilExpiry(expiryDate, todayStr);
  if (days === null) return { status: 'none', days: null, priority: 4 };
  if (days < 0) return { status: 'expired', days, priority: 0 };
  if (days <= 3) return { status: 'urgent', days, priority: 1 };
  if (days <= 7) return { status: 'soon', days, priority: 2 };
  return { status: 'fresh', days, priority: 3 };
}

export function defaultShelfLifeDays(category) {
  return CATEGORY_DEFAULT_SHELF_DAYS[category] ?? 10;
}

export function normalizeNameKey(name) {
  return String(name || '')
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/\s+/g, ' ');
}

export function sortFridgeItems(items, todayStr = formatLocalDate()) {
  return [...items].sort((a, b) => {
    const sa = getExpiryStatus(a.expiryDate, todayStr);
    const sb = getExpiryStatus(b.expiryDate, todayStr);
    if (sa.priority !== sb.priority) return sa.priority - sb.priority;
    const da = sa.days ?? Number.POSITIVE_INFINITY;
    const db = sb.days ?? Number.POSITIVE_INFINITY;
    if (da !== db) return da - db;
    return a.name.localeCompare(b.name, 'tr-TR');
  });
}

export function computeFridgeSummary(items, todayStr = formatLocalDate()) {
  const counts = { total: items.length, expired: 0, urgent: 0, soon: 0, fresh: 0 };
  for (const item of items) {
    const { status } = getExpiryStatus(item.expiryDate, todayStr);
    if (status in counts) counts[status]++;
  }
  return counts;
}

export function findRestockCandidates(fridgeItems, basketItems, todayStr = formatLocalDate()) {
  const inBasket = new Set(basketItems.map((b) => normalizeNameKey(b.name)));
  const candidates = [];

  for (const item of sortFridgeItems(fridgeItems, todayStr)) {
    const { status } = getExpiryStatus(item.expiryDate, todayStr);
    const isLowQty = Number(item.qty) <= 1 && (item.unit === 'adet' || item.unit === 'paket' || item.unit === 'L');
    if (status === 'expired' || status === 'urgent' || isLowQty) {
      if (!inBasket.has(normalizeNameKey(item.name))) {
        candidates.push({
          sourceId: item.id,
          name: item.name,
          category: item.category,
          qty: 1,
          unit: item.unit,
          reason: status === 'expired' ? 'expired' : status === 'urgent' ? 'urgent' : 'low',
        });
      }
    }
  }
  return candidates;
}

export function mergeIntoBasket(basketItems, incomingList, makeId) {
  const next = basketItems.map((b) => ({ ...b }));
  const indexByKey = new Map();
  next.forEach((b, idx) => indexByKey.set(normalizeNameKey(b.name), idx));

  let addedCount = 0;
  for (const inc of incomingList) {
    const cleanName = String(inc.name || '').trim();
    if (!cleanName) continue;
    const key = normalizeNameKey(cleanName);
    const qty = Math.max(0.1, Number(inc.qty) || 1);
    const category = CATEGORIES.includes(inc.category) ? inc.category : 'other';
    const unit = UNITS.includes(inc.unit) ? inc.unit : 'adet';

    if (indexByKey.has(key)) {
      const idx = indexByKey.get(key);
      if (next[idx].checked) {
        next[idx].checked = false;
        next[idx].qty = qty;
      } else if (next[idx].unit === unit) {
        next[idx].qty = Number((next[idx].qty + qty).toFixed(2));
      }
    } else {
      indexByKey.set(key, next.length);
      next.push({
        id: makeId(),
        name: cleanName,
        category,
        qty,
        unit,
        checked: false,
        note: String(inc.note || '').trim().slice(0, 80),
        sourceReason: inc.reason || 'manual',
      });
      addedCount++;
    }
  }

  return { basket: next, addedCount };
}

export function groupBasketByCategory(basketItems) {
  const groups = new Map();
  for (const cat of CATEGORIES) groups.set(cat, []);

  for (const item of basketItems) {
    const cat = CATEGORIES.includes(item.category) ? item.category : 'other';
    groups.get(cat).push(item);
  }

  const ordered = [];
  for (const [cat, list] of groups.entries()) {
    if (list.length === 0) continue;
    list.sort((a, b) => Number(a.checked) - Number(b.checked) || a.name.localeCompare(b.name, 'tr-TR'));
    ordered.push({ category: cat, items: list });
  }
  return ordered;
}

export function transferCheckedToFridge(fridgeItems, basketItems, expiryOverrides, makeId, todayStr = formatLocalDate()) {
  const nextFridge = fridgeItems.map((i) => ({ ...i }));
  const remainingBasket = [];
  let movedCount = 0;

  for (const bItem of basketItems) {
    if (!bItem.checked) {
      remainingBasket.push(bItem);
      continue;
    }

    const customDate = expiryOverrides && expiryOverrides[bItem.id];
    const expiryDate = parseDateStr(customDate)
      ? customDate
      : addDaysToDateStr(todayStr, defaultShelfLifeDays(bItem.category));

    nextFridge.push({
      id: makeId(),
      name: bItem.name,
      category: bItem.category,
      qty: bItem.qty,
      unit: bItem.unit,
      expiryDate,
      addedAt: todayStr,
    });
    movedCount++;
  }

  return { fridge: nextFridge, basket: remainingBasket, movedCount };
}

export function formatBasketPlainText(basketItems, categoryLabels, title = 'Market Listesi') {
  const groups = groupBasketByCategory(basketItems);
  const lines = [title, ''];
  for (const group of groups) {
    lines.push(`[${categoryLabels[group.category] || group.category}]`);
    for (const item of group.items) {
      const box = item.checked ? '[x]' : '[ ]';
      const note = item.note ? ` (${item.note})` : '';
      lines.push(`${box} ${item.name} - ${item.qty} ${item.unit}${note}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

const CATEGORY_KEYWORDS = {
  frozen: [
    'dondurma', 'dondurul', 'donmus', 'donmuş', 'buzluk', 'nugget', 'mantı', 'manti',
    'milföy', 'milfoy', 'frozen', 'ice cream', 'bezelye dondurul',
  ],
  dairy: [
    'süt', 'sut', 'yoğurt', 'yogurt', 'peynir', 'kaşar', 'kasar', 'lor', 'labne',
    'tereyağ', 'tereyag', 'kaymak', 'krema', 'ayran', 'kefir', 'milk', 'cheese', 'butter', 'cream',
  ],
  protein: [
    'tavuk', 'et', 'kıyma', 'kiyma', 'köfte', 'kofte', 'balık', 'balik', 'somon', 'ton',
    'yumurta', 'sucuk', 'salam', 'sosis', 'pastırma', 'pastirma', 'hindi', 'biftek',
    'chicken', 'beef', 'meat', 'egg', 'fish', 'salmon', 'tuna', 'tofu',
  ],
  produce: [
    'domates', 'salatalık', 'salatalik', 'biber', 'soğan', 'sogan', 'patates', 'havuç', 'havuc',
    'elma', 'muz', 'portakal', 'limon', 'çilek', 'cilek', 'üzüm', 'uzum', 'armut', 'karpuz',
    'marul', 'ıspanak', 'ispanak', 'maydanoz', 'roka', 'avokado', 'mantar', 'kabak', 'patlıcan', 'patlican',
    'sarımsak', 'sarimsak', 'brokoli', 'karnabahar', 'tomato', 'cucumber', 'onion', 'potato', 'banana', 'apple', 'lettuce', 'spinach',
  ],
  drinks: [
    'su', 'soda', 'maden suyu', 'kola', 'cola', 'gazoz', 'meyve suyu', 'çay', 'cay',
    'kahve', 'coffee', 'tea', 'limonata', 'şalgam', 'salgam', 'enerji', 'juice', 'water', 'bira',
  ],
  pantry: [
    'ekmek', 'makarna', 'pirinç', 'pirinc', 'bulgur', 'mercimek', 'nohut', 'fasulye', 'un',
    'şeker', 'seker', 'tuz', 'zeytinyağ', 'zeytinyag', 'ayçiçek', 'aycicek', 'salça', 'salca',
    'bal', 'reçel', 'recel', 'tahin', 'pekmez', 'fıstık', 'fistik', 'yulaf', 'mısır', 'misir',
    'bread', 'pasta', 'rice', 'flour', 'sugar', 'oil', 'olive oil', 'oats', 'honey', 'cereal',
  ],
};

function matchesKeyword(haystack, kw) {
  if (kw.length <= 2) {
    return haystack === kw || haystack.startsWith(`${kw} `) || haystack.endsWith(` ${kw}`) || haystack.includes(` ${kw} `);
  }
  return haystack.includes(kw);
}

export function guessCategoryFromName(name) {
  const key = normalizeNameKey(name);
  if (!key) return null;
  for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (keywords.some((kw) => matchesKeyword(key, kw))) {
      return cat;
    }
  }
  return null;
}

export function updateFridgeItem(items, id, patch) {
  let updated = false;
  const next = items.map((item) => {
    if (item.id !== id) return item;
    updated = true;
    const cleanName = typeof patch.name === 'string' && patch.name.trim()
      ? patch.name.trim().slice(0, 80)
      : item.name;
    const category = CATEGORIES.includes(patch.category) ? patch.category : item.category;
    const unit = UNITS.includes(patch.unit) ? patch.unit : item.unit;
    const qty = patch.qty !== undefined
      ? Math.min(9999, Math.max(0.1, Number(patch.qty) || item.qty))
      : item.qty;
    const expiryDate = parseDateStr(patch.expiryDate) ? patch.expiryDate : item.expiryDate;
    return { ...item, name: cleanName, category, qty, unit, expiryDate };
  });
  return { fridge: next, updated };
}

export function freezeFridgeItem(items, id, todayStr = formatLocalDate(), extraDays = 30) {
  const minFrozenExpiry = addDaysToDateStr(todayStr, extraDays);
  const target = items.find((x) => x.id === id);
  if (!target) return { fridge: items.map((x) => ({ ...x })), updated: false };
  const currentParsed = parseDateStr(target.expiryDate);
  const minParsed = parseDateStr(minFrozenExpiry);
  const nextExpiry = currentParsed && minParsed && currentParsed.utcMs > minParsed.utcMs
    ? target.expiryDate
    : minFrozenExpiry;
  return updateFridgeItem(items, id, { category: 'frozen', expiryDate: nextExpiry });
}

export function createUndoStack(maxDepth = 15) {
  const history = [];
  const clone = (val) => JSON.parse(JSON.stringify(val));
  return {
    push(snapshot) {
      history.push(clone(snapshot));
      if (history.length > maxDepth) history.shift();
    },
    pop() {
      return history.length > 0 ? clone(history.pop()) : null;
    },
    canUndo() {
      return history.length > 0;
    },
    size() {
      return history.length;
    },
    clear() {
      history.length = 0;
    },
  };
}
