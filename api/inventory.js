import { isRequestAuthorized } from '../lib/security.js';
import { createSheetsRepo } from '../lib/sheetsClient.js';
import { createInventoryService } from '../lib/inventoryService.js';

export default async function handler(req, res) {
  if (!isRequestAuthorized(req, process.env)) {
    return res.status(401).json({ error: 'Passcode required', code: 'AUTH_REQUIRED' });
  }

  try {
    const repo = createSheetsRepo({ env: process.env });
    const service = createInventoryService(repo);

    if (req.method === 'GET') {
      const state = await service.getAppStateSnapshot();
      return res.status(200).json(state);
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
    const body = typeof rawBody === 'string' ? JSON.parse(rawBody || '{}') : (rawBody || {});
    const action = String(body.action || '').trim();
    const payload = body.payload || {};

    let result;
    switch (action) {
      case 'setupSheets': {
        const setupRes = await service.setupSheets();
        result = {
          status: 'OK',
          ...setupRes,
          message: setupRes.createdTabs.length
            ? `Created sheets: ${setupRes.createdTabs.join(', ')}`
            : 'All database tabs are ready.',
          state: await service.getAppStateSnapshot()
        };
        break;
      }
      case 'seedSampleData':
        result = await service.seedSampleHouseholdData();
        break;
      case 'createProduct':
        result = await service.createProduct(payload);
        break;
      case 'bulkCreateProducts':
        result = await service.bulkCreateProducts(payload.items);
        break;
      case 'updateProduct':
        result = await service.updateProduct(payload);
        break;
      case 'setProductActive':
        result = await service.setProductActive(payload.product_id, !!payload.active);
        break;
      case 'adjustStock':
        result = await service.adjustStock(payload);
        break;
      case 'addExpiryBatch':
        result = await service.addExpiryBatch(payload);
        break;
      case 'resolveExpiryBatch':
        result = await service.resolveExpiryBatch(payload.batch_id, payload.status, !!payload.deduct_from_stock);
        break;
      case 'addShoppingItem':
        result = await service.addShoppingItem(payload);
        break;
      case 'updateShoppingItem':
        result = await service.updateShoppingItem(payload);
        break;
      case 'toggleShoppingItem':
        result = await service.toggleShoppingItem(payload.item_id, !!payload.mark_bought, !!payload.add_to_inventory);
        break;
      case 'mergeDuplicateShoppingItems':
        result = await service.mergeDuplicateShoppingItems(payload.item_id);
        break;
      case 'deleteShoppingItem':
        result = await service.deleteShoppingItem(payload.item_id);
        break;
      case 'clearBoughtShoppingItems':
        result = await service.clearBoughtShoppingItems();
        break;
      case 'addLowStockToShoppingList':
        result = await service.addLowStockToShoppingList();
        break;
      case 'updateSettings':
        result = await service.updateAppSettings(payload);
        break;
      default:
        return res.status(400).json({ error: `Unknown action: ${action}` });
    }

    return res.status(200).json(result);
  } catch (err) {
    return res.status(400).json({ error: err?.message || 'Request failed. Please try again.' });
  }
}
