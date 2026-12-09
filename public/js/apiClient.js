(function (global) {
  'use strict';

  async function requestJson(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      ...options
    });

    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = {};
    }

    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status}).`);
      err.status = res.status;
      err.code = data.code || '';
      throw err;
    }
    return data;
  }

  function postInventory(action, payload = {}) {
    return requestJson('/api/inventory', {
      method: 'POST',
      body: JSON.stringify({ action, payload })
    });
  }

  global.GharApi = {
    getAuthStatus: () => requestJson('/api/auth', { method: 'GET' }),
    loginWithPasscode: (passcode) =>
      requestJson('/api/auth', { method: 'POST', body: JSON.stringify({ passcode }) }),
    logout: () => requestJson('/api/auth', { method: 'DELETE' }),

    getInitialState: () => requestJson('/api/inventory', { method: 'GET' }),
    setupSheets: () => postInventory('setupSheets'),
    seedSampleData: () => postInventory('seedSampleData'),
    createProduct: (payload) => postInventory('createProduct', payload),
    bulkCreateProducts: (items) => postInventory('bulkCreateProducts', { items }),
    updateProduct: (payload) => postInventory('updateProduct', payload),
    setProductActive: (productId, active) => postInventory('setProductActive', { product_id: productId, active: !!active }),
    adjustStock: (payload) => postInventory('adjustStock', payload),
    addExpiryBatch: (payload) => postInventory('addExpiryBatch', payload),
    resolveExpiryBatch: (batchId, status, deductFromStock) =>
      postInventory('resolveExpiryBatch', { batch_id: batchId, status, deduct_from_stock: !!deductFromStock }),
    addShoppingItem: (payload) => postInventory('addShoppingItem', payload),
    updateShoppingItem: (payload) => postInventory('updateShoppingItem', payload),
    toggleShoppingItem: (itemId, markBought, addToInventory) =>
      postInventory('toggleShoppingItem', { item_id: itemId, mark_bought: !!markBought, add_to_inventory: !!addToInventory }),
    mergeDuplicateShoppingItems: (itemId) => postInventory('mergeDuplicateShoppingItems', { item_id: itemId }),
    deleteShoppingItem: (itemId) => postInventory('deleteShoppingItem', { item_id: itemId }),
    clearBoughtShoppingItems: () => postInventory('clearBoughtShoppingItems'),
    addLowStockToShoppingList: () => postInventory('addLowStockToShoppingList'),
    updateSettings: (updates) => postInventory('updateSettings', updates),

    interpretVoiceCommand: (transcript, languageHint) =>
      requestJson('/api/voice', {
        method: 'POST',
        body: JSON.stringify({ action: 'interpret', transcript, languageHint })
      }),
    interpretVoiceAudio: (audioBase64, mimeType, languageHint) =>
      requestJson('/api/voice', {
        method: 'POST',
        body: JSON.stringify({ action: 'interpretAudio', audioBase64, mimeType, languageHint })
      }),
    executeConfirmedVoiceAction: (confirmedAction) =>
      requestJson('/api/voice', {
        method: 'POST',
        body: JSON.stringify({ action: 'confirm', confirmedAction })
      })
  };
})(window);
