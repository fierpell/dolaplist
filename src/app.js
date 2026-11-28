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

// Safe declarative DOM builder (zero innerHTML — XSS-safe by construction)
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
  for (const child of children.flat()) {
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
  }, 2600);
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
  return el('span', { className: `badge badge-${status}` }, icon('clock', 12), label);
}

function renderSidebar(todayStr, uncheckedBasket) {
  const s = t();
  return el(
    'aside',
    { className: 'sidebar' },
    el(
      'div',
      null,
      el(
        'div',
        { className: 'brand-row' },
        el('div', { className: 'brand-mark' }, icon('fridge', 19)),
        el('div', null, el('div', { className: 'brand-name' }, s.brand), el('div', { className: 'brand-sub' }, ui.lang === 'tr' ? 'Mutfak & Sepet' : 'Pantry & Basket'))
      ),
      el(
        'nav',
        { className: 'nav-stack', 'aria-label': 'Navigation' },
        el(
          'button',
          {
            type: 'button',
            className: ui.tab === 'fridge' ? 'nav-item is-active' : 'nav-item',
            onClick: () => { ui.tab = 'fridge'; render(); },
          },
          el('span', { className: 'nav-item__left' }, icon('fridge', 18), s.tabFridge),
          el('span', { className: 'nav-badge tabular' }, state.fridge.length)
        ),
        el(
          'button',
          {
            type: 'button',
            className: ui.tab === 'market' ? 'nav-item is-active' : 'nav-item',
            onClick: () => { ui.tab = 'market'; render(); },
          },
          el('span', { className: 'nav-item__left' }, icon('basket', 18), s.tabMarket),
          el('span', { className: 'nav-badge tabular' }, uncheckedBasket)
        )
      ),
      el(
        'div',
        { className: 'sidebar-cta' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn--primary btn--block',
            onClick: () => {
              const target = document.getElementById('dl-quick-input');
              if (target) target.focus();
            },
          },
          icon('plus', 16),
          ui.tab === 'fridge' ? s.addSubmit : s.marketAddSubmit
        )
      )
    ),
    el(
      'div',
      { className: 'sidebar-foot' },
      el(
        'div',
        { className: 'sidebar-tools' },
        el(
          'button',
          { type: 'button', className: 'btn btn--secondary btn--sm', style: 'flex:1', onClick: toggleTheme },
          icon(ui.theme === 'dark' ? 'sun' : 'moon', 15),
          ui.theme === 'dark' ? s.themeLight : s.themeDark
        ),
        el(
          'button',
          { type: 'button', className: 'btn btn--secondary btn--sm', onClick: toggleLang },
          ui.lang.toUpperCase()
        )
      ),
      el(
        'div',
        { className: 'sidebar-links' },
        el('button', { type: 'button', className: 'link-btn', onClick: exportBackup }, icon('download', 13), s.backupExport),
        el('button', { type: 'button', className: 'link-btn', onClick: triggerImportBackup }, icon('upload', 13), s.backupImport),
        el(
          'button',
          {
            type: 'button',
            className: 'link-btn',
            onClick: () => { state = createSampleState(todayStr); persistAndRender(); },
          },
          s.resetSample
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'link-btn link-btn--danger',
            onClick: () => { state = { version: 1, fridge: [], basket: [] }; persistAndRender(); },
          },
          s.clearAll
        )
      )
    )
  );
}

