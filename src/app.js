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

// Safe declarative DOM builder (uses textContent / createTextNode only — zero innerHTML)
function el(tag, attrs = null, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'className') {
        node.className = v;
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'required') {
        node[k] = Boolean(v);
      } else if (k === 'value') {
        node.value = String(v);
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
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
    renderToastOnly();
  }, 2600);
  renderToastOnly();
}

function renderToastOnly() {
  const existing = document.getElementById('dl-toast');
  if (!existing) return;
  existing.textContent = ui.toast;
  existing.className = ui.toast ? 'toast toast-visible' : 'toast';
}

function persistAndRender() {
  saveState(state);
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
  return el('span', { className: `badge badge-${status}` }, label);
}

function renderFridgeView(todayStr) {
  const s = t();
  const summary = computeFridgeSummary(state.fridge, todayStr);
  const restockCandidates = findRestockCandidates(state.fridge, state.basket, todayStr);

  const defaultExpiry = addDaysToDateStr(todayStr, 7);
  let expiryInputRef = null;

  const quickChips = [3, 7, 14, 30].map((d) =>
    el(
      'button',
      {
        type: 'button',
        className: 'chip-btn',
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
    className: 'input',
    value: defaultExpiry,
    required: true,
    'aria-label': s.addExpiry,
  });

  const addForm = el(
    'form',
    {
      className: 'card add-form',
      onSubmit: (e) => {
        e.preventDefault();
        handleAddFridgeItem(e.currentTarget);
      },
    },
    el('div', { className: 'section-label' }, s.addTitle),
    el(
      'div',
      { className: 'form-grid' },
      el('input', {
        type: 'text',
        name: 'name',
        className: 'input input-grow',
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
        className: 'input input-qty',
        value: '1',
        min: '0.1',
        step: 'any',
        'aria-label': s.addQty,
      }),
      el(
        'select',
        { name: 'unit', className: 'input input-unit', 'aria-label': s.addUnit },
        UNITS.map((u) => el('option', { value: u }, u))
      )
    ),
    el(
      'div',
      { className: 'form-row-bottom' },
      el(
        'div',
        { className: 'expiry-group' },
        el('label', { className: 'field-hint' }, s.addExpiry),
        expiryInputRef,
        el('div', { className: 'chip-row' }, quickChips)
      ),
      el('button', { type: 'submit', className: 'btn btn-primary' }, s.addSubmit)
    )
  );

  const statsBar = el(
    'div',
    { className: 'stats-grid' },
    el('div', { className: 'stat-box' }, el('span', { className: 'stat-num' }, summary.total), el('span', { className: 'stat-lbl' }, s.statTotal)),
    el('div', { className: 'stat-box stat-expired' }, el('span', { className: 'stat-num' }, summary.expired), el('span', { className: 'stat-lbl' }, s.statExpired)),
    el('div', { className: 'stat-box stat-urgent' }, el('span', { className: 'stat-num' }, summary.urgent), el('span', { className: 'stat-lbl' }, s.statUrgent)),
    el('div', { className: 'stat-box stat-soon' }, el('span', { className: 'stat-num' }, summary.soon), el('span', { className: 'stat-lbl' }, s.statSoon))
  );

  const restockStrip = restockCandidates.length > 0
    ? el(
        'div',
        { className: 'restock-banner' },
        el(
          'div',
          { className: 'restock-copy' },
          el('strong', null, s.restockBanner(restockCandidates.length)),
          el(
            'span',
            { className: 'restock-names' },
            restockCandidates.slice(0, 4).map((c) => c.name).join(', ') +
              (restockCandidates.length > 4 ? ` +${restockCandidates.length - 4}` : '')
          )
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-accent',
            onClick: () => {
              const res = mergeIntoBasket(state.basket, restockCandidates, createId);
              state.basket = res.basket;
              persistAndRender();
              showToast(t().toastAddedBasket(restockCandidates.length));
            },
          },
          s.restockAction
        )
      )
    : null;

  const statusFilters = [
    ['all', s.filterAll],
    ['expired', s.filterExpired],
    ['urgent', s.filterUrgent],
    ['soon', s.filterSoon],
    ['fresh', s.filterFresh],
  ];

  const filterBar = el(
    'div',
    { className: 'filter-bar' },
    el(
      'div',
      { className: 'pill-group' },
      statusFilters.map(([key, lbl]) =>
        el(
          'button',
          {
            type: 'button',
            className: ui.filterStatus === key ? 'pill pill-active' : 'pill',
            onClick: () => {
              ui.filterStatus = key;
              render();
            },
          },
          lbl
        )
      )
    ),
    el(
      'div',
      { className: 'filter-right' },
      el(
        'select',
        {
          className: 'input input-compact',
          value: ui.filterCategory,
          onChange: (e) => {
            ui.filterCategory = e.currentTarget.value;
            render();
          },
        },
        el('option', { value: 'all', selected: ui.filterCategory === 'all' }, s.filterAll),
        CATEGORIES.map((cat) =>
          el('option', { value: cat, selected: ui.filterCategory === cat }, s.categories[cat])
        )
      ),
      el('input', {
        type: 'search',
        className: 'input input-compact',
        placeholder: s.searchPlaceholder,
        value: ui.search,
        onInput: (e) => {
          ui.search = e.currentTarget.value;
          render();
        },
      })
    )
  );

  const query = ui.search.trim().toLocaleLowerCase('tr-TR');
  const visible = sortFridgeItems(state.fridge, todayStr).filter((item) => {
    if (ui.filterStatus !== 'all' && getExpiryStatus(item.expiryDate, todayStr).status !== ui.filterStatus) {
      return false;
    }
    if (ui.filterCategory !== 'all' && item.category !== ui.filterCategory) return false;
    if (query && !item.name.toLocaleLowerCase('tr-TR').includes(query)) return false;
    return true;
  });

  const listEl = visible.length === 0
    ? el('div', { className: 'empty-box' }, s.emptyFridge)
    : el(
        'div',
        { className: 'item-list' },
        visible.map((item) =>
          el(
            'article',
            { className: `item-row status-${getExpiryStatus(item.expiryDate, todayStr).status}` },
            el(
              'div',
              { className: 'item-main' },
              el('div', { className: 'item-title-line' }, el('span', { className: 'item-name' }, item.name), renderExpiryBadge(item, todayStr)),
              el(
                'div',
                { className: 'item-meta' },
                el('span', null, s.categories[item.category] || item.category),
                el('span', { className: 'meta-sep' }, '/'),
                el('span', { className: 'tabular' }, `SKT: ${item.expiryDate}`)
              )
            ),
            el(
              'div',
              { className: 'item-controls' },
              el(
                'div',
                { className: 'stepper' },
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'step-btn',
                    'aria-label': '-',
                    onClick: () => {
                      const step = item.unit === 'g' || item.unit === 'mL' ? 50 : 1;
                      const nextQty = Number((item.qty - step).toFixed(2));
                      if (nextQty <= 0) {
                        state.fridge = state.fridge.filter((x) => x.id !== item.id);
                      } else {
                        item.qty = nextQty;
                      }
                      persistAndRender();
                    },
                  },
                  '-'
                ),
                el('span', { className: 'step-val tabular' }, `${item.qty} ${item.unit}`),
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'step-btn',
                    'aria-label': '+',
                    onClick: () => {
                      const step = item.unit === 'g' || item.unit === 'mL' ? 50 : 1;
                      item.qty = Number((item.qty + step).toFixed(2));
                      persistAndRender();
                    },
                  },
                  '+'
                )
              ),
              el(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-ghost',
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
                s.btnToMarket
              ),
              el(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-danger-ghost',
                  onClick: () => {
                    state.fridge = state.fridge.filter((x) => x.id !== item.id);
                    persistAndRender();
                  },
                },
                s.btnConsumed
              )
            )
          )
        )
      );

  return el('section', { className: 'view-stack' }, statsBar, restockStrip, addForm, filterBar, listEl);
}

