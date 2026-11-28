import {
  CATEGORIES,
  UNITS,
  addDaysToDateStr,
  computeFridgeSummary,
  defaultShelfLifeDays,
  findRestockCandidates,
  formatBasketPlainText,
  formatLocalDate,
  getExpiryStatus,
  groupBasketByCategory,
  mergeIntoBasket,
  sortFridgeItems,
  transferCheckedToFridge,
} from './inventory.js';
import {
  createId,
  createSampleState,
  loadState,
  sanitizeImportedState,
  saveState,
} from './storage.js';
import { STRINGS } from './i18n.js';
import { icon } from './icons.js';

// Pure DOM builder — zero innerHTML (XSS-safe by construction)
function el(tag, attrs = null, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'className') node.className = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'required') node[k] = Boolean(v);
      else if (k === 'value') node.value = String(v);
      else node.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const ui = {
  lang: window.localStorage.getItem('dolaplist.lang') === 'en' ? 'en' : 'tr',
  theme: window.localStorage.getItem('dolaplist.theme') === 'dark' ? 'dark' : 'light',
  tab: 'fridge',
  filterStatus: 'all',
  filterCategory: 'all',
  search: '',
  checkoutOpen: false,
  checkoutDates: {},
  toast: '',
  toastTimer: null,
};

let state = loadState();
document.documentElement.dataset.theme = ui.theme;

function t() {
  return STRINGS[ui.lang];
}

function showToast(msg) {
  ui.toast = msg;
  if (ui.toastTimer) window.clearTimeout(ui.toastTimer);
  ui.toastTimer = window.setTimeout(() => {
    ui.toast = '';
    const elToast = document.getElementById('dl-toast');
    if (elToast) elToast.className = 'toast';
  }, 2500);
  const elToast = document.getElementById('dl-toast');
  if (elToast) {
    elToast.textContent = msg;
    elToast.className = 'toast is-visible';
  }
}

function persistAndRender() {
  saveState(state);
  render();
}

function toggleTheme() {
  ui.theme = ui.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = ui.theme;
  window.localStorage.setItem('dolaplist.theme', ui.theme);
  render();
}

function toggleLang() {
  ui.lang = ui.lang === 'tr' ? 'en' : 'tr';
  window.localStorage.setItem('dolaplist.lang', ui.lang);
  render();
}

function handleAddFridgeItem(form) {
  const name = form.elements.name.value.trim();
  if (!name) return;
  const qty = Math.max(0.1, Number(form.elements.qty.value) || 1);
  const unit = form.elements.unit.value;
  const category = form.elements.category.value;
  const expiryDate = form.elements.expiryDate.value || addDaysToDateStr(formatLocalDate(), defaultShelfLifeDays(category));

  state.fridge.push({
    id: createId(),
    name: name.slice(0, 80),
    category,
    qty,
    unit,
    expiryDate,
    addedAt: formatLocalDate(),
  });
  persistAndRender();
}

function handleAddBasketItem(form) {
  const name = form.elements.name.value.trim();
  if (!name) return;
  const qty = Math.max(0.1, Number(form.elements.qty.value) || 1);
  const unit = form.elements.unit.value;
  const category = form.elements.category.value;
  const note = form.elements.note.value.trim().slice(0, 80);

  const res = mergeIntoBasket(state.basket, [{ name, qty, unit, category, note, reason: 'manual' }], createId);
  state.basket = res.basket;
  persistAndRender();
}

function openCheckoutModal() {
  const todayStr = formatLocalDate();
  ui.checkoutDates = {};
  for (const item of state.basket) {
    if (item.checked) {
      ui.checkoutDates[item.id] = addDaysToDateStr(todayStr, defaultShelfLifeDays(item.category));
    }
  }
  ui.checkoutOpen = true;
  render();
}

function confirmCheckout() {
  const todayStr = formatLocalDate();
  const res = transferCheckedToFridge(state.fridge, state.basket, ui.checkoutDates, createId, todayStr);
  state.fridge = res.fridge;
  state.basket = res.basket;
  ui.checkoutOpen = false;
  persistAndRender();
  showToast(t().toastMoved(res.movedCount));
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dolaplist-backup-${formatLocalDate()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function triggerImportBackup() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      state = sanitizeImportedState(text);
      persistAndRender();
      showToast(t().toastImported);
    } catch {
      showToast(t().toastImportError);
    }
  });
  input.click();
}