function renderFridgeView(todayStr) {
  const s = t();
  const summary = computeFridgeSummary(state.fridge, todayStr);
  const restockCandidates = findRestockCandidates(state.fridge, state.basket, todayStr);
  const attentionCount = summary.expired + summary.urgent;

  const header = el(
    'header',
    { className: 'screen-header' },
    el(
      'div',
      null,
      el('div', { className: 'screen-greeting' }, s.tagline),
      el('h1', { className: 'screen-title' }, s.tabFridge)
    ),
    el(
      'div',
      { className: 'header-pills' },
      attentionCount > 0
        ? el('span', { className: 'brass-pill tabular' }, icon('clock', 14), `${attentionCount} ${ui.lang === 'tr' ? 'öncelikli' : 'urgent'}`)
        : null,
      el(
        'div',
        { className: 'mobile-tools' },
        el('button', { type: 'button', className: 'icon-btn', onClick: toggleLang, 'aria-label': 'Language' }, ui.lang.toUpperCase()),
        el('button', { type: 'button', className: 'icon-btn', onClick: toggleTheme, 'aria-label': 'Theme' }, icon(ui.theme === 'dark' ? 'sun' : 'moon', 16))
      )
    )
  );

  const heroCard = el(
    'section',
    { className: restockCandidates.length > 0 ? 'home-hero' : 'home-hero home-hero--calm' },
    el(
      'div',
      { className: 'hero-top' },
      el('span', { className: 'hero-badge' }, el('span', { className: 'pulse-dot' }), ui.lang === 'tr' ? 'SKT Radarı' : 'Expiry Radar'),
      el('span', { className: 'hero-date tabular' }, todayStr)
    ),
    el(
      'div',
      { className: 'hero-main' },
      el(
        'div',
        { className: 'hero-count-wrap' },
        el('span', { className: 'hero-count tabular' }, restockCandidates.length > 0 ? restockCandidates.length : summary.total),
        el(
          'div',
          { className: 'hero-copy' },
          el(
            'span',
            { className: 'hero-title' },
            restockCandidates.length > 0
              ? (ui.lang === 'tr' ? 'ürün markete hazır' : 'items ready for market')
              : (ui.lang === 'tr' ? 'tüm ürünler güvende' : 'all items fresh')
          ),
          el(
            'span',
            { className: 'hero-sub' },
            restockCandidates.length > 0
              ? restockCandidates.slice(0, 4).map((c) => c.name).join(' · ')
              : (ui.lang === 'tr' ? 'Acil son kullanma tarihi uyarısı yok.' : 'No urgent expiry alerts right now.')
          )
        )
      ),
      restockCandidates.length > 0
        ? el(
            'button',
            {
              type: 'button',
              className: 'hero-cta',
              onClick: () => {
                const res = mergeIntoBasket(state.basket, restockCandidates, createId);
                state.basket = res.basket;
                persistAndRender();
                showToast(t().toastAddedBasket(restockCandidates.length));
              },
            },
            s.restockAction,
            icon('arrowRight', 16)
          )
        : null
    ),
    el(
      'div',
      { className: 'hero-stats' },
      el('div', { className: 'mini-stat' }, el('span', { className: 'mini-stat__num tabular' }, summary.total), el('span', { className: 'mini-stat__lbl' }, s.statTotal)),
      el('div', { className: 'mini-stat' }, el('span', { className: 'mini-stat__num tabular' }, summary.expired), el('span', { className: 'mini-stat__lbl' }, s.statExpired)),
      el('div', { className: 'mini-stat' }, el('span', { className: 'mini-stat__num tabular' }, summary.urgent), el('span', { className: 'mini-stat__lbl' }, s.statUrgent)),
      el('div', { className: 'mini-stat' }, el('span', { className: 'mini-stat__num tabular' }, summary.soon), el('span', { className: 'mini-stat__lbl' }, s.statSoon))
    )
  );

  const defaultExpiry = addDaysToDateStr(todayStr, 7);
  let expiryInputRef = null;
  const quickChips = [3, 7, 14, 30].map((d) =>
    el(
      'button',
      {
        type: 'button',
        className: 'chip',
        onClick: () => {
          if (expiryInputRef) expiryInputRef.value = addDaysToDateStr(todayStr, d);
        },
      },
      `+${d}${ui.lang === 'tr' ? 'g' : 'd'}`
    )
  );

  expiryInputRef = el('input', {
    type: 'date',
    name: 'expiryDate',
    className: 'input input--sm',
    value: defaultExpiry,
    required: true,
    'aria-label': s.addExpiry,
  });

  const addForm = el(
    'form',
    {
      className: 'card',
      onSubmit: (e) => {
        e.preventDefault();
        handleAddFridgeItem(e.currentTarget);
      },
    },
    el('div', { className: 'card-head' }, el('span', { className: 'card-kicker' }, s.addTitle)),
    el(
      'div',
      { className: 'form-grid' },
      el('input', {
        id: 'dl-quick-input',
        type: 'text',
        name: 'name',
        className: 'input',
        placeholder: s.addNamePlaceholder,
        maxlength: '80',
        required: true,
      }),
      el(
        'select',
        { name: 'category', className: 'input', 'aria-label': s.addCategory },
        CATEGORIES.map((cat) => el('option', { value: cat }, s.categories[cat]))
      ),
      el('input', {
        type: 'number',
        name: 'qty',
        className: 'input',
        value: '1',
        min: '0.1',
        step: 'any',
        'aria-label': s.addQty,
      }),
      el(
        'select',
        { name: 'unit', className: 'input', 'aria-label': s.addUnit },
        UNITS.map((u) => el('option', { value: u }, u))
      )
    ),
    el(
      'div',
      { className: 'form-bottom' },
      el(
        'div',
        { className: 'expiry-row' },
        el('span', { className: 'field-label' }, s.addExpiry),
        expiryInputRef,
        el('div', { className: 'chip-row' }, quickChips)
      ),
      el('button', { type: 'submit', className: 'btn btn--primary' }, icon('plus', 16), s.addSubmit)
    )
  );

  const statusFilters = [
    ['all', s.filterAll],
    ['expired', s.filterExpired],
    ['urgent', s.filterUrgent],
    ['soon', s.filterSoon],
    ['fresh', s.filterFresh],
  ];

  const toolbar = el(
    'div',
    { className: 'toolbar' },
    el(
      'div',
      { className: 'segmented' },
      statusFilters.map(([key, lbl]) =>
        el(
          'button',
          {
            type: 'button',
            className: ui.filterStatus === key ? 'segmented__opt is-active' : 'segmented__opt',
            onClick: () => { ui.filterStatus = key; render(); },
          },
          lbl
        )
      )
    ),
    el(
      'div',
      { className: 'toolbar-right' },
      el(
        'select',
        {
          className: 'input input--sm',
          value: ui.filterCategory,
          onChange: (e) => { ui.filterCategory = e.currentTarget.value; render(); },
        },
        el('option', { value: 'all', selected: ui.filterCategory === 'all' }, s.filterAll),
        CATEGORIES.map((cat) => el('option', { value: cat, selected: ui.filterCategory === cat }, s.categories[cat]))
      ),
      el(
        'div',
        { className: 'search-wrap' },
        icon('search', 15),
        el('input', {
          type: 'search',
          className: 'input input--sm',
          placeholder: s.searchPlaceholder,
          value: ui.search,
          onInput: (e) => { ui.search = e.currentTarget.value; render(); },
        })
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

  const listEl = visible.length === 0
    ? el('div', { className: 'empty-state' }, el('div', { className: 'empty-icon' }, icon('fridge', 24)), el('p', { className: 'empty-text' }, s.emptyFridge))
    : el(
        'div',
        { className: 'item-list' },
        visible.map((item) => {
          const { status } = getExpiryStatus(item.expiryDate, todayStr);
          return el(
            'article',
            { className: 'item-card' },
            el(
              'div',
              { className: 'item-card__left' },
              el('span', { className: `status-dot status-dot--${status}` }),
              el(
                'div',
                { className: 'item-info' },
                el('div', { className: 'item-title-row' }, el('span', { className: 'item-name' }, item.name), renderExpiryBadge(item, todayStr)),
                el(
                  'div',
                  { className: 'item-meta' },
                  el('span', { className: 'cat-tag' }, s.categories[item.category] || item.category),
                  el('span', { className: 'tabular' }, `SKT ${item.expiryDate}`)
                )
              )
            ),
            el(
              'div',
              { className: 'item-actions' },
              el(
                'div',
                { className: 'stepper' },
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'stepper__btn',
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
                el('span', { className: 'stepper__val tabular' }, `${item.qty} ${item.unit}`),
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'stepper__btn',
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
                  className: 'btn btn--secondary btn--sm',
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
                icon('basket', 14),
                s.btnToMarket
              ),
              el(
                'button',
                {
                  type: 'button',
                  className: 'btn btn--clay btn--sm',
                  onClick: () => {
                    state.fridge = state.fridge.filter((x) => x.id !== item.id);
                    persistAndRender();
                  },
                },
                icon('check', 14),
                s.btnConsumed
              )
            )
          );
        })
      );

  return [header, heroCard, addForm, toolbar, listEl];
}

function renderMarketView(todayStr) {
  const s = t();
  const total = state.basket.length;
  const checkedCount = state.basket.filter((b) => b.checked).length;
  const pct = total > 0 ? Math.round((checkedCount / total) * 100) : 0;

  const header = el(
    'header',
    { className: 'screen-header' },
    el(
      'div',
      null,
      el('div', { className: 'screen-greeting' }, ui.lang === 'tr' ? 'Reyon sırasıyla alışveriş' : 'Aisle-grouped shopping'),
      el('h1', { className: 'screen-title' }, s.tabMarket)
    ),
    el(
      'div',
      { className: 'header-pills' },
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn--secondary btn--sm',
          disabled: total === 0,
          onClick: async () => {
            const text = formatBasketPlainText(state.basket, s.categories, s.tabMarket);
            try {
              await navigator.clipboard.writeText(text);
            } catch {
              // Clipboard unavailable in insecure context
            }
            showToast(s.copied);
          },
        },
        icon('copy', 14),
        s.btnCopyList
      ),
      el(
        'div',
        { className: 'mobile-tools' },
        el('button', { type: 'button', className: 'icon-btn', onClick: toggleTheme, 'aria-label': 'Theme' }, icon(ui.theme === 'dark' ? 'sun' : 'moon', 16))
      )
    )
  );

  const heroBasket = el(
    'section',
    { className: total > 0 ? 'home-hero' : 'home-hero home-hero--calm' },
    el(
      'div',
      { className: 'hero-top' },
      el('span', { className: 'hero-badge' }, el('span', { className: 'pulse-dot' }), ui.lang === 'tr' ? 'Sepet Durumu' : 'Basket Progress'),
      el('span', { className: 'hero-date tabular' }, `${pct}%`)
    ),
    el(
      'div',
      { className: 'hero-main' },
      el(
        'div',
        { className: 'hero-count-wrap' },
        el('span', { className: 'hero-count tabular' }, `${checkedCount}/${total}`),
        el('div', { className: 'hero-copy' }, el('span', { className: 'hero-title' }, s.basketProgress(checkedCount, total)), el('span', { className: 'hero-sub' }, todayStr))
      ),
      checkedCount > 0
        ? el(
            'button',
            { type: 'button', className: 'hero-cta', onClick: openCheckoutModal },
            s.btnCheckout,
            icon('arrowRight', 16)
          )
        : null
    ),
    el('div', { className: 'progress-track' }, el('div', { className: 'progress-fill', style: `width:${pct}%` }))
  );

  const addForm = el(
    'form',
    {
      className: 'card',
      onSubmit: (e) => {
        e.preventDefault();
        handleAddBasketItem(e.currentTarget);
      },
    },
    el('div', { className: 'card-head' }, el('span', { className: 'card-kicker' }, s.marketAddTitle)),
    el(
      'div',
      { className: 'form-grid' },
      el('input', {
        id: 'dl-quick-input',
        type: 'text',
        name: 'name',
        className: 'input',
        placeholder: s.marketNamePlaceholder,
        maxlength: '80',
        required: true,
      }),
      el(
        'select',
        { name: 'category', className: 'input', 'aria-label': s.addCategory },
        CATEGORIES.map((cat) => el('option', { value: cat }, s.categories[cat]))
      ),
      el('input', { type: 'number', name: 'qty', className: 'input', value: '1', min: '0.1', step: 'any' }),
      el('select', { name: 'unit', className: 'input' }, UNITS.map((u) => el('option', { value: u }, u)))
    ),
    el(
      'div',
      { className: 'form-bottom' },
      el('input', {
        type: 'text',
        name: 'note',
        className: 'input input--sm',
        style: 'flex:1;min-width:200px',
        placeholder: s.marketNotePlaceholder,
        maxlength: '80',
      }),
      el('button', { type: 'submit', className: 'btn btn--primary' }, icon('plus', 16), s.marketAddSubmit)
    )
  );

  const groups = groupBasketByCategory(state.basket);
  const groupsEl = groups.length === 0
    ? el('div', { className: 'empty-state' }, el('div', { className: 'empty-icon' }, icon('basket', 24)), el('p', { className: 'empty-text' }, s.emptyBasket))
    : el(
        'div',
        { className: 'item-list', style: 'gap:18px' },
        groups.map((group) =>
          el(
            'section',
            { className: 'aisle-section' },
            el('div', { className: 'aisle-header' }, el('span', { className: 'aisle-title' }, s.categories[group.category] || group.category), el('span', { className: 'nav-badge tabular' }, group.items.length)),
            el(
              'div',
              { className: 'item-list' },
              group.items.map((item) => {
                const reasonMap = { expired: s.reasonExpired, urgent: s.reasonUrgent, low: s.reasonLow };
                return el(
                  'article',
                  { className: item.checked ? 'item-card is-checked' : 'item-card' },
                  el(
                    'div',
                    {
                      className: 'basket-check',
                      role: 'checkbox',
                      'aria-checked': String(item.checked),
                      tabindex: '0',
                      onClick: () => { item.checked = !item.checked; persistAndRender(); },
                      onKeydown: (e) => {
                        if (e.key === ' ' || e.key === 'Enter') {
                          e.preventDefault();
                          item.checked = !item.checked;
                          persistAndRender();
                        }
                      },
                    },
                    el('span', { className: 'check-box' }, icon('check', 14)),
                    el(
                      'div',
                      { className: 'item-info' },
                      el(
                        'div',
                        { className: 'item-title-row' },
                        el('span', { className: 'item-name' }, item.name),
                        reasonMap[item.sourceReason]
                          ? el('span', { className: `badge badge-${item.sourceReason === 'expired' ? 'expired' : 'urgent'}` }, reasonMap[item.sourceReason])
                          : null
                      ),
                      item.note ? el('div', { className: 'item-meta' }, item.note) : null
                    )
                  ),
                  el(
                    'div',
                    { className: 'item-actions' },
                    el(
                      'div',
                      { className: 'stepper' },
                      el(
                        'button',
                        {
                          type: 'button',
                          className: 'stepper__btn',
                          onClick: () => {
                            const nextQty = Number((item.qty - 1).toFixed(2));
                            if (nextQty <= 0) state.basket = state.basket.filter((x) => x.id !== item.id);
                            else item.qty = nextQty;
                            persistAndRender();
                          },
                        },
                        icon('minus', 14)
                      ),
                      el('span', { className: 'stepper__val tabular' }, `${item.qty} ${item.unit}`),
                      el(
                        'button',
                        {
                          type: 'button',
                          className: 'stepper__btn',
                          onClick: () => { item.qty = Number((item.qty + 1).toFixed(2)); persistAndRender(); },
                        },
                        icon('plus', 14)
                      )
                    ),
                    el(
                      'button',
                      {
                        type: 'button',
                        className: 'icon-btn',
                        'aria-label': 'Remove',
                        onClick: () => { state.basket = state.basket.filter((x) => x.id !== item.id); persistAndRender(); },
                      },
                      icon('trash', 15)
                    )
                  )
                );
              })
            )
          )
        )
      );

  return [header, heroBasket, addForm, groupsEl];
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
      onClick: (e) => {
        if (e.target === e.currentTarget) { ui.checkoutOpen = false; render(); }
      },
    },
    el(
      'div',
      { className: 'modal-card', role: 'dialog', 'aria-modal': 'true' },
      el('h2', { className: 'modal-title' }, s.checkoutTitle),
      el('p', { className: 'modal-desc' }, s.checkoutDesc),
      el(
        'div',
        { className: 'checkout-list' },
        checkedItems.map((item) =>
          el(
            'div',
            { className: 'checkout-row' },
            el('div', null, el('strong', null, item.name), el('span', { className: 'item-meta' }, ` ${item.qty} ${item.unit}`)),
            el('input', {
              type: 'date',
              className: 'input input--sm',
              value: ui.checkoutDates[item.id] || '',
              onChange: (e) => { ui.checkoutDates[item.id] = e.currentTarget.value; },
            })
          )
        )
      ),
      el(
        'div',
        { className: 'modal-actions' },
        el('button', { type: 'button', className: 'btn btn--secondary', onClick: () => { ui.checkoutOpen = false; render(); } }, s.checkoutCancel),
        el('button', { type: 'button', className: 'btn btn--primary', onClick: confirmCheckout }, icon('check', 15), s.checkoutConfirm)
      )
    )
  );
}