function renderMarketView() {
  const s = t();
  const total = state.basket.length;
  const checkedCount = state.basket.filter((b) => b.checked).length;
  const pct = total > 0 ? Math.round((checkedCount / total) * 100) : 0;

  const addForm = el(
    'form',
    {
      className: 'card add-form',
      onSubmit: (e) => {
        e.preventDefault();
        handleAddBasketItem(e.currentTarget);
      },
    },
    el('div', { className: 'section-label' }, s.marketAddTitle),
    el(
      'div',
      { className: 'form-grid' },
      el('input', {
        type: 'text',
        name: 'name',
        className: 'input input-grow',
        placeholder: s.marketNamePlaceholder,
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
        className: 'input input-qty',
        value: '1',
        min: '0.1',
        step: 'any',
      }),
      el(
        'select',
        { name: 'unit', className: 'input input-unit' },
        UNITS.map((u) => el('option', { value: u }, u))
      )
    ),
    el(
      'div',
      { className: 'form-row-bottom' },
      el('input', {
        type: 'text',
        name: 'note',
        className: 'input input-grow',
        placeholder: s.marketNotePlaceholder,
        maxlength: '80',
      }),
      el('button', { type: 'submit', className: 'btn btn-primary' }, s.marketAddSubmit)
    )
  );

  const progressBar = el(
    'div',
    { className: 'card basket-header' },
    el(
      'div',
      { className: 'basket-progress-row' },
      el('span', { className: 'tabular basket-progress-label' }, s.basketProgress(checkedCount, total)),
      el(
        'div',
        { className: 'basket-actions' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost',
            disabled: total === 0,
            onClick: async () => {
              const text = formatBasketPlainText(state.basket, s.categories, s.tabMarket);
              try {
                await navigator.clipboard.writeText(text);
                showToast(s.copied);
              } catch {
                showToast(s.copied);
              }
            },
          },
          s.btnCopyList
        ),
        checkedCount > 0
          ? el(
              'button',
              {
                type: 'button',
                className: 'btn btn-primary',
                onClick: openCheckoutModal,
              },
              s.btnCheckout
            )
          : null,
        checkedCount > 0
          ? el(
              'button',
              {
                type: 'button',
                className: 'btn btn-danger-ghost',
                onClick: () => {
                  state.basket = state.basket.filter((b) => !b.checked);
                  persistAndRender();
                },
              },
              s.btnClearChecked
            )
          : null
      )
    ),
    el('div', { className: 'progress-track' }, el('div', { className: 'progress-fill', style: `width:${pct}%` }))
  );

  const groups = groupBasketByCategory(state.basket);
  const groupsEl = groups.length === 0
    ? el('div', { className: 'empty-box' }, s.emptyBasket)
    : el(
        'div',
        { className: 'aisle-stack' },
        groups.map((group) =>
          el(
            'section',
            { className: 'aisle-group' },
            el('h3', { className: 'aisle-title' }, s.categories[group.category] || group.category),
            el(
              'div',
              { className: 'item-list' },
              group.items.map((item) => {
                const reasonMap = {
                  expired: s.reasonExpired,
                  urgent: s.reasonUrgent,
                  low: s.reasonLow,
                };
                return el(
                  'div',
                  { className: item.checked ? 'basket-row basket-checked' : 'basket-row' },
                  el(
                    'label',
                    { className: 'basket-check-label' },
                    el('input', {
                      type: 'checkbox',
                      checked: item.checked,
                      onChange: () => {
                        item.checked = !item.checked;
                        persistAndRender();
                      },
                    }),
                    el(
                      'div',
                      { className: 'basket-item-info' },
                      el(
                        'div',
                        { className: 'item-title-line' },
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
                    { className: 'item-controls' },
                    el(
                      'div',
                      { className: 'stepper' },
                      el(
                        'button',
                        {
                          type: 'button',
                          className: 'step-btn',
                          onClick: () => {
                            const nextQty = Number((item.qty - 1).toFixed(2));
                            if (nextQty <= 0) state.basket = state.basket.filter((x) => x.id !== item.id);
                            else item.qty = nextQty;
                            persistAndRender();
                          },
                        },
                        '-'
                      ),
                      el('span', { className: 'step-val tabular' }, `${item.qty} ${item.unit}`),
                      el(
                        'button',
                        {
                          type: 'button',
                          className: 'step-btn',
                          onClick: () => {
                            item.qty = Number((item.qty + 1).toFixed(2));
                            persistAndRender();
                          },
                        },
                        '+'
                      )
                    ),
                    el(
                      'button',
                      {
                        type: 'button',
                        className: 'btn btn-danger-ghost',
                        onClick: () => {
                          state.basket = state.basket.filter((x) => x.id !== item.id);
                          persistAndRender();
                        },
                      },
                      '×'
                    )
                  )
                );
              })
            )
          )
        )
      );

  return el('section', { className: 'view-stack' }, progressBar, addForm, groupsEl);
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
        if (e.target === e.currentTarget) {
          ui.checkoutOpen = false;
          render();
        }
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
            el('div', null, el('strong', null, item.name), el('span', { className: 'item-meta' }, ` (${item.qty} ${item.unit})`)),
            el('input', {
              type: 'date',
              className: 'input input-compact',
              value: ui.checkoutDates[item.id] || '',
              onChange: (e) => {
                ui.checkoutDates[item.id] = e.currentTarget.value;
              },
            })
          )
        )
      ),
      el(
        'div',
        { className: 'modal-actions' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost',
            onClick: () => {
              ui.checkoutOpen = false;
              render();
            },
          },
          s.checkoutCancel
        ),
        el('button', { type: 'button', className: 'btn btn-primary', onClick: confirmCheckout }, s.checkoutConfirm)
      )
    )
  );
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;
  const s = t();
  const todayStr = formatLocalDate();
  const uncheckedBasket = state.basket.filter((b) => !b.checked).length;

  const header = el(
    'header',
    { className: 'topbar' },
    el(
      'div',
      { className: 'brand-block' },
      el('h1', { className: 'brand-title' }, s.brand),
      el('p', { className: 'brand-sub' }, s.tagline)
    ),
    el(
      'div',
      { className: 'topbar-tools' },
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-ghost btn-sm',
          onClick: () => {
            ui.lang = ui.lang === 'tr' ? 'en' : 'tr';
            window.localStorage.setItem('dolaplist.lang', ui.lang);
            render();
          },
        },
        ui.lang.toUpperCase()
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-ghost btn-sm',
          onClick: () => {
            ui.theme = ui.theme === 'dark' ? 'light' : 'dark';
            document.documentElement.dataset.theme = ui.theme;
            window.localStorage.setItem('dolaplist.theme', ui.theme);
            render();
          },
        },
        ui.theme === 'dark' ? s.themeLight : s.themeDark
      )
    )
  );

  const navTabs = el(
    'nav',
    { className: 'tab-bar', 'aria-label': 'Sections' },
    el(
      'button',
      {
        type: 'button',
        className: ui.tab === 'fridge' ? 'tab-btn tab-active' : 'tab-btn',
        onClick: () => {
          ui.tab = 'fridge';
          render();
        },
      },
      s.tabFridge,
      el('span', { className: 'tab-count tabular' }, state.fridge.length)
    ),
    el(
      'button',
      {
        type: 'button',
        className: ui.tab === 'market' ? 'tab-btn tab-active' : 'tab-btn',
        onClick: () => {
          ui.tab = 'market';
          render();
        },
      },
      s.tabMarket,
      el('span', { className: 'tab-count tabular' }, uncheckedBasket)
    )
  );

  const footer = el(
    'footer',
    { className: 'footer-bar' },
    el(
      'div',
      { className: 'footer-actions' },
      el('button', { type: 'button', className: 'link-btn', onClick: exportBackup }, s.backupExport),
      el('button', { type: 'button', className: 'link-btn', onClick: triggerImportBackup }, s.backupImport),
      el(
        'button',
        {
          type: 'button',
          className: 'link-btn',
          onClick: () => {
            state = createSampleState(todayStr);
            persistAndRender();
          },
        },
        s.resetSample
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'link-btn link-danger',
          onClick: () => {
            state = { version: 1, fridge: [], basket: [] };
            persistAndRender();
          },
        },
        s.clearAll
      )
    ),
    el('span', { className: 'footer-date tabular' }, todayStr)
  );

  const toastEl = el('div', { id: 'dl-toast', className: ui.toast ? 'toast toast-visible' : 'toast', role: 'status' }, ui.toast);

  root.replaceChildren(
    el('div', { className: 'shell' }, header, navTabs, el('main', null, ui.tab === 'fridge' ? renderFridgeView(todayStr) : renderMarketView()), footer),
    renderCheckoutModal(),
    toastEl
  );
}

render();
