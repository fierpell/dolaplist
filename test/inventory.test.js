import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToDateStr,
  computeFridgeSummary,
  createUndoStack,
  daysUntilExpiry,
  findRestockCandidates,
  formatBasketPlainText,
  freezeFridgeItem,
  getExpiryStatus,
  groupBasketByCategory,
  guessCategoryFromName,
  mergeIntoBasket,
  sortFridgeItems,
  transferCheckedToFridge,
  updateFridgeItem,
} from '../src/inventory.js';
import { sanitizeImportedState } from '../src/storage.js';

const TODAY = '2026-11-28';

test('daysUntilExpiry and getExpiryStatus classify expired, urgent, soon, and fresh accurately', () => {
  assert.equal(daysUntilExpiry('2026-11-26', TODAY), -2);
  assert.equal(getExpiryStatus('2026-11-26', TODAY).status, 'expired');
  assert.equal(getExpiryStatus('2026-11-28', TODAY).status, 'urgent');
  assert.equal(getExpiryStatus('2026-12-01', TODAY).status, 'urgent');
  assert.equal(getExpiryStatus('2026-12-05', TODAY).status, 'soon');
  assert.equal(getExpiryStatus('2026-12-12', TODAY).status, 'fresh');
  assert.equal(addDaysToDateStr(TODAY, 5), '2026-12-03');
});

test('sortFridgeItems orders expired and urgent items ahead of fresh items', () => {
  const items = [
    { id: '1', name: 'Peynir', category: 'dairy', qty: 1, unit: 'paket', expiryDate: '2026-12-15' },
    { id: '2', name: 'Yoğurt', category: 'dairy', qty: 1, unit: 'paket', expiryDate: '2026-11-27' },
    { id: '3', name: 'Süt', category: 'dairy', qty: 1, unit: 'L', expiryDate: '2026-11-29' },
  ];
  const sorted = sortFridgeItems(items, TODAY);
  assert.deepEqual(sorted.map((x) => x.name), ['Yoğurt', 'Süt', 'Peynir']);
  assert.deepEqual(computeFridgeSummary(items, TODAY), {
    total: 3,
    expired: 1,
    urgent: 1,
    soon: 0,
    fresh: 1,
  });
});

test('findRestockCandidates detects expiring and low-stock items without duplicating basket entries', () => {
  const fridge = [
    { id: '1', name: 'Günlük Süt', category: 'dairy', qty: 1, unit: 'L', expiryDate: '2026-11-29' },
    { id: '2', name: 'Süzme Yoğurt', category: 'dairy', qty: 2, unit: 'paket', expiryDate: '2026-11-27' },
    { id: '3', name: 'Yumurta', category: 'protein', qty: 12, unit: 'adet', expiryDate: '2026-12-15' },
  ];
  const basket = [
    { id: 'b1', name: 'günlük süt', category: 'dairy', qty: 1, unit: 'L', checked: false },
  ];

  const candidates = findRestockCandidates(fridge, basket, TODAY);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].name, 'Süzme Yoğurt');
  assert.equal(candidates[0].reason, 'expired');
});

test('mergeIntoBasket deduplicates case-insensitively and transferCheckedToFridge moves bought items', () => {
  let seq = 0;
  const makeId = () => `id-${++seq}`;
  const start = [{ id: 'b1', name: 'Domates', category: 'produce', qty: 1, unit: 'kg', checked: false, note: '', sourceReason: 'manual' }];

  const merged = mergeIntoBasket(start, [
    { name: 'domates', category: 'produce', qty: 0.5, unit: 'kg' },
    { name: 'Ekmek', category: 'pantry', qty: 1, unit: 'adet' },
  ], makeId);

  assert.equal(merged.basket.length, 2);
  assert.equal(merged.basket[0].qty, 1.5);

  merged.basket[0].checked = true;
  const moved = transferCheckedToFridge([], merged.basket, { b1: '2026-12-04' }, makeId, TODAY);
  assert.equal(moved.movedCount, 1);
  assert.equal(moved.fridge.length, 1);
  assert.equal(moved.fridge[0].expiryDate, '2026-12-04');
  assert.equal(moved.basket.length, 1);
  assert.equal(moved.basket[0].name, 'Ekmek');
});