function renderExpiryBadge(item, todayStr) {
  const s = t();
  const { status, days } = getExpiryStatus(item.expiryDate, todayStr);
  let label = item.expiryDate;
  if (days !== null) {
    if (days < 0) label = s.daysExpired(days);
    else if (days === 0) label = s.daysToday;
    else label = s.daysLeft(days);
  }
  return el('span', { className: `fb-badge fb-badge--${status} tabular` }, icon('clock', 12), label);
}

function renderTopbar(summary, uncheckedBasket) {
  const s = t();
  const urgentCount = summary.expired + summary.urgent;

  return el(
    'header',
    { className: 'fb-topbar' },
    el(
      'div',
      { className: 'fb-top-left' },
      el(
        'div',
        { className: 'fb-logo', title: s.brand },
        el('img', {
          src: './logo.webp',
          alt: s.brand,
          className: 'fb-logo-img',
          width: 40,
          height: 40,
        })
      ),
      el(
        'div',
        { className: 'fb-search' },
        icon('search', 16),
        el('input', {
          type: 'search',
          placeholder: ui.lang === 'tr' ? "DolapList'te ara..." : 'Search DolapList...',
          value: ui.search,
          onInput: (e) => {
            ui.search = e.currentTarget.value;
            render();
          },
        })
      )
    ),
    el(
      'nav',
      { className: 'fb-top-center', 'aria-label': 'Primary Tabs' },
      el(
        'button',
        {
          type: 'button',
          className: ui.tab === 'fridge' ? 'fb-nav-tab is-active' : 'fb-nav-tab',
          onClick: () => { ui.tab = 'fridge'; render(); },
        },
        icon('fridge', 20),
        s.tabFridge,
        urgentCount > 0 ? el('span', { className: 'fb-notif-pill tabular' }, urgentCount) : null
      ),
      el(
        'button',
        {
          type: 'button',
          className: ui.tab === 'market' ? 'fb-nav-tab is-active' : 'fb-nav-tab',
          onClick: () => { ui.tab = 'market'; render(); },
        },
        icon('basket', 20),
        s.tabMarket,
        uncheckedBasket > 0 ? el('span', { className: 'fb-notif-pill fb-notif-pill--soft tabular' }, uncheckedBasket) : null
      )
    ),
    el(
      'div',
      { className: 'fb-top-right' },
      el('button', { type: 'button', className: 'fb-circle-btn', title: s.backupExport, onClick: exportBackup }, icon('download', 17)),
      el('button', { type: 'button', className: 'fb-circle-btn', title: s.backupImport, onClick: triggerImportBackup }, icon('upload', 17)),
      el('button', { type: 'button', className: 'fb-circle-btn', title: 'TR / EN', onClick: toggleLang }, ui.lang.toUpperCase()),
      el('button', { type: 'button', className: 'fb-circle-btn', title: ui.theme === 'dark' ? s.themeLight : s.themeDark, onClick: toggleTheme }, icon(ui.theme === 'dark' ? 'sun' : 'moon', 17))
    )
  );
}

