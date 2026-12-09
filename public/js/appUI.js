(function (global) {
  'use strict';

  var S = global.GharState;
  var store = S.store;

  function openSheet(html) {
    var backdrop = document.getElementById('sheetModalBackdrop');
    var body = document.getElementById('sheetModalBody');
    if (!backdrop || !body) return;
    body.innerHTML = html;
    backdrop.classList.remove('hidden');
  }

  function closeSheet() {
    var backdrop = document.getElementById('sheetModalBackdrop');
    var body = document.getElementById('sheetModalBody');
    if (backdrop) backdrop.classList.add('hidden');
    if (body) body.innerHTML = '';
  }

  var sheetBackdrop = document.getElementById('sheetModalBackdrop');
  if (sheetBackdrop) {
    sheetBackdrop.addEventListener('click', function (e) {
      if (e.target === sheetBackdrop) closeSheet();
    });
  }

  function getActiveProducts() {
    if (!store.state || !store.state.products) return [];
    return store.state.products.filter(function (p) { return p.active; });
  }

  function getArchivedProducts() {
    if (!store.state || !store.state.products) return [];
    return store.state.products.filter(function (p) { return !p.active; });
  }

  function findProduct(productId) {
    var list = (store.state && store.state.products) || [];
    return list.find(function (p) { return p.product_id === productId; }) || null;
  }

  function statusBadgeHtml(prod) {
    if (prod.stock_status === 'KHATAM') return '<span class="pill pill-error">Khatam</span>';
    if (prod.stock_status === 'LOW') return '<span class="pill pill-warn">Low</span>';
    return '<span class="pill pill-ok">In stock</span>';
  }

  function applyStateResponse(res) {
    if (res && res.state) {
      store.state = res.state;
      S.applyThemeFromSettings();
    }
    render();
    if (res && res.message) S.showToast(res.message);
  }

  function handleError(err) {
    if (err && (err.status === 401 || err.code === 'AUTH_REQUIRED')) {
      renderPasscodeScreen();
      return;
    }
    S.showToast((err && err.message) || "Couldn't save. Try again.", true);
  }

  function performStockAdjust(payload) {
    global.GharApi.adjustStock(payload)
      .then(function (res) {
        if (res && res.status === 'CONFIRM_EXCEED') {
          openExceedConfirmSheet(res, payload);
          return;
        }
        applyStateResponse(res);
        if (payload._reopenDetail) openProductDetail(payload.product_id);
      })
      .catch(handleError);
  }

  function openExceedConfirmSheet(info, originalPayload) {
    var esc = S.escapeHtml;
    openSheet(
      '<div class="drag-handle" aria-hidden="true"></div>' +
      '<h2 id="sheetModalTitle" class="t-title-lg">Not enough in stock</h2>' +
      '<p class="t-body">' + esc(info.message) + '</p>' +
      '<div class="card" style="background: var(--warning-container); color: var(--on-warning-container); box-shadow:none;">' +
        '<div class="t-label-lg">Available: ' + esc(S.formatQuantity(info.available_quantity, info.unit)) + '</div>' +
        '<div class="t-label-md">Requested to use: ' + esc(S.formatQuantity(info.requested_quantity, info.unit)) + '</div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<button type="button" class="btn btn-neutral" id="cancelExceedBtn">Cancel</button>' +
        '<button type="button" class="btn btn-primary" id="confirmExceedBtn">Set to 0 ' + esc(info.unit) + '</button>' +
      '</div>'
    );
    document.getElementById('cancelExceedBtn').onclick = closeSheet;
    document.getElementById('confirmExceedBtn').onclick = function () {
      var retry = Object.assign({}, originalPayload, { confirm_exceed: true });
      closeSheet();
      performStockAdjust(retry);
    };
  }

  function renderPasscodeScreen(errorMessage) {
    var main = document.getElementById('appMain');
    var fabBar = document.getElementById('floatingMicBar');
    var navBar = document.getElementById('bottomNavBar');
    if (fabBar) fabBar.classList.add('hidden');
    if (navBar) navBar.classList.add('hidden');
    if (!main) return;

    main.innerHTML =
      '<header class="screen-header">' +
        '<h1 class="t-headline">Ghar Manager</h1>' +
        '<p class="t-body muted">Enter your household passcode to unlock.</p>' +
      '</header>' +
      '<main class="main-content">' +
        '<form id="passcodeForm" class="card" style="display:flex; flex-direction:column; gap:14px;">' +
          '<div class="field-group">' +
            '<label class="field-label" for="passcodeInput">Household Passcode</label>' +
            '<input id="passcodeInput" type="password" class="field-input" placeholder="Enter passcode" required autofocus>' +
          '</div>' +
          (errorMessage ? '<div class="t-label-md text-error">' + S.escapeHtml(errorMessage) + '</div>' : '') +
          '<button type="submit" class="btn btn-primary">Unlock Ghar Manager</button>' +
        '</form>' +
      '</main>';

    document.getElementById('passcodeForm').onsubmit = function (e) {
      e.preventDefault();
      var code = document.getElementById('passcodeInput').value;
      global.GharApi.loginWithPasscode(code)
        .then(function () { bootApp(); })
        .catch(function (err) { renderPasscodeScreen(err.message || 'Incorrect passcode.'); });
    };
  }

  function renderHome() {
    var st = store.state;
    var esc = S.escapeHtml;
    var sum = st.summary;
    var active = getActiveProducts();
    var initials = S.getOwnerInitials(st.settings.owner_name);

    var lowItems = active.filter(function (p) {
      return p.stock_status === 'LOW' || p.stock_status === 'KHATAM';
    }).slice(0, 4);

    var expiringSoon = (st.expiringBatches || []).filter(function (b) {
      return b.is_expiring_soon || b.is_expired;
    }).slice(0, 4);

    var recentTx = (st.recentTransactions || []).slice(0, 5);

    var subtitleText = sum.totalProducts === 0
      ? 'Ready to set up your home stock.'
      : (sum.lowStockCount > 0
          ? (sum.lowStockCount + ' ' + (sum.lowStockCount === 1 ? 'item is' : 'items are') + ' low today.')
          : 'All household items are stocked.');

    var emptyOnboardingHtml = '';
    if (sum.totalProducts === 0) {
      emptyOnboardingHtml =
        '<section class="empty-state" aria-label="New household setup">' +
          '<span class="material-symbols-outlined text-primary" style="font-size:40px;">inventory_2</span>' +
          '<h2 class="t-title-md">Welcome to ' + esc(st.settings.household_name || 'Ghar Manager') + '</h2>' +
          '<p class="t-body muted" style="margin:0;">Start by adding your kitchen, dairy, and household items—or load starter Indian staples in one tap.</p>' +
          '<div class="grid-2" style="width:100%; margin-top:6px;">' +
            '<button type="button" class="btn btn-neutral" id="seedStarterBtn">Load Starter Items</button>' +
            '<button type="button" class="btn btn-primary" id="emptyAddProductBtn">+ Add Item</button>' +
          '</div>' +
        '</section>';
    }

    var needToBuyHtml = '';
    if (lowItems.length > 0) {
      needToBuyHtml =
        '<section class="section-block" aria-label="Need to buy">' +
          '<div class="section-header-row">' +
            '<h2 class="t-title-lg">Need to buy</h2>' +
            '<button type="button" class="btn btn-text" id="homeSeeLowBtn">See all</button>' +
          '</div>' +
          '<div style="display:flex; flex-direction:column; gap:10px;">' +
            lowItems.map(function (p) {
              var meta = S.getCategoryMeta(p.category);
              return (
                '<div class="item-card" data-open-product="' + esc(p.product_id) + '" style="cursor:pointer;">' +
                  '<div style="display:flex; align-items:center; gap:12px; min-width:0;">' +
                    '<div class="icon-box"><span class="material-symbols-outlined">' + esc(meta.icon) + '</span></div>' +
                    '<div style="min-width:0;">' +
                      '<div class="t-body-semibold">' + esc(p.name) + '</div>' +
                      '<div class="t-label-md muted tabular-nums">' + esc(S.formatQuantity(p.quantity, p.unit)) + '</div>' +
                    '</div>' +
                  '</div>' +
                  statusBadgeHtml(p) +
                '</div>'
              );
            }).join('') +
          '</div>' +
        '</section>';
    }

    var expiringHtml = '';
    if (expiringSoon.length > 0) {
      expiringHtml =
        '<section class="section-block" aria-label="Expiring soon">' +
          '<div class="section-header-row">' +
            '<h2 class="t-title-lg">Expiring soon</h2>' +
            '<button type="button" class="btn btn-text" id="homeSeeExpiryBtn">See all</button>' +
          '</div>' +
          '<div style="display:flex; flex-direction:column; gap:10px;">' +
            expiringSoon.map(function (b) {
              var meta = S.getCategoryMeta(b.category);
              var pillClass = (b.is_expired || b.days_left <= 1) ? 'pill-error' : 'pill-warn';
              return (
                '<div class="item-card" data-open-product="' + esc(b.product_id) + '" style="cursor:pointer;">' +
                  '<div style="display:flex; align-items:center; gap:12px; min-width:0;">' +
                    '<div class="icon-box"><span class="material-symbols-outlined">' + esc(meta.icon) + '</span></div>' +
                    '<div style="min-width:0;">' +
                      '<div class="t-body-semibold">' + esc(b.product_name) + '</div>' +
                      '<div class="t-label-md muted tabular-nums">' + esc(S.formatQuantity(b.quantity, b.unit)) + '</div>' +
                    '</div>' +
                  '</div>' +
                  '<span class="pill ' + pillClass + '">' + esc(S.formatExpiryLabel(b.days_left)) + '</span>' +
                '</div>'
              );
            }).join('') +
          '</div>' +
        '</section>';
    }

    var activityHtml =
      '<section class="section-block" aria-label="Recent stock activity">' +
        '<div class="section-header-row">' +
          '<h2 class="t-title-lg">Recent activity</h2>' +
          (recentTx.length ? '<button type="button" class="btn btn-text" id="homeSeeHistoryBtn">History</button>' : '') +
        '</div>' +
        (recentTx.length
          ? '<div class="list-card">' +
              recentTx.map(function (tx) {
                var verb = tx.action === 'ADD' ? 'Added ' : (tx.action === 'CONSUME' ? 'Used ' : 'Set ');
                return (
                  '<div class="list-row">' +
                    '<span class="t-body" style="min-width:0;">' + esc(verb + S.formatQuantity(tx.quantity, tx.unit) + ' ' + tx.product_name) + '</span>' +
                    '<span class="t-label-md muted tabular-nums" style="flex-shrink:0;">' + esc(S.formatShortTime(tx.created_at)) + '</span>' +
                  '</div>'
                );
              }).join('') +
            '</div>'
          : '<div class="card"><p class="t-body muted" style="margin:0;">No stock movements yet. Use + Add, Consume, or Voice to update stock.</p></div>') +
      '</section>';

    return (
      '<header class="screen-header">' +
        '<div class="header-row">' +
          '<div>' +
            '<h1 class="t-headline">' + esc(S.getGreeting()) + '</h1>' +
            '<p class="t-label-md muted" style="margin:2px 0 4px;">' + esc(S.formatTodayDate()) + ' &middot; ' + esc(st.settings.household_name || 'My Home') + '</p>' +
            '<p class="t-body muted" style="margin:0;">' + esc(subtitleText) + '</p>' +
          '</div>' +
          '<button type="button" id="homeProfileBtn" class="avatar-badge" aria-label="Open settings">' + esc(initials) + '</button>' +
        '</div>' +
      '</header>' +
      '<main class="main-content">' +
        '<section class="grid-2" aria-label="Household summary">' +
          '<button type="button" class="card-interactive" id="sumProductsBtn">' +
            '<span class="t-headline tabular-nums">' + sum.totalProducts + '</span>' +
            '<span class="t-label-lg muted">Total products</span>' +
          '</button>' +
          '<button type="button" class="card-interactive" id="sumLowBtn">' +
            '<span class="t-headline tabular-nums text-warn">' + sum.lowStockCount + '</span>' +
            '<span class="t-label-lg muted">Low stock</span>' +
          '</button>' +
          '<button type="button" class="card-interactive" id="sumExpiryBtn">' +
            '<span class="t-headline tabular-nums text-error">' + sum.expiringSoonCount + '</span>' +
            '<span class="t-label-lg muted">Expiring soon</span>' +
          '</button>' +
          '<button type="button" class="card-interactive" id="sumShoppingBtn">' +
            '<span class="t-headline tabular-nums text-info">' + sum.shoppingPendingCount + '</span>' +
            '<span class="t-label-lg muted">Shopping list</span>' +
          '</button>' +
        '</section>' +
        '<section class="grid-2" aria-label="Quick stock actions">' +
          '<button type="button" class="btn btn-primary" id="quickAddStockBtn">' +
            '<span class="material-symbols-outlined" style="font-size:20px;">add</span>Quick Add Stock' +
          '</button>' +
          '<button type="button" class="btn btn-secondary" id="quickConsumeStockBtn">' +
            '<span class="material-symbols-outlined" style="font-size:20px;">remove</span>Consume Stock' +
          '</button>' +
        '</section>' +
        emptyOnboardingHtml +
        needToBuyHtml +
        expiringHtml +
        activityHtml +
      '</main>'
    );
  }

  function getFilteredSortedProducts() {
    var active = getActiveProducts();
    var q = store.inventorySearch.trim().toLowerCase();

    var filtered = active.filter(function (p) {
      if (store.selectedCategory !== 'ALL' && p.category !== store.selectedCategory) return false;
      if (store.inventoryFilter === 'low' && p.stock_status !== 'LOW' && p.stock_status !== 'KHATAM') return false;
      if (store.inventoryFilter === 'khatam' && p.stock_status !== 'KHATAM') return false;
      if (store.inventoryFilter === 'expiring' && !p.is_expiring_soon) return false;
      if (q) {
        var hay = (p.name + ' ' + p.aliases + ' ' + p.category).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    filtered.sort(function (a, b) {
      if (store.inventorySort === 'qty_asc') return a.quantity - b.quantity || a.name.localeCompare(b.name);
      if (store.inventorySort === 'qty_desc') return b.quantity - a.quantity || a.name.localeCompare(b.name);
      if (store.inventorySort === 'low_first') {
        var rank = { KHATAM: 0, LOW: 1, IN_STOCK: 2 };
        return (rank[a.stock_status] - rank[b.stock_status]) || a.name.localeCompare(b.name);
      }
      if (store.inventorySort === 'expiry') {
        return (a.nearest_expiry_date || '9999-12-31').localeCompare(b.nearest_expiry_date || '9999-12-31') || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    });

    return filtered;
  }

  function renderInventory() {
    var esc = S.escapeHtml;
    var active = getActiveProducts();
    var showList =
      store.inventoryMode === 'list' ||
      store.selectedCategory !== 'ALL' ||
      store.inventoryFilter !== 'all' ||
      store.inventorySearch.trim() !== '';

    var headerTitle = store.selectedCategory !== 'ALL'
      ? S.getCategoryMeta(store.selectedCategory).shortLabel
      : 'Inventory';

    var topBar = showList && store.selectedCategory !== 'ALL'
      ? '<header class="sticky-subnav">' +
          '<button type="button" class="btn-icon btn-icon-ghost" id="invBackToCatsBtn" aria-label="Back to categories"><span class="material-symbols-outlined">chevron_left</span></button>' +
          '<h1 class="t-title-lg" style="margin:0; flex:1; text-align:center;">' + esc(headerTitle) + '</h1>' +
          '<button type="button" class="btn-icon btn-icon-primary" id="invAddProductBtn" aria-label="Add new product"><span class="material-symbols-outlined">add</span></button>' +
        '</header>'
      : '<header class="screen-header">' +
          '<div class="header-row" style="align-items:center;">' +
            '<div><h1 class="t-headline">Inventory</h1><span class="t-label-md muted tabular-nums">' + active.length + ' active products</span></div>' +
            '<button type="button" class="btn btn-secondary" id="invAddProductBtn" style="padding:0 16px;"><span class="material-symbols-outlined" style="font-size:20px;">add</span>New Item</button>' +
          '</div>' +
        '</header>';

    var searchAndFilters =
      '<div style="padding: 0 16px 12px; display:flex; flex-direction:column; gap:10px;">' +
        '<div class="search-wrap">' +
          '<span class="material-symbols-outlined search-icon" aria-hidden="true">search</span>' +
          '<input id="invSearchInput" type="search" class="search-input" placeholder="Search product or alias (e.g. atta, doodh)" value="' + esc(store.inventorySearch) + '">' +
        '</div>' +
        '<div role="tablist" aria-label="Filter inventory" class="segmented segmented-4">' +
          ['all', 'low', 'expiring', 'khatam'].map(function (f) {
            var label = f === 'all' ? 'All' : (f === 'low' ? 'Low' : (f === 'expiring' ? 'Expiring' : 'Khatam'));
            return '<button type="button" role="tab" class="seg-btn inv-filter-btn" data-filter="' + f + '" aria-selected="' + (store.inventoryFilter === f ? 'true' : 'false') + '">' + label + '</button>';
          }).join('') +
        '</div>' +
      '</div>';

    if (!showList) {
      var counts = {};
      active.forEach(function (p) { counts[p.category] = (counts[p.category] || 0) + 1; });
      var catCards = (store.state.categories || []).map(function (cat) {
        var meta = S.getCategoryMeta(cat);
        var count = counts[cat] || 0;
        return (
          '<button type="button" class="card-interactive category-card inv-cat-card" data-category="' + esc(cat) + '">' +
            '<div class="icon-box' + (meta.highlight ? ' icon-box-primary' : '') + '"><span class="material-symbols-outlined">' + esc(meta.icon) + '</span></div>' +
            '<div>' +
              '<div class="t-body-semibold">' + esc(cat) + '</div>' +
              '<div class="t-label-md muted tabular-nums">' + count + ' ' + (count === 1 ? 'item' : 'items') + '</div>' +
              (meta.note ? '<div class="t-label-sm muted" style="margin-top:2px;">' + esc(meta.note) + '</div>' : '') +
            '</div>' +
          '</button>'
        );
      }).join('');

      return topBar + searchAndFilters +
        '<main class="main-content">' +
          '<div class="section-header-row"><h2 class="t-title-md">Categories</h2><div style="display:flex; gap:6px;"><button type="button" class="btn btn-text" id="invQuickPresetsBtn">Common Items</button><button type="button" class="btn btn-text" id="invViewAllListBtn">Show all</button></div></div>' +
          '<section class="grid-2" aria-label="Product categories">' + catCards + '</section>' +
        '</main>';
    }

    var products = getFilteredSortedProducts();
    var sortChips =
      '<div class="chip-row">' +
        '<button type="button" class="chip" id="invQuickPresetsBtn2"><span class="material-symbols-outlined" style="font-size:18px;">playlist_add</span>Common Items</button>' +
        (store.selectedCategory === 'ALL'
          ? '<button type="button" class="chip" id="invBackToCatsBtn2"><span class="material-symbols-outlined" style="font-size:18px;">grid_view</span>Categories</button>'
          : '') +
        [
          { id: 'az', label: 'A–Z' },
          { id: 'low_first', label: 'Low first' },
          { id: 'qty_asc', label: 'Qty ↑' },
          { id: 'qty_desc', label: 'Qty ↓' },
          { id: 'expiry', label: 'Expiry' }
        ].map(function (s) {
          return '<button type="button" class="chip inv-sort-chip' + (store.inventorySort === s.id ? ' active' : '') + '" data-sort="' + s.id + '">' + s.label + '</button>';
        }).join('') +
      '</div>';

    var rowsHtml = products.length
      ? products.map(function (p) {
          var expPill = p.is_expiring_soon && p.nearest_expiry_days !== null
            ? '<span class="pill pill-error">' + esc(S.formatExpiryLabel(p.nearest_expiry_days)) + '</span>'
            : '';
          return (
            '<div class="item-card">' +
              '<div data-open-product="' + esc(p.product_id) + '" style="flex:1; min-width:0; cursor:pointer;">' +
                '<div class="t-body-semibold">' + esc(p.name) + '</div>' +
                '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:4px;">' +
                  '<span class="t-label-md muted tabular-nums">' + esc(S.formatQuantity(p.quantity, p.unit)) + '</span>' +
                  '<span class="t-label-sm muted">&middot; min ' + esc(p.minimum_stock) + '</span>' +
                  statusBadgeHtml(p) + expPill +
                '</div>' +
              '</div>' +
              '<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">' +
                '<button type="button" class="btn-icon inv-dec-btn" data-id="' + esc(p.product_id) + '" aria-label="Decrease ' + esc(p.name) + '"><span class="material-symbols-outlined" style="font-size:20px;">remove</span></button>' +
                '<button type="button" class="btn-icon btn-icon-primary inv-inc-btn" data-id="' + esc(p.product_id) + '" aria-label="Increase ' + esc(p.name) + '"><span class="material-symbols-outlined" style="font-size:20px;">add</span></button>' +
              '</div>' +
            '</div>'
          );
        }).join('')
      : '<div class="empty-state">' +
          '<span class="material-symbols-outlined muted" style="font-size:36px;">search_off</span>' +
          '<div class="t-title-md">No matching products</div>' +
          '<p class="t-label-md muted" style="margin:0;">Try clearing your search or add a new household item.</p>' +
          '<button type="button" class="btn btn-primary" id="invEmptyAddBtn">+ Add Product</button>' +
        '</div>';

    return topBar + searchAndFilters +
      '<main class="main-content" style="gap:12px;">' +
        sortChips +
        '<div class="t-label-md muted tabular-nums">' + products.length + ' ' + (products.length === 1 ? 'product' : 'products') + '</div>' +
        '<div style="display:flex; flex-direction:column; gap:10px;">' + rowsHtml + '</div>' +
      '</main>';
  }

  function renderShopping() {
    var esc = S.escapeHtml;
    var all = store.state.shoppingList || [];
    var pendingCount = all.filter(function (x) { return x.status === 'pending'; }).length;
    var boughtCount = all.filter(function (x) { return x.status === 'bought'; }).length;

    var filtered = all.filter(function (item) {
      if (store.shoppingFilter === 'pending') return item.status === 'pending';
      if (store.shoppingFilter === 'bought') return item.status === 'bought';
      return true;
    });

    var groups = {};
    filtered.forEach(function (item) {
      var cat = item.category || 'General';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(item);
    });
    var groupKeys = Object.keys(groups).sort();

    var listHtml = filtered.length === 0
      ? '<div class="empty-state">' +
          '<span class="material-symbols-outlined text-primary" style="font-size:38px;">shopping_cart</span>' +
          '<div class="t-title-md">' + (store.shoppingFilter === 'bought' ? 'No bought items' : 'Shopping list is clear') + '</div>' +
          '<p class="t-label-md muted" style="margin:0;">Add items manually, pull in low-stock staples, or speak via Voice.</p>' +
          '<div class="grid-2" style="width:100%; margin-top:6px;">' +
            '<button type="button" class="btn btn-neutral" id="shopPullLowBtn2">Add Low Stock</button>' +
            '<button type="button" class="btn btn-primary" id="shopEmptyAddBtn">+ Add Item</button>' +
          '</div>' +
        '</div>'
      : groupKeys.map(function (cat) {
          var rows = groups[cat].map(function (item) {
            var isBought = item.status === 'bought';
            var badge = '';
            if (item.possible_duplicate) badge += '<span class="pill pill-info">Possible duplicate</span>';
            else if (item.stock_status === 'LOW' || item.stock_status === 'KHATAM') {
              badge += '<span class="pill pill-warn">' + (item.stock_status === 'KHATAM' ? 'Khatam' : 'Low') + '</span>';
            }

            return (
              '<div class="list-row">' +
                '<div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">' +
                  '<button type="button" class="btn-icon btn-icon-ghost shop-toggle-btn" data-id="' + esc(item.item_id) + '" data-bought="' + (isBought ? '1' : '0') + '" data-matched="' + (item.matched_product_id ? '1' : '0') + '" aria-label="Toggle ' + esc(item.product_name) + '">' +
                    '<span class="checkbox-circle' + (isBought ? ' checked' : '') + '">' +
                      (isBought ? '<span class="material-symbols-outlined" style="font-size:16px;">check</span>' : '') +
                    '</span>' +
                  '</button>' +
                  '<div class="shop-edit-btn" data-id="' + esc(item.item_id) + '" style="min-width:0; flex:1; cursor:pointer;">' +
                    '<div class="t-body-semibold" style="' + (isBought ? 'text-decoration:line-through; opacity:0.6;' : '') + '">' + esc(item.product_name) + '</div>' +
                    '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:2px;">' +
                      '<span class="t-label-md muted tabular-nums">' + esc(S.formatQuantity(item.quantity, item.unit)) + '</span>' + badge +
                    '</div>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">' +
                  (item.possible_duplicate ? '<button type="button" class="btn btn-text shop-merge-btn" data-id="' + esc(item.item_id) + '" style="color:var(--info);">Merge</button>' : '') +
                  '<button type="button" class="btn-icon btn-icon-ghost shop-edit-btn" data-id="' + esc(item.item_id) + '" aria-label="Edit ' + esc(item.product_name) + '"><span class="material-symbols-outlined muted" style="font-size:20px;">edit</span></button>' +
                  '<button type="button" class="btn-icon btn-icon-ghost shop-del-btn" data-id="' + esc(item.item_id) + '" aria-label="Delete ' + esc(item.product_name) + '"><span class="material-symbols-outlined muted" style="font-size:20px;">delete</span></button>' +
                '</div>' +
              '</div>'
            );
          }).join('');
          return '<section class="section-block" style="gap:8px;"><h2 class="t-label-lg muted" style="margin:0; padding:0 4px;">' + esc(cat) + '</h2><div class="list-card">' + rows + '</div></section>';
        }).join('');

    return (
      '<header class="screen-header">' +
        '<div class="header-row" style="align-items:center;">' +
          '<div style="display:flex; align-items:center; gap:10px;"><h1 class="t-headline">Shopping</h1><span class="pill pill-info tabular-nums">' + pendingCount + ' pending</span></div>' +
          '<button type="button" class="btn btn-secondary" id="shopAddBtn" style="padding:0 16px;"><span class="material-symbols-outlined" style="font-size:20px;">add</span>Add</button>' +
        '</div>' +
        '<div role="tablist" aria-label="Shopping list view" class="segmented segmented-3">' +
          ['pending', 'all', 'bought'].map(function (f) {
            var label = f === 'pending' ? 'Pending' : (f === 'all' ? 'All' : 'Bought');
            return '<button type="button" role="tab" class="seg-btn shop-filter-btn" data-filter="' + f + '" aria-selected="' + (store.shoppingFilter === f ? 'true' : 'false') + '">' + label + '</button>';
          }).join('') +
        '</div>' +
        '<div class="chip-row">' +
          '<button type="button" class="chip" id="shopPullLowBtn"><span class="material-symbols-outlined" style="font-size:18px;">playlist_add</span>Add low stock</button>' +
          (boughtCount > 0 ? '<button type="button" class="chip" id="shopClearBoughtBtn"><span class="material-symbols-outlined" style="font-size:18px;">delete_sweep</span>Clear bought (' + boughtCount + ')</button>' : '') +
        '</div>' +
      '</header>' +
      '<main class="main-content">' + listHtml + '</main>'
    );
  }

  function renderMore() {
    var esc = S.escapeHtml;
    var st = store.state;
    var sub = store.moreSubView;

    if (sub === 'menu') {
      var expSoonCount = st.summary.expiringSoonCount;
      var archivedCount = getArchivedProducts().length;
      return (
        '<header class="screen-header"><h1 class="t-headline">More</h1></header>' +
        '<main class="main-content">' +
          '<div class="list-card">' +
            '<button type="button" class="list-row list-row-btn more-nav-btn" data-sub="expiry">' +
              '<div style="display:flex; align-items:center; gap:12px;"><span class="material-symbols-outlined text-primary">event_busy</span><span class="t-body">Expiry tracker</span></div>' +
              '<div style="display:flex; align-items:center; gap:8px;">' + (expSoonCount > 0 ? '<span class="pill pill-error tabular-nums">' + expSoonCount + ' soon</span>' : '') + '<span class="material-symbols-outlined muted">chevron_right</span></div>' +
            '</button>' +
            '<button type="button" class="list-row list-row-btn more-nav-btn" data-sub="history" data-hfilter="ADD">' +
              '<div style="display:flex; align-items:center; gap:12px;"><span class="material-symbols-outlined text-primary">receipt_long</span><span class="t-body">Purchase history</span></div>' +
              '<span class="material-symbols-outlined muted">chevron_right</span>' +
            '</button>' +
            '<button type="button" class="list-row list-row-btn more-nav-btn" data-sub="history" data-hfilter="CONSUME">' +
              '<div style="display:flex; align-items:center; gap:12px;"><span class="material-symbols-outlined text-primary">history</span><span class="t-body">Usage history</span></div>' +
              '<span class="material-symbols-outlined muted">chevron_right</span>' +
            '</button>' +
            '<button type="button" class="list-row list-row-btn more-nav-btn" data-sub="archived">' +
              '<div style="display:flex; align-items:center; gap:12px;"><span class="material-symbols-outlined text-primary">archive</span><span class="t-body">Archived products</span></div>' +
              '<div style="display:flex; align-items:center; gap:8px;"><span class="t-label-md muted tabular-nums">' + archivedCount + '</span><span class="material-symbols-outlined muted">chevron_right</span></div>' +
            '</button>' +
            '<button type="button" class="list-row list-row-btn more-nav-btn" data-sub="settings">' +
              '<div style="display:flex; align-items:center; gap:12px;"><span class="material-symbols-outlined text-primary">settings</span><span class="t-body">Settings &amp; Setup</span></div>' +
              '<span class="material-symbols-outlined muted">chevron_right</span>' +
            '</button>' +
          '</div>' +
        '</main>'
      );
    }

    var subTitles = { expiry: 'Expiry Tracker', history: 'Stock Activity', archived: 'Archived Products', settings: 'Settings' };
    var subHeader =
      '<header class="sticky-subnav">' +
        '<button type="button" class="btn-icon btn-icon-ghost" id="moreBackBtn" aria-label="Back to More"><span class="material-symbols-outlined">chevron_left</span></button>' +
        '<h1 class="t-title-lg" style="margin:0; flex:1; text-align:center;">' + esc(subTitles[sub] || 'More') + '</h1>' +
        (sub === 'expiry'
          ? '<button type="button" class="btn-icon btn-icon-primary" id="moreAddExpiryBtn" aria-label="Add expiry batch"><span class="material-symbols-outlined">add</span></button>'
          : '<span style="width:48px;"></span>') +
      '</header>';

    if (sub === 'expiry') {
      var batches = st.expiringBatches || [];
      var body = batches.length === 0
        ? '<div class="empty-state"><span class="material-symbols-outlined text-primary" style="font-size:36px;">event_available</span><div class="t-title-md">No active expiry batches</div><p class="t-label-md muted" style="margin:0;">Track expiry dates for milk, medicines, snacks, and dairy products.</p><button type="button" class="btn btn-primary" id="moreAddExpiryBtn2">+ Add Expiry Batch</button></div>'
        : batches.map(function (b) {
            var pillCls = (b.is_expired || b.days_left <= 1) ? 'pill-error' : (b.is_expiring_soon ? 'pill-warn' : 'pill-ok');
            return (
              '<div class="card" style="display:flex; flex-direction:column; gap:10px;">' +
                '<div class="section-header-row">' +
                  '<div><div class="t-body-semibold">' + esc(b.product_name) + '</div><div class="t-label-md muted tabular-nums">' + esc(S.formatQuantity(b.quantity, b.unit)) + ' &middot; Exp: ' + esc(b.expiry_date) + '</div></div>' +
                  '<span class="pill ' + pillCls + '">' + esc(S.formatExpiryLabel(b.days_left)) + '</span>' +
                '</div>' +
                '<div class="grid-2">' +
                  '<button type="button" class="btn btn-neutral exp-resolve-btn" data-id="' + esc(b.batch_id) + '" data-status="consumed">Mark Used</button>' +
                  '<button type="button" class="btn btn-danger exp-resolve-btn" data-id="' + esc(b.batch_id) + '" data-status="discarded">Discard</button>' +
                '</div>' +
              '</div>'
            );
          }).join('');
      return subHeader + '<main class="main-content">' + body + '</main>';
    }

    if (sub === 'history') {
      var txs = (st.recentTransactions || []).filter(function (tx) {
        return store.historyFilter === 'all' || tx.action === store.historyFilter;
      });
      var filterTabs =
        '<div role="tablist" class="segmented segmented-3">' +
          [{ id: 'all', label: 'All' }, { id: 'ADD', label: 'Added' }, { id: 'CONSUME', label: 'Used' }].map(function (f) {
            return '<button type="button" role="tab" class="seg-btn hist-filter-btn" data-hfilter="' + f.id + '" aria-selected="' + (store.historyFilter === f.id ? 'true' : 'false') + '">' + f.label + '</button>';
          }).join('') +
        '</div>';
      var txList = txs.length === 0
        ? '<div class="empty-state"><div class="t-title-md">No transactions yet</div></div>'
        : '<div class="list-card">' +
            txs.map(function (tx) {
              var badgeCls = tx.action === 'ADD' ? 'pill-ok' : (tx.action === 'CONSUME' ? 'pill-warn' : 'pill-info');
              return (
                '<div class="list-row">' +
                  '<div style="min-width:0;"><div class="t-body-semibold">' + esc(tx.product_name) + '</div><div class="t-label-md muted tabular-nums">' + esc(tx.before_quantity + ' → ' + tx.after_quantity + ' ' + tx.unit) + (tx.note ? (' &middot; ' + esc(tx.note)) : '') + '</div><div class="t-label-sm muted">' + esc(S.formatShortTime(tx.created_at)) + '</div></div>' +
                  '<span class="pill ' + badgeCls + '">' + esc(tx.action) + '</span>' +
                '</div>'
              );
            }).join('') +
          '</div>';
      return subHeader + '<main class="main-content">' + filterTabs + txList + '</main>';
    }

    if (sub === 'archived') {
      var archived = getArchivedProducts();
      var archBody = archived.length === 0
        ? '<div class="empty-state"><div class="t-title-md">No archived products</div><p class="t-label-md muted" style="margin:0;">Deactivated products appear here so you can restore them anytime.</p></div>'
        : '<div style="display:flex; flex-direction:column; gap:10px;">' +
            archived.map(function (p) {
              return '<div class="item-card"><div><div class="t-body-semibold">' + esc(p.name) + '</div><div class="t-label-md muted">' + esc(p.category) + '</div></div><button type="button" class="btn btn-secondary restore-prod-btn" data-id="' + esc(p.product_id) + '">Restore</button></div>';
            }).join('') +
          '</div>';
      return subHeader + '<main class="main-content">' + archBody + '</main>';
    }

    var cfg = st.settings;
    return subHeader +
      '<main class="main-content">' +
        '<form id="settingsForm" class="card" style="display:flex; flex-direction:column; gap:14px;">' +
          '<div class="field-group"><label class="field-label" for="setHousehold">Household Name</label><input id="setHousehold" class="field-input" value="' + esc(cfg.household_name || '') + '" required></div>' +
          '<div class="field-group"><label class="field-label" for="setOwner">Owner Name</label><input id="setOwner" class="field-input" value="' + esc(cfg.owner_name || '') + '" required></div>' +
          '<div class="field-group"><label class="field-label" for="setLang">Default Voice Language</label><select id="setLang" class="field-select">' +
            '<option value="hinglish"' + (cfg.default_language === 'hinglish' ? ' selected' : '') + '>Hinglish</option>' +
            '<option value="hindi"' + (cfg.default_language === 'hindi' ? ' selected' : '') + '>Hindi</option>' +
            '<option value="english"' + (cfg.default_language === 'english' ? ' selected' : '') + '>English</option>' +
          '</select></div>' +
          '<div class="field-group"><label class="field-label" for="setExpDays">Expiring Soon Warning (days)</label><input id="setExpDays" type="number" min="1" max="90" class="field-input tabular-nums" value="' + esc(cfg.expiring_soon_days || '7') + '"></div>' +
          '<div class="field-group"><label class="field-label" for="setTheme">Appearance</label><select id="setTheme" class="field-select">' +
            '<option value="light"' + (cfg.theme_mode !== 'dark' ? ' selected' : '') + '>Light</option>' +
            '<option value="dark"' + (cfg.theme_mode === 'dark' ? ' selected' : '') + '>Dark</option>' +
          '</select></div>' +
          '<button type="submit" class="btn btn-primary">Save Settings</button>' +
        '</form>' +
        '<div class="card" style="display:flex; flex-direction:column; gap:10px;">' +
          '<div class="t-title-md">Database Maintenance</div>' +
          '<p class="t-label-md muted" style="margin:0;">Ensure all 6 Google Sheets tabs exist without erasing existing data.</p>' +
          '<button type="button" class="btn btn-neutral" id="runSetupSheetsBtn">Verify / Setup Sheets</button>' +
          (st.summary.totalProducts === 0 ? '<button type="button" class="btn btn-secondary" id="settingsSeedBtn">Load Starter Indian Household Items</button>' : '') +
          (store.passcodeRequired ? '<button type="button" class="btn btn-danger" id="lockAppBtn">Lock App</button>' : '') +
        '</div>' +
      '</main>';
  }

  function openProductDetail(productId) {
    var prod = findProduct(productId);
    if (!prod) return;
    var esc = S.escapeHtml;
    var txs = (store.state.recentTransactions || []).filter(function (t) { return t.product_id === productId; }).slice(0, 5);

    var batchesHtml = prod.batches && prod.batches.length
      ? prod.batches.map(function (b) {
          return '<div class="list-row"><div><div class="t-body-semibold tabular-nums">' + esc(S.formatQuantity(b.quantity, b.unit)) + '</div><div class="t-label-md muted">Expires ' + esc(b.expiry_date) + ' (' + esc(S.formatExpiryLabel(b.days_left)) + ')</div></div><button type="button" class="btn btn-text detail-discard-batch-btn" data-bid="' + esc(b.batch_id) + '">Used</button></div>';
        }).join('')
      : '<div class="list-row"><span class="t-label-md muted">No expiry batches recorded.</span></div>';

    var txHtml = txs.length
      ? txs.map(function (tx) {
          return '<div class="list-row"><span class="t-label-md">' + esc(tx.action + ' ' + S.formatQuantity(tx.quantity, tx.unit)) + '</span><span class="t-label-md muted">' + esc(S.formatShortTime(tx.created_at)) + '</span></div>';
        }).join('')
      : '<div class="list-row"><span class="t-label-md muted">No recent transactions.</span></div>';

    openSheet(
      '<div class="drag-handle" aria-hidden="true"></div>' +
      '<div class="section-header-row">' +
        '<div><h2 id="sheetModalTitle" class="t-title-lg">' + esc(prod.name) + '</h2><div class="t-label-md muted">' + esc(prod.category) + ' &middot; Min stock: ' + esc(S.formatQuantity(prod.minimum_stock, prod.unit)) + '</div></div>' +
        '<button type="button" class="btn-icon" id="detailCloseBtn" aria-label="Close"><span class="material-symbols-outlined">close</span></button>' +
      '</div>' +
      (prod.aliases ? '<div class="t-label-md muted devanagari">Aliases: ' + esc(prod.aliases) + '</div>' : '') +
      '<div class="card" style="background: var(--background); box-shadow:none; display:flex; align-items:center; justify-content:space-between;">' +
        '<div><div class="t-headline tabular-nums">' + esc(S.formatQuantity(prod.quantity, prod.unit)) + '</div><div style="margin-top:4px;">' + statusBadgeHtml(prod) + '</div></div>' +
        '<div style="display:flex; align-items:center; gap:10px;">' +
          '<button type="button" class="btn-icon" id="detailDecBtn" style="width:56px; height:56px;" aria-label="Decrease"><span class="material-symbols-outlined">remove</span></button>' +
          '<button type="button" class="btn-icon btn-icon-primary" id="detailIncBtn" style="width:56px; height:56px;" aria-label="Increase"><span class="material-symbols-outlined">add</span></button>' +
        '</div>' +
      '</div>' +
      '<form id="detailSetExactForm" style="display:flex; gap:8px; align-items:flex-end;">' +
        '<div class="field-group" style="flex:1;"><label class="field-label" for="detailExactInput">Set exact quantity (' + esc(prod.unit) + ')</label><input id="detailExactInput" type="number" step="0.01" min="0" class="field-input tabular-nums" value="' + esc(prod.quantity) + '" required></div>' +
        '<button type="submit" class="btn btn-secondary">Set</button>' +
      '</form>' +
      '<div class="section-block" style="gap:6px;"><div class="section-header-row"><span class="t-label-lg muted">Expiry Batches</span><button type="button" class="btn btn-text" id="detailAddBatchBtn">+ Add Batch</button></div><div class="list-card" style="box-shadow:none; border:1px solid var(--outline-variant);">' + batchesHtml + '</div></div>' +
      '<div class="section-block" style="gap:6px;"><span class="t-label-lg muted">Recent Activity</span><div class="list-card" style="box-shadow:none; border:1px solid var(--outline-variant);">' + txHtml + '</div></div>' +
      '<div class="grid-2"><button type="button" class="btn btn-neutral" id="detailEditBtn">Edit Details</button><button type="button" class="btn btn-danger" id="detailArchiveBtn">Deactivate</button></div>'
    );

    document.getElementById('detailCloseBtn').onclick = closeSheet;
    document.getElementById('detailDecBtn').onclick = function () { performStockAdjust({ product_id: productId, action: 'CONSUME', quantity: 1, source: 'detail', _reopenDetail: true }); };
    document.getElementById('detailIncBtn').onclick = function () { performStockAdjust({ product_id: productId, action: 'ADD', quantity: 1, source: 'detail', _reopenDetail: true }); };
    document.getElementById('detailSetExactForm').onsubmit = function (e) {
      e.preventDefault();
      performStockAdjust({ product_id: productId, action: 'SET', quantity: Number(document.getElementById('detailExactInput').value), note: 'Exact stock count', source: 'detail', _reopenDetail: true });
    };
    document.getElementById('detailEditBtn').onclick = function () { openProductForm(productId); };
    document.getElementById('detailAddBatchBtn').onclick = function () { openExpiryBatchModal(productId); };
    document.getElementById('detailArchiveBtn').onclick = function () {
      global.GharApi.setProductActive(productId, false).then(function (res) { closeSheet(); applyStateResponse(res); }).catch(handleError);
    };
    var batchBtns = document.querySelectorAll('.detail-discard-batch-btn');
    for (var i = 0; i < batchBtns.length; i++) {
      batchBtns[i].onclick = function () {
        var bid = this.getAttribute('data-bid');
        global.GharApi.resolveExpiryBatch(bid, 'consumed', true).then(function (res) { applyStateResponse(res); openProductDetail(productId); }).catch(handleError);
      };
    }
  }

  function renderPresetChipsHtml(category) {
    var esc = S.escapeHtml;
    var presets = (store.state && store.state.presets) || [];
    var existingNames = {};
    getActiveProducts().forEach(function (p) { existingNames[p.name.toLowerCase()] = true; });

    var list = presets.filter(function (pr) {
      return (!category || category === 'ALL' || pr.category === category) && !existingNames[pr.name.toLowerCase()];
    });
    if (!list.length) return '';

    return (
      '<div class="field-group">' +
        '<span class="field-label">Quick pick common item (English / Hinglish / हिंदी)</span>' +
        '<div class="chip-row">' +
          list.map(function (pr, idx) {
            return '<button type="button" class="chip pf-preset-chip" data-name="' + esc(pr.name) + '" data-hi="' + esc(pr.hi) + '" data-cat="' + esc(pr.category) + '" data-unit="' + esc(pr.unit) + '" data-min="' + esc(pr.minimum_stock) + '" data-aliases="' + esc(pr.aliases) + '">' +
              esc(pr.name) + ' · <span class="devanagari">' + esc(pr.hi) + '</span>' +
            '</button>';
          }).join('') +
        '</div>' +
      '</div>'
    );
  }

  function openQuickPresetsModal(preselectCategory) {
    var esc = S.escapeHtml;
    var presets = (store.state && store.state.presets) || [];
    var categories = ['ALL'].concat((store.state && store.state.categories) || []);
    var activeCat = preselectCategory || 'ALL';
    var searchVal = '';
    var selectedMap = {};

    var existingSet = {};
    getActiveProducts().forEach(function (p) { existingSet[p.name.toLowerCase()] = true; });

    function draw() {
      var q = searchVal.trim().toLowerCase();
      var filtered = presets.filter(function (pr) {
        if (activeCat !== 'ALL' && pr.category !== activeCat) return false;
        if (q) {
          var hay = (pr.name + ' ' + pr.hi + ' ' + pr.aliases + ' ' + pr.category).toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });

      var selectedCount = Object.keys(selectedMap).filter(function (k) { return selectedMap[k]; }).length;

      openSheet(
        '<div class="drag-handle" aria-hidden="true"></div>' +
        '<div class="section-header-row">' +
          '<h2 id="sheetModalTitle" class="t-title-lg">Common Household Items</h2>' +
          '<button type="button" class="btn-icon" id="qpCloseBtn" aria-label="Close"><span class="material-symbols-outlined">close</span></button>' +
        '</div>' +
        '<p class="t-label-md muted" style="margin:0;">Tap items in English, Hinglish, or हिंदी to add them to your home stock with smart voice aliases.</p>' +
        '<div class="search-wrap">' +
          '<span class="material-symbols-outlined search-icon" aria-hidden="true">search</span>' +
          '<input id="qpSearchInput" type="search" class="search-input" placeholder="Search atta, doodh, आलू, surf..." value="' + esc(searchVal) + '">' +
        '</div>' +
        '<div class="chip-row">' +
          categories.map(function (c) {
            var label = c === 'ALL' ? 'All' : S.getCategoryMeta(c).shortLabel;
            return '<button type="button" class="chip qp-cat-chip' + (activeCat === c ? ' active' : '') + '" data-cat="' + esc(c) + '">' + esc(label) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="list-card" style="max-height:42vh; overflow-y:auto; box-shadow:none; border:1px solid var(--outline-variant);">' +
          (filtered.length
            ? filtered.map(function (pr) {
                var already = !!existingSet[pr.name.toLowerCase()];
                var checked = !!selectedMap[pr.name];
                return (
                  '<button type="button" class="list-row list-row-btn qp-item-row" data-name="' + esc(pr.name) + '"' + (already ? ' disabled style="opacity:0.55;"' : '') + '>' +
                    '<div style="display:flex; align-items:center; gap:10px; min-width:0;">' +
                      '<span class="checkbox-circle' + (checked || already ? ' checked' : '') + '">' +
                        (checked || already ? '<span class="material-symbols-outlined" style="font-size:16px;">check</span>' : '') +
                      '</span>' +
                      '<div style="min-width:0;">' +
                        '<div class="t-body-semibold">' + esc(pr.name) + ' · <span class="devanagari">' + esc(pr.hi) + '</span></div>' +
                        '<div class="t-label-md muted">' + esc(pr.category) + ' · ' + esc(pr.unit) + '</div>' +
                      '</div>' +
                    '</div>' +
                    (already ? '<span class="pill pill-neutral">Added</span>' : '<span class="pill pill-ok">' + esc(pr.unit) + '</span>') +
                  '</button>'
                );
              }).join('')
            : '<div class="list-row"><span class="t-label-md muted">No matching items.</span></div>') +
        '</div>' +
        '<div class="grid-2">' +
          '<button type="button" class="btn btn-neutral" id="qpCancelBtn">Cancel</button>' +
          '<button type="button" class="btn btn-primary" id="qpAddBtn"' + (selectedCount === 0 ? ' disabled' : '') + '>Add Selected (' + selectedCount + ')</button>' +
        '</div>'
      );

      document.getElementById('qpCloseBtn').onclick = closeSheet;
      document.getElementById('qpCancelBtn').onclick = closeSheet;
      var sIn = document.getElementById('qpSearchInput');
      if (sIn) {
        sIn.oninput = function () {
          var pos = sIn.selectionStart;
          searchVal = sIn.value;
          draw();
          var nextIn = document.getElementById('qpSearchInput');
          if (nextIn) { nextIn.focus(); try { nextIn.setSelectionRange(pos, pos); } catch (ignore) {} }
        };
      }
      var catBtns = document.querySelectorAll('.qp-cat-chip');
      for (var i = 0; i < catBtns.length; i++) {
        catBtns[i].onclick = function () { activeCat = this.getAttribute('data-cat'); draw(); };
      }
      var rowBtns = document.querySelectorAll('.qp-item-row');
      for (var r = 0; r < rowBtns.length; r++) {
        rowBtns[r].onclick = function () {
          var nm = this.getAttribute('data-name');
          selectedMap[nm] = !selectedMap[nm];
          draw();
        };
      }
      var addBtn = document.getElementById('qpAddBtn');
      if (addBtn) {
        addBtn.onclick = function () {
          var chosen = presets.filter(function (pr) { return !!selectedMap[pr.name]; }).map(function (pr) {
            return {
              name: pr.name,
              category: pr.category,
              unit: pr.unit,
              aliases: pr.aliases,
              minimum_stock: pr.minimum_stock,
              quantity: 1
            };
          });
          if (!chosen.length) return;
          addBtn.disabled = true;
          global.GharApi.bulkCreateProducts(chosen)
            .then(function (res) { closeSheet(); applyStateResponse(res); })
            .catch(function (err) { addBtn.disabled = false; handleError(err); });
        };
      }
    }

    draw();
  }

  function openProductForm(productId, prefill) {
    var existing = productId ? findProduct(productId) : null;
    var data = existing || prefill || {};
    var esc = S.escapeHtml;
    var categories = (store.state && store.state.categories) || [];
    var units = (store.state && store.state.units) || ['kg', 'g', 'litre', 'ml', 'packet', 'piece', 'dozen', 'bottle', 'pack', 'box'];

    var selectedCat = data.category || (store.selectedCategory !== 'ALL' ? store.selectedCategory : categories[0]);
    var catOptions = categories.map(function (c) {
      var sel = selectedCat === c ? ' selected' : '';
      return '<option value="' + esc(c) + '"' + sel + '>' + esc(c) + '</option>';
    }).join('');
    var unitOptions = units.map(function (u) {
      var sel = (data.unit || 'packet') === u ? ' selected' : '';
      return '<option value="' + esc(u) + '"' + sel + '>' + esc(u) + '</option>';
    }).join('');

    openSheet(
      '<div class="drag-handle" aria-hidden="true"></div>' +
      '<div class="section-header-row"><h2 id="sheetModalTitle" class="t-title-lg">' + (existing ? 'Edit Product' : 'Add New Product') + '</h2><button type="button" class="btn-icon" id="pfCloseBtn" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div>' +
      '<form id="productForm" style="display:flex; flex-direction:column; gap:12px;">' +
        (!existing ? '<div id="pfPresetContainer">' + renderPresetChipsHtml(selectedCat) + '</div>' : '') +
        '<div class="field-group"><label class="field-label" for="pfName">Product Name (English / Hinglish / हिंदी)</label><input id="pfName" class="field-input devanagari" placeholder="e.g. Atta (आटा) or Doodh" value="' + esc(data.name || '') + '" required></div>' +
        '<div class="grid-2"><div class="field-group"><label class="field-label" for="pfCategory">Category</label><select id="pfCategory" class="field-select">' + catOptions + '</select></div><div class="field-group"><label class="field-label" for="pfUnit">Unit</label><select id="pfUnit" class="field-select">' + unitOptions + '</select></div></div>' +
        '<div class="field-group"><label class="field-label" for="pfAliases">Aliases (Hindi / Hinglish / Brands, comma-separated)</label><input id="pfAliases" class="field-input devanagari" placeholder="e.g. aata, wheat flour, आटा" value="' + esc(data.aliases || '') + '"></div>' +
        '<div class="grid-2"><div class="field-group"><label class="field-label" for="pfMin">Minimum Stock</label><input id="pfMin" type="number" step="0.01" min="0" class="field-input tabular-nums" value="' + esc(data.minimum_stock !== undefined ? data.minimum_stock : 1) + '" required></div>' +
        (!existing ? '<div class="field-group"><label class="field-label" for="pfQty">Starting Quantity</label><input id="pfQty" type="number" step="0.01" min="0" class="field-input tabular-nums" value="' + esc(data.quantity !== undefined ? data.quantity : 1) + '" required></div>' : '<div></div>') +
        '</div>' +
        (!existing ? '<div class="field-group"><label class="field-label" for="pfExpiry">Expiry Date (optional)</label><input id="pfExpiry" type="date" class="field-input"></div>' : '') +
        '<div class="grid-2" style="margin-top:6px;"><button type="button" class="btn btn-neutral" id="pfCancelBtn">Cancel</button><button type="submit" class="btn btn-primary" id="pfSaveBtn">' + (existing ? 'Save Changes' : 'Add Product') + '</button></div>' +
      '</form>'
    );

    function wirePresetChips() {
      var chips = document.querySelectorAll('.pf-preset-chip');
      for (var i = 0; i < chips.length; i++) {
        chips[i].onclick = function () {
          document.getElementById('pfName').value = this.getAttribute('data-name') || '';
          document.getElementById('pfCategory').value = this.getAttribute('data-cat') || selectedCat;
          document.getElementById('pfUnit').value = this.getAttribute('data-unit') || 'packet';
          document.getElementById('pfAliases').value = this.getAttribute('data-aliases') || '';
          document.getElementById('pfMin').value = this.getAttribute('data-min') || '1';
          var qtyEl = document.getElementById('pfQty');
          if (qtyEl) qtyEl.focus();
        };
      }
    }

    wirePresetChips();

    var pfCatEl = document.getElementById('pfCategory');
    if (pfCatEl && !existing) {
      pfCatEl.onchange = function () {
        var box = document.getElementById('pfPresetContainer');
        if (box) {
          box.innerHTML = renderPresetChipsHtml(pfCatEl.value);
          wirePresetChips();
        }
      };
    }

    document.getElementById('pfCloseBtn').onclick = closeSheet;
    document.getElementById('pfCancelBtn').onclick = closeSheet;
    document.getElementById('productForm').onsubmit = function (e) {
      e.preventDefault();
      var saveBtn = document.getElementById('pfSaveBtn');
      saveBtn.disabled = true;
      var payload = {
        name: document.getElementById('pfName').value.trim(),
        category: document.getElementById('pfCategory').value,
        unit: document.getElementById('pfUnit').value,
        aliases: document.getElementById('pfAliases').value.trim(),
        minimum_stock: Number(document.getElementById('pfMin').value)
      };
      var promise = existing
        ? global.GharApi.updateProduct(Object.assign({ product_id: existing.product_id }, payload))
        : global.GharApi.createProduct(Object.assign({ quantity: Number(document.getElementById('pfQty').value), expiry_date: document.getElementById('pfExpiry').value || '' }, payload));
      promise.then(function (res) { closeSheet(); applyStateResponse(res); }).catch(function (err) { saveBtn.disabled = false; handleError(err); });
    };
  }

  function openQuickAdjustModal(action) {
    var active = getActiveProducts();
    if (!active.length) { openProductForm(null); return; }
    var esc = S.escapeHtml;
    var options = active.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (p) {
      return '<option value="' + esc(p.product_id) + '">' + esc(p.name) + ' (' + esc(S.formatQuantity(p.quantity, p.unit)) + ')</option>';
    }).join('');
    var isAdd = action === 'ADD';
    openSheet(
      '<div class="drag-handle" aria-hidden="true"></div>' +
      '<div class="section-header-row"><h2 id="sheetModalTitle" class="t-title-lg">' + (isAdd ? 'Quick Add Stock' : 'Quick Consume Stock') + '</h2><button type="button" class="btn-icon" id="qaCloseBtn" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div>' +
      '<form id="quickAdjustForm" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="field-group"><label class="field-label" for="qaProduct">Product</label><select id="qaProduct" class="field-select">' + options + '</select></div>' +
        '<div class="field-group"><label class="field-label" for="qaQty">Quantity</label><input id="qaQty" type="number" step="0.01" min="0.01" value="1" class="field-input tabular-nums" required></div>' +
        (isAdd ? '<div class="field-group"><label class="field-label" for="qaExpiry">Expiry Date (optional)</label><input id="qaExpiry" type="date" class="field-input"></div>' : '') +
        '<div class="field-group"><label class="field-label" for="qaNote">Note (optional)</label><input id="qaNote" class="field-input" placeholder="e.g. Bought from Kirana"></div>' +
        '<div class="grid-2"><button type="button" class="btn btn-neutral" id="qaCancelBtn">Cancel</button><button type="submit" class="btn btn-primary">' + (isAdd ? 'Add Stock' : 'Consume') + '</button></div>' +
      '</form>'
    );
    document.getElementById('qaCloseBtn').onclick = closeSheet;
    document.getElementById('qaCancelBtn').onclick = closeSheet;
    document.getElementById('quickAdjustForm').onsubmit = function (e) {
      e.preventDefault();
      var payload = {
        product_id: document.getElementById('qaProduct').value,
        action: action,
        quantity: Number(document.getElementById('qaQty').value),
        note: document.getElementById('qaNote').value.trim(),
        expiry_date: isAdd && document.getElementById('qaExpiry') ? document.getElementById('qaExpiry').value : '',
        source: 'quick_action'
      };
      closeSheet();
      performStockAdjust(payload);
    };
  }

  function openShoppingFormModal(itemId) {
    var existing = itemId && store.state && store.state.shoppingList
      ? store.state.shoppingList.find(function (x) { return x.item_id === itemId; })
      : null;
    var esc = S.escapeHtml;
    var units = (store.state && store.state.units) || ['packet', 'kg', 'g', 'litre', 'ml', 'piece', 'dozen', 'bottle', 'pack', 'box'];
    var unitOpts = units.map(function (u) {
      var sel = ((existing && existing.unit) || 'packet') === u ? ' selected' : '';
      return '<option value="' + esc(u) + '"' + sel + '>' + esc(u) + '</option>';
    }).join('');
    openSheet(
      '<div class="drag-handle" aria-hidden="true"></div>' +
      '<div class="section-header-row"><h2 id="sheetModalTitle" class="t-title-lg">' + (existing ? 'Edit Shopping Item' : 'Add to Shopping List') + '</h2><button type="button" class="btn-icon" id="sfCloseBtn" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div>' +
      '<form id="shoppingForm" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="field-group"><label class="field-label" for="sfName">Item Name</label><input id="sfName" class="field-input" placeholder="e.g. Amul Butter" value="' + esc(existing ? existing.product_name : '') + '" required></div>' +
        '<div class="grid-2"><div class="field-group"><label class="field-label" for="sfQty">Quantity</label><input id="sfQty" type="number" step="0.01" min="0.01" class="field-input tabular-nums" value="' + esc(existing ? existing.quantity : 1) + '" required></div><div class="field-group"><label class="field-label" for="sfUnit">Unit</label><select id="sfUnit" class="field-select">' + unitOpts + '</select></div></div>' +
        '<div class="grid-2"><button type="button" class="btn btn-neutral" id="sfCancelBtn">Cancel</button><button type="submit" class="btn btn-primary" id="sfSaveBtn">' + (existing ? 'Save' : 'Add Item') + '</button></div>' +
      '</form>'
    );
    document.getElementById('sfCloseBtn').onclick = closeSheet;
    document.getElementById('sfCancelBtn').onclick = closeSheet;
    document.getElementById('shoppingForm').onsubmit = function (e) {
      e.preventDefault();
      var btn = document.getElementById('sfSaveBtn');
      btn.disabled = true;
      var payload = {
        product_name: document.getElementById('sfName').value.trim(),
        quantity: Number(document.getElementById('sfQty').value),
        unit: document.getElementById('sfUnit').value
      };
      var p = existing
        ? global.GharApi.updateShoppingItem(Object.assign({ item_id: existing.item_id }, payload))
        : global.GharApi.addShoppingItem(payload);
      p.then(function (res) { closeSheet(); applyStateResponse(res); }).catch(function (err) { btn.disabled = false; handleError(err); });
    };
  }

  function openMarkBoughtSheet(item) {
    var esc = S.escapeHtml;
    openSheet(
      '<div class="drag-handle" aria-hidden="true"></div>' +
      '<h2 id="sheetModalTitle" class="t-title-lg">Bought ' + esc(item.product_name) + '?</h2>' +
      '<p class="t-body muted" style="margin:0;">This matches an item in your inventory. Would you also like to add ' + esc(S.formatQuantity(item.quantity, item.unit)) + ' to your stock?</p>' +
      '<div style="display:flex; flex-direction:column; gap:10px;">' +
        '<button type="button" class="btn btn-primary" id="boughtAddStockBtn">Mark Bought &amp; Add to Stock</button>' +
        '<button type="button" class="btn btn-secondary" id="boughtOnlyBtn">Mark Bought Only</button>' +
        '<button type="button" class="btn btn-neutral" id="boughtCancelBtn">Cancel</button>' +
      '</div>'
    );
    document.getElementById('boughtCancelBtn').onclick = closeSheet;
    document.getElementById('boughtOnlyBtn').onclick = function () {
      closeSheet();
      global.GharApi.toggleShoppingItem(item.item_id, true, false).then(applyStateResponse).catch(handleError);
    };
    document.getElementById('boughtAddStockBtn').onclick = function () {
      closeSheet();
      global.GharApi.toggleShoppingItem(item.item_id, true, true).then(applyStateResponse).catch(handleError);
    };
  }

  function openExpiryBatchModal(preselectProductId) {
    var active = getActiveProducts();
    if (!active.length) { S.showToast('Add a product first before tracking expiry.', true); return; }
    var esc = S.escapeHtml;
    var options = active.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (p) {
      var sel = preselectProductId === p.product_id ? ' selected' : '';
      return '<option value="' + esc(p.product_id) + '"' + sel + '>' + esc(p.name) + ' (' + esc(p.unit) + ')</option>';
    }).join('');
    openSheet(
      '<div class="drag-handle" aria-hidden="true"></div>' +
      '<div class="section-header-row"><h2 id="sheetModalTitle" class="t-title-lg">Add Expiry Batch</h2><button type="button" class="btn-icon" id="ebCloseBtn" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div>' +
      '<form id="expiryBatchForm" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="field-group"><label class="field-label" for="ebProduct">Product</label><select id="ebProduct" class="field-select">' + options + '</select></div>' +
        '<div class="grid-2"><div class="field-group"><label class="field-label" for="ebQty">Batch Quantity</label><input id="ebQty" type="number" step="0.01" min="0.01" value="1" class="field-input tabular-nums" required></div><div class="field-group"><label class="field-label" for="ebDate">Expiry Date</label><input id="ebDate" type="date" class="field-input" required></div></div>' +
        '<label style="display:flex; align-items:center; gap:10px; min-height:44px;"><input id="ebAddStock" type="checkbox" checked style="width:20px; height:20px;"><span class="t-body">Also add this quantity to current stock</span></label>' +
        '<div class="grid-2"><button type="button" class="btn btn-neutral" id="ebCancelBtn">Cancel</button><button type="submit" class="btn btn-primary" id="ebSaveBtn">Save Batch</button></div>' +
      '</form>'
    );
    document.getElementById('ebCloseBtn').onclick = closeSheet;
    document.getElementById('ebCancelBtn').onclick = closeSheet;
    document.getElementById('expiryBatchForm').onsubmit = function (e) {
      e.preventDefault();
      var btn = document.getElementById('ebSaveBtn');
      btn.disabled = true;
      global.GharApi.addExpiryBatch({
        product_id: document.getElementById('ebProduct').value,
        quantity: Number(document.getElementById('ebQty').value),
        expiry_date: document.getElementById('ebDate').value,
        add_to_stock: document.getElementById('ebAddStock').checked
      }).then(function (res) { closeSheet(); applyStateResponse(res); }).catch(function (err) { btn.disabled = false; handleError(err); });
    };
  }

  function render() {
    var main = document.getElementById('appMain');
    var navBar = document.getElementById('bottomNavBar');
    if (!main || !store.state) return;

    if (navBar) navBar.classList.remove('hidden');

    var navBtns = document.querySelectorAll('.nav-tab');
    for (var i = 0; i < navBtns.length; i++) {
      var tab = navBtns[i].getAttribute('data-tab');
      if (tab === store.activeTab) navBtns[i].setAttribute('aria-current', 'page');
      else navBtns[i].removeAttribute('aria-current');
    }

    var fabBar = document.getElementById('floatingMicBar');
    if (fabBar) fabBar.classList.toggle('hidden', store.activeTab === 'more');

    if (store.activeTab === 'home') main.innerHTML = renderHome();
    else if (store.activeTab === 'inventory') main.innerHTML = renderInventory();
    else if (store.activeTab === 'shopping') main.innerHTML = renderShopping();
    else main.innerHTML = renderMore();

    bindRenderedEvents();
  }

  function bindRenderedEvents() {
    var prodTriggers = document.querySelectorAll('[data-open-product]');
    for (var i = 0; i < prodTriggers.length; i++) {
      prodTriggers[i].onclick = function () { openProductDetail(this.getAttribute('data-open-product')); };
    }

    var bindClick = function (id, fn) {
      var el = document.getElementById(id);
      if (el) el.onclick = fn;
    };

    if (store.activeTab === 'home') {
      bindClick('homeProfileBtn', function () { store.activeTab = 'more'; store.moreSubView = 'settings'; render(); });
      bindClick('sumProductsBtn', function () { store.activeTab = 'inventory'; store.inventoryMode = 'list'; store.selectedCategory = 'ALL'; store.inventoryFilter = 'all'; render(); });
      bindClick('sumLowBtn', function () { store.activeTab = 'inventory'; store.inventoryMode = 'list'; store.selectedCategory = 'ALL'; store.inventoryFilter = 'low'; render(); });
      bindClick('sumExpiryBtn', function () { store.activeTab = 'more'; store.moreSubView = 'expiry'; render(); });
      bindClick('sumShoppingBtn', function () { store.activeTab = 'shopping'; render(); });
      bindClick('homeSeeLowBtn', function () { store.activeTab = 'inventory'; store.inventoryMode = 'list'; store.inventoryFilter = 'low'; render(); });
      bindClick('homeSeeExpiryBtn', function () { store.activeTab = 'more'; store.moreSubView = 'expiry'; render(); });
      bindClick('homeSeeHistoryBtn', function () { store.activeTab = 'more'; store.moreSubView = 'history'; store.historyFilter = 'all'; render(); });
      bindClick('quickAddStockBtn', function () { openQuickAdjustModal('ADD'); });
      bindClick('quickConsumeStockBtn', function () { openQuickAdjustModal('CONSUME'); });
      bindClick('emptyAddProductBtn', function () { openProductForm(null); });
      bindClick('seedStarterBtn', function () { global.GharApi.seedSampleData().then(applyStateResponse).catch(handleError); });
    }

    if (store.activeTab === 'inventory') {
      var searchEl = document.getElementById('invSearchInput');
      if (searchEl) {
        searchEl.oninput = function () {
          var pos = searchEl.selectionStart;
          store.inventorySearch = searchEl.value;
          render();
          var nextEl = document.getElementById('invSearchInput');
          if (nextEl) {
            nextEl.focus();
            try { nextEl.setSelectionRange(pos, pos); } catch (ignore) {}
          }
        };
      }
      var filterBtns = document.querySelectorAll('.inv-filter-btn');
      for (var f = 0; f < filterBtns.length; f++) {
        filterBtns[f].onclick = function () { store.inventoryFilter = this.getAttribute('data-filter'); render(); };
      }
      var catCards = document.querySelectorAll('.inv-cat-card');
      for (var c = 0; c < catCards.length; c++) {
        catCards[c].onclick = function () { store.selectedCategory = this.getAttribute('data-category'); store.inventoryMode = 'list'; render(); };
      }
      bindClick('invViewAllListBtn', function () { store.inventoryMode = 'list'; store.selectedCategory = 'ALL'; render(); });
      bindClick('invQuickPresetsBtn', function () { openQuickPresetsModal(store.selectedCategory); });
      bindClick('invQuickPresetsBtn2', function () { openQuickPresetsModal(store.selectedCategory); });
      var backCats = function () { store.selectedCategory = 'ALL'; store.inventoryMode = 'categories'; store.inventoryFilter = 'all'; store.inventorySearch = ''; render(); };
      bindClick('invBackToCatsBtn', backCats);
      bindClick('invBackToCatsBtn2', backCats);
      var sortChips = document.querySelectorAll('.inv-sort-chip');
      for (var s = 0; s < sortChips.length; s++) {
        sortChips[s].onclick = function () { store.inventorySort = this.getAttribute('data-sort'); render(); };
      }
      bindClick('invAddProductBtn', function () { openProductForm(null); });
      bindClick('invEmptyAddBtn', function () { openProductForm(null); });
      var incBtns = document.querySelectorAll('.inv-inc-btn');
      for (var inc = 0; inc < incBtns.length; inc++) {
        incBtns[inc].onclick = function () { performStockAdjust({ product_id: this.getAttribute('data-id'), action: 'ADD', quantity: 1, source: 'stepper' }); };
      }
      var decBtns = document.querySelectorAll('.inv-dec-btn');
      for (var dec = 0; dec < decBtns.length; dec++) {
        decBtns[dec].onclick = function () { performStockAdjust({ product_id: this.getAttribute('data-id'), action: 'CONSUME', quantity: 1, source: 'stepper' }); };
      }
    }

    if (store.activeTab === 'shopping') {
      bindClick('shopAddBtn', function () { openShoppingFormModal(null); });
      bindClick('shopEmptyAddBtn', function () { openShoppingFormModal(null); });
      var shopFilters = document.querySelectorAll('.shop-filter-btn');
      for (var sf = 0; sf < shopFilters.length; sf++) {
        shopFilters[sf].onclick = function () { store.shoppingFilter = this.getAttribute('data-filter'); render(); };
      }
      var pullLow = function () { global.GharApi.addLowStockToShoppingList().then(applyStateResponse).catch(handleError); };
      bindClick('shopPullLowBtn', pullLow);
      bindClick('shopPullLowBtn2', pullLow);
      bindClick('shopClearBoughtBtn', function () { global.GharApi.clearBoughtShoppingItems().then(applyStateResponse).catch(handleError); });

      var toggles = document.querySelectorAll('.shop-toggle-btn');
      for (var tg = 0; tg < toggles.length; tg++) {
        toggles[tg].onclick = function () {
          var id = this.getAttribute('data-id');
          var isBought = this.getAttribute('data-bought') === '1';
          var hasMatch = this.getAttribute('data-matched') === '1';
          if (!isBought && hasMatch) {
            var itemObj = (store.state.shoppingList || []).find(function (x) { return x.item_id === id; });
            if (itemObj) { openMarkBoughtSheet(itemObj); return; }
          }
          global.GharApi.toggleShoppingItem(id, !isBought, false).then(applyStateResponse).catch(handleError);
        };
      }
      var edits = document.querySelectorAll('.shop-edit-btn');
      for (var ed = 0; ed < edits.length; ed++) edits[ed].onclick = function () { openShoppingFormModal(this.getAttribute('data-id')); };
      var merges = document.querySelectorAll('.shop-merge-btn');
      for (var mg = 0; mg < merges.length; mg++) merges[mg].onclick = function () { global.GharApi.mergeDuplicateShoppingItems(this.getAttribute('data-id')).then(applyStateResponse).catch(handleError); };
      var dels = document.querySelectorAll('.shop-del-btn');
      for (var dl = 0; dl < dels.length; dl++) dels[dl].onclick = function () { global.GharApi.deleteShoppingItem(this.getAttribute('data-id')).then(applyStateResponse).catch(handleError); };
    }

    if (store.activeTab === 'more') {
      var moreBtns = document.querySelectorAll('.more-nav-btn');
      for (var m = 0; m < moreBtns.length; m++) {
        moreBtns[m].onclick = function () {
          store.moreSubView = this.getAttribute('data-sub');
          var hf = this.getAttribute('data-hfilter');
          if (hf) store.historyFilter = hf;
          render();
        };
      }
      bindClick('moreBackBtn', function () { store.moreSubView = 'menu'; render(); });
      bindClick('moreAddExpiryBtn', function () { openExpiryBatchModal(null); });
      bindClick('moreAddExpiryBtn2', function () { openExpiryBatchModal(null); });

      var expResBtns = document.querySelectorAll('.exp-resolve-btn');
      for (var er = 0; er < expResBtns.length; er++) {
        expResBtns[er].onclick = function () {
          global.GharApi.resolveExpiryBatch(this.getAttribute('data-id'), this.getAttribute('data-status'), true).then(applyStateResponse).catch(handleError);
        };
      }
      var histFilters = document.querySelectorAll('.hist-filter-btn');
      for (var hfBtn = 0; hfBtn < histFilters.length; hfBtn++) {
        histFilters[hfBtn].onclick = function () { store.historyFilter = this.getAttribute('data-hfilter'); render(); };
      }
      var restoreBtns = document.querySelectorAll('.restore-prod-btn');
      for (var rb = 0; rb < restoreBtns.length; rb++) {
        restoreBtns[rb].onclick = function () { global.GharApi.setProductActive(this.getAttribute('data-id'), true).then(applyStateResponse).catch(handleError); };
      }

      var setForm = document.getElementById('settingsForm');
      if (setForm) {
        setForm.onsubmit = function (e) {
          e.preventDefault();
          global.GharApi.updateSettings({
            household_name: document.getElementById('setHousehold').value.trim(),
            owner_name: document.getElementById('setOwner').value.trim(),
            default_language: document.getElementById('setLang').value,
            expiring_soon_days: document.getElementById('setExpDays').value,
            theme_mode: document.getElementById('setTheme').value
          }).then(applyStateResponse).catch(handleError);
        };
      }
      bindClick('runSetupSheetsBtn', function () { global.GharApi.setupSheets().then(applyStateResponse).catch(handleError); });
      bindClick('settingsSeedBtn', function () { global.GharApi.seedSampleData().then(applyStateResponse).catch(handleError); });
      bindClick('lockAppBtn', function () {
        global.GharApi.logout().then(function () { renderPasscodeScreen(); }).catch(handleError);
      });
    }
  }

  function bootApp() {
    global.GharApi.getAuthStatus()
      .then(function (auth) {
        store.passcodeRequired = !!(auth && auth.passcodeRequired);
        store.aiEnabled = !!(auth && auth.aiEnabled);
        if (auth && auth.passcodeRequired && !auth.authorized) {
          renderPasscodeScreen();
          return null;
        }
        return global.GharApi.getInitialState();
      })
      .then(function (state) {
        if (!state) return;
        store.state = state;
        S.applyThemeFromSettings();
        render();
      })
      .catch(function (err) {
        if (err && (err.status === 401 || err.code === 'AUTH_REQUIRED')) {
          renderPasscodeScreen();
          return;
        }
        var main = document.getElementById('appMain');
        if (main) {
          main.innerHTML =
            '<header class="screen-header"><h1 class="t-headline">Ghar Manager</h1></header>' +
            '<main class="main-content">' +
              '<div class="card">' +
                '<div class="t-title-md">Setup needed</div>' +
                '<p class="t-body muted">' + S.escapeHtml(err.message || 'Could not load spreadsheet.') + '</p>' +
                '<p class="t-label-md muted">Check your server environment variables and spreadsheet sharing settings in Vercel.</p>' +
                '<button type="button" class="btn btn-primary" id="retryBootBtn">Retry</button>' +
              '</div>' +
            '</main>';
          var retry = document.getElementById('retryBootBtn');
          if (retry) retry.onclick = bootApp;
        }
      });
  }

  function init() {
    var navTabs = document.querySelectorAll('.nav-tab');
    for (var i = 0; i < navTabs.length; i++) {
      navTabs[i].onclick = function () {
        var nextTab = this.getAttribute('data-tab');
        store.activeTab = nextTab;
        if (nextTab === 'more') store.moreSubView = 'menu';
        render();
      };
    }

    var micBtn = document.getElementById('openVoiceModalBtn');
    if (micBtn) micBtn.onclick = function () { global.GharVoice.open('voice'); };

    var typeBtn = document.getElementById('openTypeCommandBtn');
    if (typeBtn) typeBtn.onclick = function () { global.GharVoice.open('type'); };

    bootApp();
  }

  global.GharUI = {
    render: render,
    openProductForm: openProductForm,
    openProductDetail: openProductDetail
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