test('groupBasketByCategory and formatBasketPlainText produce clean grouped checklist', () => {
  const basket = [
    { id: '1', name: 'Muz', category: 'produce', qty: 1, unit: 'kg', checked: false, note: '' },
    { id: '2', name: 'Süt', category: 'dairy', qty: 2, unit: 'L', checked: true, note: 'Yağsız' },
  ];
  const grouped = groupBasketByCategory(basket);
  assert.equal(grouped[0].category, 'dairy');
  assert.equal(grouped[1].category, 'produce');

  const text = formatBasketPlainText(basket, { dairy: 'Süt', produce: 'Manav' }, 'Market');
  assert.ok(text.includes('[x] Süt - 2 L (Yağsız)'));
  assert.ok(text.includes('[ ] Muz - 1 kg'));
});

test('sanitizeImportedState rejects malformed JSON and clamps unsafe fields', () => {
  assert.throws(() => sanitizeImportedState('not-json'));
  const cleaned = sanitizeImportedState(JSON.stringify({
    fridge: [{ name: '  Peynir  ', category: 'invalid_cat', qty: -5, unit: 'bogus', expiryDate: 'bad-date' }],
    basket: [{ name: 'Ekmek', category: 'pantry', qty: 2, unit: 'adet', checked: true }],
  }), TODAY);
  assert.equal(cleaned.fridge[0].name, 'Peynir');
  assert.equal(cleaned.fridge[0].category, 'other');
  assert.equal(cleaned.fridge[0].unit, 'adet');
  assert.equal(cleaned.fridge[0].qty, 0.1);
  assert.equal(cleaned.fridge[0].expiryDate, '2026-12-05');
});

test('guessCategoryFromName maps Turkish and English grocery names accurately', () => {
  assert.equal(guessCategoryFromName('Süzme Yoğurt'), 'dairy');
  assert.equal(guessCategoryFromName('Tavuk Göğsü'), 'protein');
  assert.equal(guessCategoryFromName('Çeri Domates'), 'produce');
  assert.equal(guessCategoryFromName('Soğuk Sıkım Zeytinyağı'), 'pantry');
  assert.equal(guessCategoryFromName('Maden Suyu'), 'drinks');
  assert.equal(guessCategoryFromName('Vanilyalı Dondurma'), 'frozen');
  assert.equal(guessCategoryFromName('Greek yogurt'), 'dairy');
  assert.equal(guessCategoryFromName('Bilinmeyen Şey 123'), null);
});

test('updateFridgeItem clamps unsafe fields and freezeFridgeItem moves item to frozen +30d', () => {
  const start = [
    { id: 'f1', name: 'Tavuk Göğsü', category: 'protein', qty: 500, unit: 'g', expiryDate: '2026-11-30' },
  ];
  const edited = updateFridgeItem(start, 'f1', {
    name: '  Marine Tavuk  ',
    category: 'invalid',
    qty: -10,
    unit: 'g',
    expiryDate: '2026-12-02',
  });
  assert.equal(edited.updated, true);
  assert.equal(edited.fridge[0].name, 'Marine Tavuk');
  assert.equal(edited.fridge[0].category, 'protein');
  assert.equal(edited.fridge[0].qty, 0.1);
  assert.equal(edited.fridge[0].expiryDate, '2026-12-02');

  const frozen = freezeFridgeItem(edited.fridge, 'f1', TODAY, 30);
  assert.equal(frozen.updated, true);
  assert.equal(frozen.fridge[0].category, 'frozen');
  assert.equal(frozen.fridge[0].expiryDate, '2026-12-28');
});

test('createUndoStack keeps deep-cloned bounded history and pops safely', () => {
  const stack = createUndoStack(2);
  assert.equal(stack.canUndo(), false);
  const s1 = { fridge: [{ id: '1', name: 'Süt' }], basket: [] };
  const s2 = { fridge: [{ id: '2', name: 'Ekmek' }], basket: [] };
  const s3 = { fridge: [{ id: '3', name: 'Muz' }], basket: [] };

  stack.push(s1);
  s1.fridge[0].name = 'MUTATED';
  stack.push(s2);
  stack.push(s3);

  assert.equal(stack.size(), 2);
  assert.equal(stack.pop().fridge[0].name, 'Muz');
  assert.equal(stack.pop().fridge[0].name, 'Ekmek');
  assert.equal(stack.pop(), null);
});