function renderLeftRail(summary, todayStr) {
  const s = t();
  const statusRows = [
    ['all', s.filterAll, null, summary.total],
    ['expired', s.filterExpired, 'expired', summary.expired],
    ['urgent', s.filterUrgent, 'urgent', summary.urgent],
    ['soon', s.filterSoon, 'soon', summary.soon],
    ['fresh', s.filterFresh, 'fresh', summary.fresh],
  ];

  const catCounts = new Map();
  for (const item of state.fridge) {
    catCounts.set(item.category, (catCounts.get(item.category) || 0) + 1);
  }

  return el(
    'aside',
    { className: 'fb-rail fb-rail--left' },
    el('div', { className: 'fb-rail-heading' }, ui.lang === 'tr' ? 'SKT Filtreleri' : 'Expiry Filters'),
    statusRows.map(([key, label, dot, count]) =>
      el(
        'button',
        {
          type: 'button',
          className: ui.tab === 'fridge' && ui.filterStatus === key ? 'fb-shortcut is-active' : 'fb-shortcut',
          onClick: () => {
            ui.tab = 'fridge';
            ui.filterStatus = key;
            render();
          },
        },
        el(
          'span',
          { className: 'fb-shortcut__left' },
          dot
            ? el('span', { className: 'fb-shortcut-icon' }, el('span', { className: `fb-shortcut-dot dot-${dot}` }))
            : el('span', { className: 'fb-shortcut-icon' }, icon('fridge', 16)),
          label
        ),
        el('span', { className: 'fb-shortcut-count tabular' }, count)
      )
    ),
    el('div', { className: 'fb-divider' }),
    el('div', { className: 'fb-rail-heading' }, ui.lang === 'tr' ? 'Reyonlar / Kategoriler' : 'Categories'),
    el(
      'button',
      {
        type: 'button',
        className: ui.filterCategory === 'all' ? 'fb-shortcut is-active' : 'fb-shortcut',
        onClick: () => { ui.tab = 'fridge'; ui.filterCategory = 'all'; render(); },
      },
      el('span', { className: 'fb-shortcut__left' }, s.filterAll),
      el('span', { className: 'fb-shortcut-count tabular' }, state.fridge.length)
    ),
    CATEGORIES.map((cat) =>
      el(
        'button',
        {
          type: 'button',
          className: ui.filterCategory === cat ? 'fb-shortcut is-active' : 'fb-shortcut',
          onClick: () => { ui.tab = 'fridge'; ui.filterCategory = cat; render(); },
        },
        el('span', { className: 'fb-shortcut__left' }, s.categories[cat]),
        el('span', { className: 'fb-shortcut-count tabular' }, catCounts.get(cat) || 0)
      )
    ),
    el('div', { className: 'fb-divider' }),
    el(
      'div',
      { style: 'display:flex;gap:10px;padding:4px 10px;font-size:12.5px;color:var(--fb-muted)' },
      el('button', { type: 'button', style: 'text-decoration:underline', onClick: () => { state = createSampleState(todayStr); persistAndRender(); } }, s.resetSample),
      el('button', { type: 'button', style: 'text-decoration:underline', onClick: () => { state = { version: 1, fridge: [], basket: [] }; persistAndRender(); } }, s.clearAll)
    )
  );
}

function renderRightRail(restockCandidates, todayStr) {
  const s = t();
  const totalBasket = state.basket.length;
  const checkedBasket = state.basket.filter((b) => b.checked).length;
  const pct = totalBasket > 0 ? Math.round((checkedBasket / totalBasket) * 100) : 0;

  return el(
    'aside',
    { className: 'fb-rail fb-rail--right' },
    el(
      'section',
      { className: 'fb-side-card' },
      el(
        'div',
        { className: 'fb-side-title' },
        el('span', null, ui.lang === 'tr' ? 'Acil Eksikler' : 'Restock Radar'),
        restockCandidates.length > 0 ? el('span', { className: 'fb-notif-pill tabular' }, restockCandidates.length) : null
      ),
      restockCandidates.length === 0
        ? el('p', { className: 'fb-side-muted' }, ui.lang === 'tr' ? 'Acil bitecek veya eksik ürün yok.' : 'No urgent items right now.')
        : [
            el(
              'div',
              { className: 'fb-side-list' },
              restockCandidates.slice(0, 5).map((c) =>
                el(
                  'div',
                  { className: 'fb-side-row' },
                  el('span', null, c.name),
                  el(
                    'span',
                    { className: `fb-badge fb-badge--${c.reason === 'expired' ? 'expired' : 'urgent'}` },
                    c.reason === 'expired' ? s.reasonExpired : c.reason === 'urgent' ? s.reasonUrgent : s.reasonLow
                  )
                )
              )
            ),
            el(
              'button',
              {
                type: 'button',
                className: 'fb-btn fb-btn--primary fb-btn--block',
                onClick: () => {
                  const res = mergeIntoBasket(state.basket, restockCandidates, createId);
                  state.basket = res.basket;
                  persistAndRender();
                  showToast(t().toastAddedBasket(restockCandidates.length));
                },
              },
              s.restockAction,
              icon('arrowRight', 15)
            ),
          ]
    ),
    el(
      'section',
      { className: 'fb-side-card' },
      el(
        'div',
        { className: 'fb-side-title' },
        el('span', null, s.tabMarket),
        el('span', { className: 'fb-side-muted tabular' }, `${checkedBasket}/${totalBasket}`)
      ),
      el('div', { className: 'fb-progress-bar' }, el('div', { className: 'fb-progress-fill', style: `width:${pct}%` })),
      totalBasket === 0
        ? el('p', { className: 'fb-side-muted' }, ui.lang === 'tr' ? 'Sepetin şu an boş.' : 'Your basket is empty.')
        : el(
            'div',
            { className: 'fb-side-list' },
            state.basket.slice(0, 4).map((b) =>
              el(
                'div',
                { className: 'fb-side-row' },
                el('span', { style: b.checked ? 'text-decoration:line-through;color:var(--fb-muted)' : '' }, b.name),
                el('span', { className: 'fb-side-muted tabular' }, `${b.qty} ${b.unit}`)
              )
            )
          ),
      el(
        'button',
        {
          type: 'button',
          className: 'fb-btn fb-btn--secondary fb-btn--block',
          onClick: () => { ui.tab = 'market'; render(); },
        },
        icon('basket', 15),
        ui.lang === 'tr' ? 'Sepete git' : 'Open basket'
      )
    ),
    el('div', { className: 'fb-side-muted tabular', style: 'padding:0 6px;font-size:12px' }, `DolapList · ${todayStr}`)
  );
}