function renderMobileDock(uncheckedBasket) {
  const s = t();
  return el(
    'nav',
    { className: 'mobile-dock', 'aria-label': 'Mobile Navigation' },
    el(
      'div',
      { className: 'mobile-dock__inner' },
      el(
        'button',
        { type: 'button', className: ui.tab === 'fridge' ? 'dock-tab is-active' : 'dock-tab', onClick: () => { ui.tab = 'fridge'; render(); } },
        icon('fridge', 17),
        s.tabFridge,
        el('span', { className: 'nav-badge tabular' }, state.fridge.length)
      ),
      el(
        'button',
        { type: 'button', className: ui.tab === 'market' ? 'dock-tab is-active' : 'dock-tab', onClick: () => { ui.tab = 'market'; render(); } },
        icon('basket', 17),
        s.tabMarket,
        el('span', { className: 'nav-badge tabular' }, uncheckedBasket)
      )
    )
  );
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;
  const todayStr = formatLocalDate();
  const uncheckedBasket = state.basket.filter((b) => !b.checked).length;

  const toastEl = el('div', { id: 'dl-toast', className: ui.toast ? 'toast is-visible' : 'toast', role: 'status' }, ui.toast);

  root.replaceChildren(
    el(
      'div',
      { className: 'app-layout' },
      renderSidebar(todayStr, uncheckedBasket),
      el('main', { className: 'main-canvas' }, el('div', { className: 'main-inner' }, ui.tab === 'fridge' ? renderFridgeView(todayStr) : renderMarketView(todayStr)))
    ),
    renderMobileDock(uncheckedBasket),
    renderCheckoutModal(),
    toastEl
  );
}

render();
