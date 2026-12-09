(function (global) {
  'use strict';

  var CATEGORY_META = {
    'Kitchen and Groceries': { icon: 'kitchen', shortLabel: 'Kitchen', highlight: true },
    'Snacks and Beverages': { icon: 'cookie', shortLabel: 'Snacks' },
    'Dairy and Fridge': { icon: 'water_drop', shortLabel: 'Dairy' },
    'Fruits and Vegetables': { icon: 'eco', shortLabel: 'Fruits & Veg' },
    'Cleaning': { icon: 'cleaning_services', shortLabel: 'Cleaning' },
    'Personal Care': { icon: 'face', shortLabel: 'Personal Care' },
    'Medicine and First Aid': { icon: 'medication', shortLabel: 'Medicine', note: 'Stock & expiry only' },
    'Utilities and Pooja': { icon: 'bolt', shortLabel: 'Household' }
  };

  var AppStore = {
    state: null,
    passcodeRequired: false,
    aiEnabled: false,
    activeTab: 'home',
    moreSubView: 'menu',
    historyFilter: 'all',
    inventoryMode: 'categories',
    selectedCategory: 'ALL',
    inventoryFilter: 'all',
    inventorySort: 'az',
    inventorySearch: '',
    shoppingFilter: 'pending',
    voiceMuted: false
  };

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatQuantity(qty, unit) {
    var num = Number(qty);
    if (!isFinite(num)) num = 0;
    var formatted = Number.isInteger(num) ? String(num) : String(Math.round(num * 100) / 100);
    return unit ? (formatted + ' ' + unit) : formatted;
  }

  function getGreeting() {
    var h = new Date().getHours();
    if (h < 12) return 'Good morning!';
    if (h < 17) return 'Good afternoon!';
    return 'Good evening!';
  }

  function formatTodayDate() {
    try {
      return new Date().toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch (e) {
      return new Date().toDateString();
    }
  }

  function formatShortTime(isoStr) {
    if (!isoStr) return '';
    try {
      var d = new Date(isoStr);
      if (isNaN(d.getTime())) return '';
      var now = new Date();
      var sameDay = d.toDateString() === now.toDateString();
      var time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
      if (sameDay) return time;
      return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ' · ' + time;
    } catch (e) {
      return '';
    }
  }

  function formatExpiryLabel(daysLeft) {
    if (daysLeft === null || daysLeft === undefined) return '';
    if (daysLeft < 0) return 'Expired ' + Math.abs(daysLeft) + 'd ago';
    if (daysLeft === 0) return 'Expires today';
    if (daysLeft === 1) return 'Expires tomorrow';
    return 'In ' + daysLeft + ' days';
  }

  function getOwnerInitials(name) {
    var clean = String(name || 'GM').trim();
    if (!clean) return 'GM';
    var parts = clean.split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }

  function getCategoryMeta(cat) {
    return CATEGORY_META[cat] || { icon: 'inventory_2', shortLabel: cat || 'Other' };
  }

  function applyThemeFromSettings() {
    var theme = AppStore.state && AppStore.state.settings && AppStore.state.settings.theme_mode;
    document.body.classList.toggle('dark', theme === 'dark');
  }

  var toastTimer = null;
  function showToast(message, isError) {
    var el = document.getElementById('toastBanner');
    var msgEl = document.getElementById('toastMessage');
    if (!el || !msgEl) return;
    msgEl.textContent = message;
    el.classList.toggle('error', !!isError);
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.add('hidden');
    }, isError ? 4500 : 3000);
  }

  global.GharState = {
    store: AppStore,
    escapeHtml: escapeHtml,
    formatQuantity: formatQuantity,
    getGreeting: getGreeting,
    formatTodayDate: formatTodayDate,
    formatShortTime: formatShortTime,
    formatExpiryLabel: formatExpiryLabel,
    getOwnerInitials: getOwnerInitials,
    getCategoryMeta: getCategoryMeta,
    applyThemeFromSettings: applyThemeFromSettings,
    showToast: showToast
  };
})(window);