function renderFridgeFeed(summary, todayStr) {
  const s = t();
  const defaultExpiry = addDaysToDateStr(todayStr, 7);
  let expiryInputRef = null;

  expiryInputRef = el('input', {
    type: 'date',
    name: 'expiryDate',
    className: 'fb-input-box',
    value: defaultExpiry,
    required: true,
    'aria-label': s.addExpiry,
  });

  const statStrip = el(
    'div',
    { className: 'fb-stat-strip' },
    el(
      'button',
      { type: 'button', className: 'fb-stat-tile fb-stat-tile--total', onClick: () => { ui.filterStatus = 'all'; render(); } },
      el('span', { className: 'fb-stat-num tabular' }, summary.total),
      el('span', { className: 'fb-stat-lbl' }, s.statTotal)
    ),
    el(
      'button',
      { type: 'button', className: 'fb-stat-tile fb-stat-tile--expired', onClick: () => { ui.filterStatus = 'expired'; render(); } },
      el('span', { className: 'fb-stat-num tabular' }, summary.expired),
      el('span', { className: 'fb-stat-lbl' }, s.statExpired)
    ),
    el(
      'button',
      { type: 'button', className: 'fb-stat-tile fb-stat-tile--urgent', onClick: () => { ui.filterStatus = 'urgent'; render(); } },
      el('span', { className: 'fb-stat-num tabular' }, summary.urgent),
      el('span', { className: 'fb-stat-lbl' }, s.statUrgent)
    ),
    el(
      'button',
      { type: 'button', className: 'fb-stat-tile fb-stat-tile--soon', onClick: () => { ui.filterStatus = 'soon'; render(); } },
      el('span', { className: 'fb-stat-num tabular' }, summary.soon),
      el('span', { className: 'fb-stat-lbl' }, s.statSoon)
    )
  );

  const composer = el(
    'form',
    {
      className: 'fb-card',
      onSubmit: (e) => {
        e.preventDefault();
        handleAddFridgeItem(e.currentTarget);
      },
    },
    el(
      'div',
      { className: 'fb-composer-top' },
      el('div', { className: 'fb-avatar' }, icon('plus', 20)),
      el('input', {
        type: 'text',
        name: 'name',
        className: 'fb-pill-input',
        placeholder: ui.lang === 'tr' ? 'Dolaba ne koyuyorsun? (Örn. Süzme yoğurt, süt...)' : 'What did you put in the fridge?',
        maxlength: '80',
        required: true,
      })
    ),
    el(
      'div',
      { className: 'fb-composer-row' },
      el(
        'select',
        { name: 'category', className: 'fb-select', style: 'flex:1;min-width:140px', 'aria-label': s.addCategory },
        CATEGORIES.map((cat) => el('option', { value: cat }, s.categories[cat]))
      ),
      el('input', { type: 'number', name: 'qty', className: 'fb-input-box fb-qty-input', value: '1', min: '0.1', step: 'any' }),
      el('select', { name: 'unit', className: 'fb-select' }, UNITS.map((u) => el('option', { value: u }, u))),
      expiryInputRef
    ),
    el(
      'div',
      { className: 'fb-composer-foot' },
      el(
        'div',
        { className: 'fb-chip-group' },
        [3, 7, 14, 30].map((d) =>
          el(
            'button',
            {
              type: 'button',
              className: 'fb-chip',
              onClick: () => { if (expiryInputRef) expiryInputRef.value = addDaysToDateStr(todayStr, d); },
            },
            `+${d}${ui.lang === 'tr' ? 'g' : 'd'}`
          )
        )
      ),
      el('button', { type: 'submit', className: 'fb-btn fb-btn--primary' }, icon('plus', 16), s.addSubmit)
    )
  );

  const mobileFilters = el(
    'div',
    { className: 'fb-mobile-filters' },
    [
      ['all', s.filterAll],
      ['expired', s.filterExpired],
      ['urgent', s.filterUrgent],
      ['soon', s.filterSoon],
      ['fresh', s.filterFresh],
    ].map(([key, lbl]) =>
      el(
        'button',
        {
          type: 'button',
          className: ui.filterStatus === key ? 'fb-filter-chip is-active' : 'fb-filter-chip',
          onClick: () => { ui.filterStatus = key; render(); },
        },
        lbl
      )
    )
  );

  const query = ui.search.trim().toLocaleLowerCase('tr-TR');
  const visible = sortFridgeItems(state.fridge, todayStr).filter((item) => {
    if (ui.filterStatus !== 'all' && getExpiryStatus(item.expiryDate, todayStr).status !== ui.filterStatus) return false;
    if (ui.filterCategory !== 'all' && item.category !== ui.filterCategory) return false;
    if (query && !item.name.toLocaleLowerCase('tr-TR').includes(query)) return false;
    return true;
  });

  const posts = visible.length === 0
    ? el('div', { className: 'fb-empty' }, s.emptyFridge)
    : visible.map((item) => {
        const { status } = getExpiryStatus(item.expiryDate, todayStr);
        return el(
          'article',
          { className: 'fb-post' },
          el(
            'div',
            { className: 'fb-post-body' },
            el(
              'div',
              { className: 'fb-post-left' },
              el('div', { className: `fb-status-avatar fb-status-avatar--${status}` }, icon('fridge', 18)),
              el(
                'div',
                { className: 'fb-post-info' },
                el('div', { className: 'fb-post-title-row' }, el('span', { className: 'fb-post-title' }, item.name), renderExpiryBadge(item, todayStr)),
                el('div', { className: 'fb-post-meta tabular' }, `${s.categories[item.category] || item.category} · SKT ${item.expiryDate}`)
              )
            )
          ),
          el(
            'div',
            { className: 'fb-post-actions' },
            el(
              'div',
              { className: 'fb-stepper' },
              el(
                'button',
                {
                  type: 'button',
                  className: 'fb-step-btn',
                  'aria-label': '-',
                  onClick: () => {
                    const step = item.unit === 'g' || item.unit === 'mL' ? 50 : 1;
                    const nextQty = Number((item.qty - step).toFixed(2));
                    if (nextQty <= 0) state.fridge = state.fridge.filter((x) => x.id !== item.id);
                    else item.qty = nextQty;
                    persistAndRender();
                  },
                },
                icon('minus', 14)
              ),
              el('span', { className: 'fb-step-val tabular' }, `${item.qty} ${item.unit}`),
              el(
                'button',
                {
                  type: 'button',
                  className: 'fb-step-btn',
                  'aria-label': '+',
                  onClick: () => {
                    const step = item.unit === 'g' || item.unit === 'mL' ? 50 : 1;
                    item.qty = Number((item.qty + step).toFixed(2));
                    persistAndRender();
                  },
                },
                icon('plus', 14)
              )
            ),
            el(
              'button',
              {
                type: 'button',
                className: 'fb-action-btn fb-action-btn--blue',
                onClick: () => {
                  const res = mergeIntoBasket(
                    state.basket,
                    [{ name: item.name, category: item.category, qty: 1, unit: item.unit, reason: 'low' }],
                    createId
                  );
                  state.basket = res.basket;
                  persistAndRender();
                  showToast(t().toastAddedBasket(1));
                },
              },
              icon('basket', 16),
              s.btnToMarket
            ),
            el(
              'button',
              {
                type: 'button',
                className: 'fb-action-btn fb-action-btn--red',
                onClick: () => {
                  state.fridge = state.fridge.filter((x) => x.id !== item.id);
                  persistAndRender();
                },
              },
              icon('check', 16),
              s.btnConsumed
            )
          )
        );
      });

  return [statStrip, composer, mobileFilters, posts];
}

function renderMarketFeed() {
  const s = t();
  const total = state.basket.length;
  const checkedCount = state.basket.filter((b) => b.checked).length;
  const pct = total > 0 ? Math.round((checkedCount / total) * 100) : 0;

  const progressCard = el(
    'section',
    { className: 'fb-card fb-progress-wrap' },
    el(
      'div',
      { className: 'fb-progress-head' },
      el('strong', { className: 'tabular', style: 'font-size:16px' }, s.basketProgress(checkedCount, total)),
      el(
        'div',
        { style: 'display:flex;gap:6px;flex-wrap:wrap' },
        el(
          'button',
          {
            type: 'button',
            className: 'fb-btn fb-btn--secondary',
            disabled: total === 0,
            onClick: async () => {
              const text = formatBasketPlainText(state.basket, s.categories, s.tabMarket);
              try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
              showToast(s.copied);
            },
          },
          icon('copy', 15),
          s.btnCopyList
        ),
        checkedCount > 0
          ? el('button', { type: 'button', className: 'fb-btn fb-btn--primary', onClick: openCheckoutModal }, s.btnCheckout, icon('arrowRight', 15))
          : null
      )
    ),
    el('div', { className: 'fb-progress-bar' }, el('div', { className: 'fb-progress-fill', style: `width:${pct}%` }))
  );

  const composer = el(
    'form',
    {
      className: 'fb-card',
      onSubmit: (e) => {
        e.preventDefault();
        handleAddBasketItem(e.currentTarget);
      },
    },
    el(
      'div',
      { className: 'fb-composer-top' },
      el('div', { className: 'fb-avatar' }, icon('basket', 19)),
      el('input', {
        type: 'text',
        name: 'name',
        className: 'fb-pill-input',
        placeholder: s.marketNamePlaceholder,
        maxlength: '80',
        required: true,
      })
    ),
    el(
      'div',
      { className: 'fb-composer-row' },
      el('select', { name: 'category', className: 'fb-select', style: 'flex:1;min-width:140px' }, CATEGORIES.map((cat) => el('option', { value: cat }, s.categories[cat]))),
      el('input', { type: 'number', name: 'qty', className: 'fb-input-box fb-qty-input', value: '1', min: '0.1', step: 'any' }),
      el('select', { name: 'unit', className: 'fb-select' }, UNITS.map((u) => el('option', { value: u }, u)))
    ),
    el(
      'div',
      { className: 'fb-composer-foot' },
      el('input', { type: 'text', name: 'note', className: 'fb-input-box', style: 'flex:1;min-width:180px', placeholder: s.marketNotePlaceholder, maxlength: '80' }),
      el('button', { type: 'submit', className: 'fb-btn fb-btn--primary' }, icon('plus', 16), s.marketAddSubmit)
    )
  );

  const groups = groupBasketByCategory(state.basket);
  const groupsEl = groups.length === 0
    ? el('div', { className: 'fb-empty' }, s.emptyBasket)
    : groups.map((group) =>
        el(
          'section',
          { style: 'display:flex;flex-direction:column;gap:8px' },
          el('div', { className: 'fb-aisle-title' }, el('span', null, s.categories[group.category] || group.category), el('span', { className: 'tabular' }, group.items.length)),
          group.items.map((item) => {
            const reasonMap = { expired: s.reasonExpired, urgent: s.reasonUrgent, low: s.reasonLow };
            return el(
              'article',
              { className: item.checked ? 'fb-basket-row is-checked' : 'fb-basket-row' },
              el(
                'div',
                {
                  className: 'fb-check-trigger',
                  role: 'checkbox',
                  'aria-checked': String(item.checked),
                  tabindex: '0',
                  onClick: () => { item.checked = !item.checked; persistAndRender(); },
                  onKeydown: (e) => {
                    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); item.checked = !item.checked; persistAndRender(); }
                  },
                },
                el('span', { className: 'fb-checkbox' }, icon('check', 14)),
                el(
                  'div',
                  { className: 'fb-post-info' },
                  el(
                    'div',
                    { className: 'fb-post-title-row' },
                    el('span', { className: 'fb-post-title' }, item.name),
                    reasonMap[item.sourceReason]
                      ? el('span', { className: `fb-badge fb-badge--${item.sourceReason === 'expired' ? 'expired' : 'urgent'}` }, reasonMap[item.sourceReason])
                      : null
                  ),
                  item.note ? el('div', { className: 'fb-post-meta' }, item.note) : null
                )
              ),
              el(
                'div',
                { style: 'display:flex;align-items:center;gap:6px' },
                el(
                  'div',
                  { className: 'fb-stepper' },
                  el(
                    'button',
                    {
                      type: 'button',
                      className: 'fb-step-btn',
                      onClick: () => {
                        const nextQty = Number((item.qty - 1).toFixed(2));
                        if (nextQty <= 0) state.basket = state.basket.filter((x) => x.id !== item.id);
                        else item.qty = nextQty;
                        persistAndRender();
                      },
                    },
                    icon('minus', 14)
                  ),
                  el('span', { className: 'fb-step-val tabular' }, `${item.qty} ${item.unit}`),
                  el(
                    'button',
                    {
                      type: 'button',
                      className: 'fb-step-btn',
                      onClick: () => { item.qty = Number((item.qty + 1).toFixed(2)); persistAndRender(); },
                    },
                    icon('plus', 14)
                  )
                ),
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'fb-circle-btn',
                    style: 'width:32px;height:32px',
                    'aria-label': 'Remove',
                    onClick: () => { state.basket = state.basket.filter((x) => x.id !== item.id); persistAndRender(); },
                  },
                  icon('trash', 15)
                )
              )
            );
          })
        )
      );

  return [progressCard, composer, groupsEl];
}

function renderCheckoutModal() {
  if (!ui.checkoutOpen) return null;
  const s = t();
  const checkedItems = state.basket.filter((b) => b.checked);
  if (checkedItems.length === 0) return null;

  return el(
    'div',
    {
      className: 'modal-backdrop',
      onClick: (e) => { if (e.target === e.currentTarget) { ui.checkoutOpen = false; render(); } },
    },
    el(
      'div',
      { className: 'modal-card', role: 'dialog', 'aria-modal': 'true' },
      el(
        'div',
        { className: 'modal-head' },
        el('h2', { className: 'modal-title' }, s.checkoutTitle),
        el('button', { type: 'button', className: 'fb-circle-btn', style: 'width:34px;height:34px', onClick: () => { ui.checkoutOpen = false; render(); } }, icon('x', 16))
      ),
      el(
        'div',
        { className: 'modal-body' },
        el('p', { className: 'modal-desc' }, s.checkoutDesc),
        checkedItems.map((item) =>
          el(
            'div',
            { className: 'checkout-row' },
            el('div', null, el('strong', null, item.name), el('span', { className: 'fb-post-meta' }, ` (${item.qty} ${item.unit})`)),
            el('input', {
              type: 'date',
              className: 'fb-input-box',
              value: ui.checkoutDates[item.id] || '',
              onChange: (e) => { ui.checkoutDates[item.id] = e.currentTarget.value; },
            })
          )
        )
      ),
      el(
        'div',
        { className: 'modal-foot' },
        el('button', { type: 'button', className: 'fb-btn fb-btn--secondary', onClick: () => { ui.checkoutOpen = false; render(); } }, s.checkoutCancel),
        el('button', { type: 'button', className: 'fb-btn fb-btn--primary', onClick: confirmCheckout }, icon('check', 15), s.checkoutConfirm)
      )
    )
  );
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;
  const todayStr = formatLocalDate();
  const summary = computeFridgeSummary(state.fridge, todayStr);
  const restockCandidates = findRestockCandidates(state.fridge, state.basket, todayStr);
  const uncheckedBasket = state.basket.filter((b) => !b.checked).length;

  const toastEl = el('div', { id: 'dl-toast', className: ui.toast ? 'toast is-visible' : 'toast', role: 'status' }, ui.toast);

  const nodes = [
    renderTopbar(summary, uncheckedBasket),
    el(
      'div',
      { className: 'fb-shell' },
      renderLeftRail(summary, todayStr),
      el('main', { className: 'fb-feed' }, ui.tab === 'fridge' ? renderFridgeFeed(summary, todayStr) : renderMarketFeed()),
      renderRightRail(restockCandidates, todayStr)
    ),
    renderCheckoutModal(),
    toastEl,
  ].filter(Boolean);

  root.replaceChildren(...nodes);
}

render();
