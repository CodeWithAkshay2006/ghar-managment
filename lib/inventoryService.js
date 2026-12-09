import {
  GHAR_CONSTANTS,
  normalizeText,
  normalizeKey,
  normalizeUnit,
  normalizeCategory,
  validateQuantity,
  validateIsoDate,
  generateId,
  nowIso,
  parseSheetBool,
  withProcessLock
} from './security.js';
import { DEFAULT_APP_SETTINGS } from './sheetsClient.js';
import { HOUSEHOLD_PRESETS } from './householdPresets.js';
import { matchProductInCatalog, findDuplicateProduct } from './productMatcher.js';

function getDateIsoOffset(offsetDays) {
  const target = new Date(Date.now() + offsetDays * 86400000);
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(target.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysUntilExpiry(expiryDateStr) {
  if (!expiryDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(expiryDateStr))) return null;
  const todayStr = getDateIsoOffset(0);
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const [ey, em, ed] = String(expiryDateStr).split('-').map(Number);
  const tUtc = Date.UTC(ty, tm - 1, td);
  const eUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((eUtc - tUtc) / 86400000);
}

export function createInventoryService(repo) {
  async function readSnapshotTabsWithAutoSetup() {
    const tabs = ['Products', 'Inventory', 'StockTransactions', 'ShoppingList', 'ExpiryBatches', 'Settings'];
    try {
      return await repo.readAllTabs(tabs);
    } catch (err) {
      if (/Unable to parse range|not found/i.test(err.message || '')) {
        await repo.setupSheets();
        return await repo.readAllTabs(tabs);
      }
      throw err;
    }
  }

  async function getAppStateSnapshot() {
    const data = await readSnapshotTabsWithAutoSetup();
    const rawSettings = data.Settings || [];
    const settings = { ...DEFAULT_APP_SETTINGS };
    for (const row of rawSettings) {
      const k = String(row.key || '');
      if (GHAR_CONSTANTS.ALLOWED_SETTINGS_KEYS.includes(k)) {
        settings[k] = String(row.value !== undefined ? row.value : '');
      }
    }

    let expiringThresholdDays = parseInt(settings.expiring_soon_days, 10);
    if (!Number.isFinite(expiringThresholdDays) || expiringThresholdDays < 1) {
      expiringThresholdDays = 7;
    }

    const invByProduct = {};
    for (const inv of data.Inventory || []) {
      invByProduct[String(inv.product_id)] = inv;
    }

    const batchesByProduct = {};
    const allActiveBatches = [];
    for (const batch of data.ExpiryBatches || []) {
      const status = String(batch.status || 'active').toLowerCase();
      const daysLeft = daysUntilExpiry(batch.expiry_date);
      const batchObj = {
        batch_id: String(batch.batch_id),
        product_id: String(batch.product_id),
        quantity: Number(batch.quantity) || 0,
        unit: String(batch.unit || 'piece'),
        expiry_date: String(batch.expiry_date || ''),
        status,
        days_left: daysLeft,
        is_expired: daysLeft !== null && daysLeft < 0,
        is_expiring_soon: daysLeft !== null && daysLeft >= 0 && daysLeft <= expiringThresholdDays,
        created_at: String(batch.created_at || '')
      };
      if (!batchesByProduct[batchObj.product_id]) batchesByProduct[batchObj.product_id] = [];
      batchesByProduct[batchObj.product_id].push(batchObj);
      if (status === 'active' && batchObj.quantity > 0) {
        allActiveBatches.push(batchObj);
      }
    }

    const productById = {};
    const products = [];
    const activeProducts = [];

    for (const rp of data.Products || []) {
      const pid = String(rp.product_id);
      const inv = invByProduct[pid];
      const qty = inv ? (Number(inv.quantity) || 0) : 0;
      const minStock = Number(rp.minimum_stock) || 0;
      const isActive = parseSheetBool(rp.active);

      const prodBatches = (batchesByProduct[pid] || [])
        .filter((x) => x.status === 'active' && x.quantity > 0)
        .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));

      const nearest = prodBatches[0] || null;
      const stockStatus = qty <= 0 ? 'KHATAM' : (qty <= minStock ? 'LOW' : 'IN_STOCK');

      const prodObj = {
        product_id: pid,
        name: String(rp.name || ''),
        category: String(rp.category || 'Utilities and Pooja'),
        unit: String(rp.unit || (inv ? inv.unit : 'piece')),
        aliases: String(rp.aliases || ''),
        minimum_stock: minStock,
        active: isActive,
        quantity: qty,
        stock_status: stockStatus,
        nearest_expiry_date: nearest ? nearest.expiry_date : null,
        nearest_expiry_days: nearest ? nearest.days_left : null,
        is_expiring_soon: nearest ? (nearest.is_expiring_soon || nearest.is_expired) : false,
        batches: prodBatches,
        created_at: String(rp.created_at || ''),
        updated_at: String(rp.updated_at || '')
      };

      productById[pid] = prodObj;
      products.push(prodObj);
      if (isActive) activeProducts.push(prodObj);
    }

    const expiringBatches = [];
    for (const bItem of allActiveBatches) {
      const owner = productById[bItem.product_id];
      if (!owner || !owner.active) continue;
      expiringBatches.push({
        ...bItem,
        product_name: owner.name,
        category: owner.category
      });
    }
    expiringBatches.sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));

    const transactions = [];
    const rawTx = data.StockTransactions || [];
    for (let i = rawTx.length - 1; i >= 0; i--) {
      const rt = rawTx[i];
      const txProd = productById[String(rt.product_id)];
      transactions.push({
        transaction_id: String(rt.transaction_id),
        product_id: String(rt.product_id),
        product_name: txProd ? txProd.name : 'Unknown Product',
        action: String(rt.action || ''),
        quantity: Number(rt.quantity) || 0,
        unit: String(rt.unit || ''),
        before_quantity: Number(rt.before_quantity) || 0,
        after_quantity: Number(rt.after_quantity) || 0,
        note: String(rt.note || ''),
        source: String(rt.source || 'manual'),
        created_at: String(rt.created_at || '')
      });
    }

    const rawShopping = data.ShoppingList || [];
    const pendingCounts = {};
    for (const r of rawShopping) {
      if (String(r.status || 'pending').toLowerCase() === 'pending') {
        const k = normalizeKey(r.product_name);
        pendingCounts[k] = (pendingCounts[k] || 0) + 1;
      }
    }

    const shoppingList = rawShopping.map((rs) => {
      const st = String(rs.status || 'pending').toLowerCase();
      const pName = String(rs.product_name || '');
      const nKey = normalizeKey(pName);
      const match = matchProductInCatalog(pName, activeProducts);
      const matched = match.status === 'EXACT' ? match.matchedProduct : null;
      return {
        item_id: String(rs.item_id),
        product_name: pName,
        quantity: Number(rs.quantity) || 1,
        unit: String(rs.unit || 'packet'),
        status: st,
        category: matched ? matched.category : 'General',
        matched_product_id: matched ? matched.product_id : null,
        stock_status: matched ? matched.stock_status : null,
        possible_duplicate: st === 'pending' && (pendingCounts[nKey] || 0) > 1,
        added_at: String(rs.added_at || ''),
        completed_at: String(rs.completed_at || '')
      };
    });

    const lowStockItems = activeProducts.filter((p) => p.stock_status === 'LOW' || p.stock_status === 'KHATAM');
    const expiringSoonList = expiringBatches.filter((b) => b.is_expiring_soon || b.is_expired);
    const pendingShoppingCount = shoppingList.filter((s) => s.status === 'pending').length;

    return {
      settings,
      categories: GHAR_CONSTANTS.CATEGORIES,
      units: GHAR_CONSTANTS.UNITS,
      presets: HOUSEHOLD_PRESETS,
      summary: {
        totalProducts: activeProducts.length,
        lowStockCount: lowStockItems.length,
        khatamCount: activeProducts.filter((x) => x.stock_status === 'KHATAM').length,
        expiringSoonCount: expiringSoonList.length,
        shoppingPendingCount: pendingShoppingCount
      },
      products,
      expiringBatches,
      shoppingList,
      recentTransactions: transactions.slice(0, 40),
      serverTime: nowIso()
    };
  }

  async function createProduct(payload) {
    return withProcessLock(async () => {
      const name = normalizeText(payload?.name, 100);
      if (!name) throw new Error('Product name is required.');
      const category = normalizeCategory(payload?.category);
      const unit = normalizeUnit(payload?.unit);
      const aliases = normalizeText(payload?.aliases || '', 250);
      const minimumStock = validateQuantity(
        payload?.minimum_stock !== undefined && payload?.minimum_stock !== '' ? payload.minimum_stock : 1,
        { allowZero: true, fieldName: 'Minimum stock' }
      );
      const initialQty = validateQuantity(
        payload?.quantity !== undefined && payload?.quantity !== '' ? payload.quantity : 0,
        { allowZero: true, fieldName: 'Initial quantity' }
      );
      const expiryDate = payload?.expiry_date ? validateIsoDate(payload.expiry_date) : '';
      const source = normalizeText(payload?.source || 'manual', 30) || 'manual';

      const existing = await repo.readRecords('Products');
      const dup = findDuplicateProduct(name, existing);
      if (dup) throw new Error(`"${dup.name}" already exists in your inventory.`);

      const now = nowIso();
      const productId = generateId('PRD');

      await repo.appendRecord('Products', {
        product_id: productId,
        name,
        category,
        unit,
        aliases,
        minimum_stock: minimumStock,
        active: true,
        created_at: now,
        updated_at: now
      });

      await repo.appendRecord('Inventory', {
        product_id: productId,
        quantity: initialQty,
        unit,
        updated_at: now
      });

      if (initialQty > 0) {
        await repo.appendRecord('StockTransactions', {
          transaction_id: generateId('TXN'),
          product_id: productId,
          action: 'ADD',
          quantity: initialQty,
          unit,
          before_quantity: 0,
          after_quantity: initialQty,
          note: 'Initial stock',
          source,
          created_at: now
        });

        if (expiryDate) {
          await repo.appendRecord('ExpiryBatches', {
            batch_id: generateId('EXP'),
            product_id: productId,
            quantity: initialQty,
            unit,
            expiry_date: expiryDate,
            status: 'active',
            created_at: now
          });
        }
      }

      return {
        status: 'OK',
        product_id: productId,
        message: `${name} added to inventory.`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function bulkCreateProducts(itemsPayload) {
    return withProcessLock(async () => {
      const list = Array.isArray(itemsPayload) ? itemsPayload : [];
      if (!list.length) throw new Error('Select at least one product.');

      const existing = await repo.readRecords('Products');
      const now = nowIso();
      const prodRows = [];
      const invRows = [];
      const txRows = [];
      let skipped = 0;

      for (const raw of list.slice(0, 50)) {
        const name = normalizeText(raw?.name, 100);
        if (!name) continue;
        if (findDuplicateProduct(name, existing) || prodRows.some((r) => normalizeKey(r.name) === normalizeKey(name))) {
          skipped++;
          continue;
        }
        const category = normalizeCategory(raw?.category);
        const unit = normalizeUnit(raw?.unit);
        const aliases = normalizeText(raw?.aliases || '', 250);
        const minimumStock = validateQuantity(
          raw?.minimum_stock !== undefined ? raw.minimum_stock : 1,
          { allowZero: true, fieldName: 'Minimum stock' }
        );
        const initialQty = validateQuantity(
          raw?.quantity !== undefined ? raw.quantity : 1,
          { allowZero: true, fieldName: 'Quantity' }
        );

        const productId = generateId('PRD');
        prodRows.push({
          product_id: productId,
          name,
          category,
          unit,
          aliases,
          minimum_stock: minimumStock,
          active: true,
          created_at: now,
          updated_at: now
        });
        invRows.push({
          product_id: productId,
          quantity: initialQty,
          unit,
          updated_at: now
        });
        if (initialQty > 0) {
          txRows.push({
            transaction_id: generateId('TXN'),
            product_id: productId,
            action: 'ADD',
            quantity: initialQty,
            unit,
            before_quantity: 0,
            after_quantity: initialQty,
            note: 'Quick preset add',
            source: 'preset',
            created_at: now
          });
        }
      }

      if (prodRows.length) {
        await repo.appendRecords('Products', prodRows);
        await repo.appendRecords('Inventory', invRows);
        if (txRows.length) await repo.appendRecords('StockTransactions', txRows);
      }

      const added = prodRows.length;
      return {
        status: 'OK',
        addedCount: added,
        skippedCount: skipped,
        message: added > 0
          ? `Added ${added} item${added === 1 ? '' : 's'}${skipped ? ` (${skipped} already existed)` : ''}.`
          : 'All selected items already exist in your inventory.',
        state: await getAppStateSnapshot()
      };
    });
  }

  async function updateProduct(payload) {
    return withProcessLock(async () => {
      const productId = normalizeText(payload?.product_id, 60);
      if (!productId) throw new Error('Product ID is required.');
      const name = normalizeText(payload?.name, 100);
      if (!name) throw new Error('Product name is required.');
      const category = normalizeCategory(payload?.category);
      const unit = normalizeUnit(payload?.unit);
      const aliases = normalizeText(payload?.aliases || '', 250);
      const minimumStock = validateQuantity(
        payload?.minimum_stock !== undefined ? payload.minimum_stock : 1,
        { allowZero: true, fieldName: 'Minimum stock' }
      );

      const rows = await repo.readRecords('Products');
      const target = rows.find((r) => String(r.product_id) === productId);
      if (!target) throw new Error('Product not found.');

      const dup = findDuplicateProduct(name, rows, productId);
      if (dup) throw new Error(`Another active product named "${dup.name}" already exists.`);

      const now = nowIso();
      await repo.updateRecordAtRow('Products', target._rowIndex, {
        product_id: productId,
        name,
        category,
        unit,
        aliases,
        minimum_stock: minimumStock,
        active: target.active,
        created_at: target.created_at,
        updated_at: now
      });

      if (String(target.unit) !== unit) {
        const invRows = await repo.readRecords('Inventory');
        const inv = invRows.find((r) => String(r.product_id) === productId);
        if (inv) {
          await repo.updateRecordAtRow('Inventory', inv._rowIndex, {
            product_id: productId,
            quantity: Number(inv.quantity) || 0,
            unit,
            updated_at: now
          });
        }
      }

      return {
        status: 'OK',
        message: `${name} updated.`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function setProductActive(productId, activeFlag) {
    return withProcessLock(async () => {
      const pid = normalizeText(productId, 60);
      if (!pid) throw new Error('Product ID is required.');
      const rows = await repo.readRecords('Products');
      const target = rows.find((r) => String(r.product_id) === pid);
      if (!target) throw new Error('Product not found.');

      if (activeFlag) {
        const dup = findDuplicateProduct(target.name, rows, pid);
        if (dup) throw new Error(`Cannot restore: "${dup.name}" is already active.`);
      }

      await repo.updateRecordAtRow('Products', target._rowIndex, {
        product_id: pid,
        name: target.name,
        category: target.category,
        unit: target.unit,
        aliases: target.aliases,
        minimum_stock: target.minimum_stock,
        active: !!activeFlag,
        created_at: target.created_at,
        updated_at: nowIso()
      });

      return {
        status: 'OK',
        message: `${target.name}${activeFlag ? ' restored.' : ' archived.'}`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function consumeFromExpiryBatchesFefo(productId, amountToConsume) {
    if (amountToConsume <= 0) return;
    const rows = await repo.readRecords('ExpiryBatches');
    const activeBatches = rows
      .filter(
        (b) =>
          String(b.product_id) === productId &&
          String(b.status || 'active').toLowerCase() === 'active' &&
          (Number(b.quantity) || 0) > 0
      )
      .sort((a, b) => String(a.expiry_date).localeCompare(String(b.expiry_date)));

    let remaining = amountToConsume;
    for (const batch of activeBatches) {
      if (remaining <= 0) break;
      const bQty = Number(batch.quantity) || 0;
      const deduct = Math.min(bQty, remaining);
      const newBQty = Math.round((bQty - deduct) * 1000) / 1000;
      remaining = Math.round((remaining - deduct) * 1000) / 1000;

      await repo.updateRecordAtRow('ExpiryBatches', batch._rowIndex, {
        batch_id: batch.batch_id,
        product_id: batch.product_id,
        quantity: newBQty,
        unit: batch.unit,
        expiry_date: batch.expiry_date,
        status: newBQty <= 0 ? 'consumed' : 'active',
        created_at: batch.created_at
      });
    }
  }

  async function adjustStock(payload) {
    return withProcessLock(async () => {
      const productId = normalizeText(payload?.product_id, 60);
      const action = normalizeText(payload?.action, 20).toUpperCase();
      let note = normalizeText(payload?.note, 200);
      const source = normalizeText(payload?.source, 30) || 'manual';
      const confirmExceed = !!payload?.confirm_exceed;
      const expiryDate = payload?.expiry_date ? validateIsoDate(payload.expiry_date) : '';

      if (!productId) throw new Error('Product ID is required.');
      if (!['ADD', 'CONSUME', 'SET'].includes(action)) throw new Error('Invalid stock action.');

      const qty = validateQuantity(payload?.quantity, {
        allowZero: action === 'SET',
        fieldName: 'Quantity'
      });

      const products = await repo.readRecords('Products');
      const product = products.find((p) => String(p.product_id) === productId);
      if (!product || !parseSheetBool(product.active)) {
        throw new Error('Active product not found.');
      }

      const invRows = await repo.readRecords('Inventory');
      const invRow = invRows.find((r) => String(r.product_id) === productId);
      const beforeQty = invRow ? (Number(invRow.quantity) || 0) : 0;
      const unit = String(product.unit || (invRow ? invRow.unit : 'piece'));
      let afterQty = beforeQty;
      let txQty = qty;

      if (action === 'ADD') {
        afterQty = Math.round((beforeQty + qty) * 1000) / 1000;
      } else if (action === 'CONSUME') {
        if (qty > beforeQty) {
          if (!confirmExceed) {
            return {
              status: 'CONFIRM_EXCEED',
              requiresConfirmation: true,
              product_id: productId,
              product_name: String(product.name),
              available_quantity: beforeQty,
              requested_quantity: qty,
              unit,
              message: `Only ${beforeQty} ${unit} of ${product.name} is in stock (requested ${qty} ${unit}). Set remaining stock to 0?`
            };
          }
          txQty = beforeQty;
          afterQty = 0;
          note = `${note ? `${note} | ` : ''}Requested ${qty} ${unit}, clamped to available ${beforeQty}`;
        } else {
          afterQty = Math.round((beforeQty - qty) * 1000) / 1000;
        }
      } else if (action === 'SET') {
        afterQty = qty;
        txQty = Math.round(Math.abs(afterQty - beforeQty) * 1000) / 1000;
      }

      if (afterQty < 0) throw new Error('Stock cannot become negative.');

      const now = nowIso();
      if (invRow) {
        await repo.updateRecordAtRow('Inventory', invRow._rowIndex, {
          product_id: productId,
          quantity: afterQty,
          unit,
          updated_at: now
        });
      } else {
        await repo.appendRecord('Inventory', {
          product_id: productId,
          quantity: afterQty,
          unit,
          updated_at: now
        });
      }

      await repo.appendRecord('StockTransactions', {
        transaction_id: generateId('TXN'),
        product_id: productId,
        action,
        quantity: txQty,
        unit,
        before_quantity: beforeQty,
        after_quantity: afterQty,
        note,
        source,
        created_at: now
      });

      if (action === 'ADD' && expiryDate && txQty > 0) {
        await repo.appendRecord('ExpiryBatches', {
          batch_id: generateId('EXP'),
          product_id: productId,
          quantity: txQty,
          unit,
          expiry_date: expiryDate,
          status: 'active',
          created_at: now
        });
      } else if (action === 'CONSUME' && txQty > 0) {
        await consumeFromExpiryBatchesFefo(productId, txQty);
      }

      const actionWord = action === 'ADD' ? 'Added' : (action === 'CONSUME' ? 'Used' : 'Set');
      return {
        status: 'OK',
        product_id: productId,
        before_quantity: beforeQty,
        after_quantity: afterQty,
        unit,
        message: `${actionWord} ${product.name} (${afterQty} ${unit} left).`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function addExpiryBatch(payload) {
    return withProcessLock(async () => {
      const productId = normalizeText(payload?.product_id, 60);
      const expiryDate = validateIsoDate(payload?.expiry_date);
      const qty = validateQuantity(payload?.quantity, { allowZero: false, fieldName: 'Batch quantity' });
      const alsoAddStock = !!payload?.add_to_stock;

      const products = await repo.readRecords('Products');
      const product = products.find((p) => String(p.product_id) === productId && parseSheetBool(p.active));
      if (!product) throw new Error('Active product not found.');

      const unit = String(product.unit || 'piece');
      const now = nowIso();

      if (alsoAddStock) {
        const invRows = await repo.readRecords('Inventory');
        const invRow = invRows.find((r) => String(r.product_id) === productId);
        const beforeQty = invRow ? (Number(invRow.quantity) || 0) : 0;
        const afterQty = Math.round((beforeQty + qty) * 1000) / 1000;
        if (invRow) {
          await repo.updateRecordAtRow('Inventory', invRow._rowIndex, {
            product_id: productId,
            quantity: afterQty,
            unit,
            updated_at: now
          });
        } else {
          await repo.appendRecord('Inventory', {
            product_id: productId,
            quantity: afterQty,
            unit,
            updated_at: now
          });
        }
        await repo.appendRecord('StockTransactions', {
          transaction_id: generateId('TXN'),
          product_id: productId,
          action: 'ADD',
          quantity: qty,
          unit,
          before_quantity: beforeQty,
          after_quantity: afterQty,
          note: `Batch expiry ${expiryDate}`,
          source: 'expiry_batch',
          created_at: now
        });
      }

      await repo.appendRecord('ExpiryBatches', {
        batch_id: generateId('EXP'),
        product_id: productId,
        quantity: qty,
        unit,
        expiry_date: expiryDate,
        status: 'active',
        created_at: now
      });

      return {
        status: 'OK',
        message: `Expiry batch recorded for ${product.name}.`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function resolveExpiryBatch(batchId, status, deductFromStock) {
    return withProcessLock(async () => {
      const bid = normalizeText(batchId, 60);
      const nextStatus = normalizeText(status, 20).toLowerCase();
      if (!['consumed', 'discarded'].includes(nextStatus)) {
        throw new Error('Batch status must be consumed or discarded.');
      }

      const rows = await repo.readRecords('ExpiryBatches');
      const target = rows.find((r) => String(r.batch_id) === bid);
      if (!target) throw new Error('Expiry batch not found.');

      const batchQty = Number(target.quantity) || 0;
      await repo.updateRecordAtRow('ExpiryBatches', target._rowIndex, {
        batch_id: target.batch_id,
        product_id: target.product_id,
        quantity: 0,
        unit: target.unit,
        expiry_date: target.expiry_date,
        status: nextStatus,
        created_at: target.created_at
      });

      if (deductFromStock && batchQty > 0) {
        const invRows = await repo.readRecords('Inventory');
        const inv = invRows.find((r) => String(r.product_id) === String(target.product_id));
        if (inv) {
          const beforeQty = Number(inv.quantity) || 0;
          const deduct = Math.min(beforeQty, batchQty);
          const afterQty = Math.round((beforeQty - deduct) * 1000) / 1000;
          const now = nowIso();
          await repo.updateRecordAtRow('Inventory', inv._rowIndex, {
            product_id: target.product_id,
            quantity: afterQty,
            unit: inv.unit,
            updated_at: now
          });
          await repo.appendRecord('StockTransactions', {
            transaction_id: generateId('TXN'),
            product_id: target.product_id,
            action: 'CONSUME',
            quantity: deduct,
            unit: inv.unit,
            before_quantity: beforeQty,
            after_quantity: afterQty,
            note: `Batch ${nextStatus} (${target.expiry_date})`,
            source: 'expiry_batch',
            created_at: now
          });
        }
      }

      return {
        status: 'OK',
        message: `Batch marked as ${nextStatus}.`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function addShoppingItem(payload) {
    return withProcessLock(async () => {
      const productName = normalizeText(payload?.product_name, 100);
      if (!productName) throw new Error('Item name is required.');
      const quantity = validateQuantity(
        payload?.quantity !== undefined && payload?.quantity !== '' ? payload.quantity : 1,
        { allowZero: false, fieldName: 'Quantity' }
      );
      const unit = normalizeUnit(payload?.unit || 'packet');
      const mergeIfDuplicate = payload?.merge_duplicate !== false;

      const rows = await repo.readRecords('ShoppingList');
      const key = normalizeKey(productName);

      if (mergeIfDuplicate) {
        const match = rows.find(
          (r) =>
            String(r.status || 'pending').toLowerCase() === 'pending' &&
            normalizeKey(r.product_name) === key &&
            normalizeUnit(r.unit) === unit
        );
        if (match) {
          const combined = Math.round(((Number(match.quantity) || 0) + quantity) * 1000) / 1000;
          await repo.updateRecordAtRow('ShoppingList', match._rowIndex, {
            item_id: match.item_id,
            product_name: match.product_name,
            quantity: combined,
            unit,
            status: 'pending',
            added_at: match.added_at,
            completed_at: ''
          });
          return {
            status: 'OK',
            merged: true,
            message: `Updated ${match.product_name} on shopping list (${combined} ${unit}).`,
            state: await getAppStateSnapshot()
          };
        }
      }

      const itemId = generateId('SHP');
      await repo.appendRecord('ShoppingList', {
        item_id: itemId,
        product_name: productName,
        quantity,
        unit,
        status: 'pending',
        added_at: nowIso(),
        completed_at: ''
      });

      return {
        status: 'OK',
        merged: false,
        item_id: itemId,
        message: `${productName} added to shopping list.`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function updateShoppingItem(payload) {
    return withProcessLock(async () => {
      const itemId = normalizeText(payload?.item_id, 60);
      if (!itemId) throw new Error('Shopping item ID is required.');
      const rows = await repo.readRecords('ShoppingList');
      const target = rows.find((r) => String(r.item_id) === itemId);
      if (!target) throw new Error('Shopping item not found.');

      const nextName = payload?.product_name ? normalizeText(payload.product_name, 100) : String(target.product_name);
      const nextQty = payload?.quantity !== undefined ? validateQuantity(payload.quantity, { allowZero: false }) : Number(target.quantity);
      const nextUnit = payload?.unit ? normalizeUnit(payload.unit) : String(target.unit);

      await repo.updateRecordAtRow('ShoppingList', target._rowIndex, {
        item_id: target.item_id,
        product_name: nextName,
        quantity: nextQty,
        unit: nextUnit,
        status: target.status,
        added_at: target.added_at,
        completed_at: target.completed_at
      });

      return {
        status: 'OK',
        message: `Updated ${nextName}.`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function toggleShoppingItem(itemId, markBought, addToInventory) {
    return withProcessLock(async () => {
      const id = normalizeText(itemId, 60);
      if (!id) throw new Error('Shopping item ID is required.');
      const rows = await repo.readRecords('ShoppingList');
      const target = rows.find((r) => String(r.item_id) === id);
      if (!target) throw new Error('Shopping item not found.');

      const nextStatus = markBought ? 'bought' : 'pending';
      const now = nowIso();
      await repo.updateRecordAtRow('ShoppingList', target._rowIndex, {
        item_id: target.item_id,
        product_name: target.product_name,
        quantity: target.quantity,
        unit: target.unit,
        status: nextStatus,
        added_at: target.added_at,
        completed_at: markBought ? now : ''
      });

      let stockNote = '';
      if (markBought && addToInventory) {
        const allProducts = (await repo.readRecords('Products')).filter((p) => parseSheetBool(p.active));
        const match = matchProductInCatalog(target.product_name, allProducts);
        if (match.status === 'EXACT' && match.matchedProduct) {
          const prod = match.matchedProduct;
          const addQty = Number(target.quantity) || 1;
          const invRows = await repo.readRecords('Inventory');
          const invRow = invRows.find((r) => String(r.product_id) === String(prod.product_id));
          const beforeQty = invRow ? (Number(invRow.quantity) || 0) : 0;
          const afterQty = Math.round((beforeQty + addQty) * 1000) / 1000;
          if (invRow) {
            await repo.updateRecordAtRow('Inventory', invRow._rowIndex, {
              product_id: prod.product_id,
              quantity: afterQty,
              unit: prod.unit,
              updated_at: now
            });
          } else {
            await repo.appendRecord('Inventory', {
              product_id: prod.product_id,
              quantity: afterQty,
              unit: prod.unit,
              updated_at: now
            });
          }
          await repo.appendRecord('StockTransactions', {
            transaction_id: generateId('TXN'),
            product_id: prod.product_id,
            action: 'ADD',
            quantity: addQty,
            unit: prod.unit,
            before_quantity: beforeQty,
            after_quantity: afterQty,
            note: 'Bought from shopping list',
            source: 'shopping_list',
            created_at: now
          });
          stockNote = ` & added to ${prod.name} stock`;
        }
      }

      return {
        status: 'OK',
        message: `${markBought ? 'Marked ' : 'Moved '}${target.product_name}${markBought ? ` bought${stockNote}` : ' back to pending'}.`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function mergeDuplicateShoppingItems(itemId) {
    return withProcessLock(async () => {
      const id = normalizeText(itemId, 60);
      const rows = await repo.readRecords('ShoppingList');
      const primary = rows.find((r) => String(r.item_id) === id);
      if (!primary) throw new Error('Shopping item not found.');

      const key = normalizeKey(primary.product_name);
      let totalQty = Number(primary.quantity) || 0;
      const toDeleteRows = [];

      for (const r of rows) {
        if (
          String(r.item_id) !== id &&
          String(r.status || 'pending').toLowerCase() === 'pending' &&
          normalizeKey(r.product_name) === key
        ) {
          totalQty = Math.round((totalQty + (Number(r.quantity) || 0)) * 1000) / 1000;
          toDeleteRows.push(r._rowIndex);
        }
      }

      if (toDeleteRows.length === 0) {
        return { status: 'OK', message: 'No duplicates to merge.', state: await getAppStateSnapshot() };
      }

      await repo.updateRecordAtRow('ShoppingList', primary._rowIndex, {
        item_id: primary.item_id,
        product_name: primary.product_name,
        quantity: totalQty,
        unit: primary.unit,
        status: 'pending',
        added_at: primary.added_at,
        completed_at: ''
      });

      await repo.deleteRows('ShoppingList', toDeleteRows);

      return {
        status: 'OK',
        message: `Merged ${toDeleteRows.length + 1} entries for ${primary.product_name}.`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function deleteShoppingItem(itemId) {
    return withProcessLock(async () => {
      const id = normalizeText(itemId, 60);
      const rows = await repo.readRecords('ShoppingList');
      const target = rows.find((r) => String(r.item_id) === id);
      if (!target) throw new Error('Shopping item not found.');
      await repo.deleteRows('ShoppingList', [target._rowIndex]);
      return {
        status: 'OK',
        message: `Removed ${target.product_name} from shopping list.`,
        state: await getAppStateSnapshot()
      };
    });
  }

  async function clearBoughtShoppingItems() {
    return withProcessLock(async () => {
      const rows = await repo.readRecords('ShoppingList');
      const toDelete = rows
        .filter((r) => String(r.status || '').toLowerCase() === 'bought')
        .map((r) => r._rowIndex);
      if (toDelete.length) {
        await repo.deleteRows('ShoppingList', toDelete);
      }
      return {
        status: 'OK',
        message: toDelete.length ? `Cleared ${toDelete.length} bought items.` : 'No bought items to clear.',
        state: await getAppStateSnapshot()
      };
    });
  }

  async function addLowStockToShoppingList() {
    return withProcessLock(async () => {
      const state = await getAppStateSnapshot();
      const pendingKeys = new Set(
        state.shoppingList.filter((s) => s.status === 'pending').map((s) => normalizeKey(s.product_name))
      );

      const toAppend = [];
      const now = nowIso();
      for (const prod of state.products) {
        if (!prod.active) continue;
        if (prod.stock_status !== 'LOW' && prod.stock_status !== 'KHATAM') continue;
        const k = normalizeKey(prod.name);
        if (pendingKeys.has(k)) continue;

        const suggestedQty = Math.max(1, Math.ceil((prod.minimum_stock || 1) - prod.quantity + 1));
        toAppend.push({
          item_id: generateId('SHP'),
          product_name: prod.name,
          quantity: suggestedQty,
          unit: prod.unit,
          status: 'pending',
          added_at: now,
          completed_at: ''
        });
        pendingKeys.add(k);
      }

      if (toAppend.length) {
        await repo.appendRecords('ShoppingList', toAppend);
      }

      return {
        status: 'OK',
        addedCount: toAppend.length,
        message: toAppend.length ? `Added ${toAppend.length} low-stock items to shopping list.` : 'All low-stock items are already on your list.',
        state: await getAppStateSnapshot()
      };
    });
  }

  async function updateAppSettings(updates) {
    return withProcessLock(async () => {
      const rows = await repo.readRecords('Settings');
      const rowByKey = {};
      for (const r of rows) rowByKey[String(r.key)] = r;

      for (const [k, rawVal] of Object.entries(updates || {})) {
        if (!GHAR_CONSTANTS.ALLOWED_SETTINGS_KEYS.includes(k)) continue;
        let val = normalizeText(rawVal, 80);
        if (k === 'expiring_soon_days') {
          const days = parseInt(val, 10);
          val = String(Number.isFinite(days) && days >= 1 && days <= 90 ? days : 7);
        } else if (k === 'default_language') {
          val = ['hinglish', 'english', 'hindi'].includes(val.toLowerCase()) ? val.toLowerCase() : 'hinglish';
        } else if (k === 'theme_mode') {
          val = val === 'dark' ? 'dark' : 'light';
        }

        if (rowByKey[k]) {
          await repo.updateRecordAtRow('Settings', rowByKey[k]._rowIndex, { key: k, value: val });
        } else {
          await repo.appendRecord('Settings', { key: k, value: val });
        }
      }

      return {
        status: 'OK',
        message: 'Settings saved.',
        state: await getAppStateSnapshot()
      };
    });
  }

  async function seedSampleHouseholdData() {
    return withProcessLock(async () => {
      await repo.setupSheets();
      const existing = await repo.readRecords('Products');
      if (existing.length > 0) {
        return {
          status: 'SKIPPED',
          message: 'Your household already has products. Sample data was not added.',
          state: await getAppStateSnapshot()
        };
      }

      const now = nowIso();
      const samples = [
        { name: 'Atta (Aashirvaad)', category: 'Kitchen and Groceries', unit: 'kg', aliases: 'atta, aata, wheat flour, आटा', min: 2, qty: 10 },
        { name: 'Rice (Basmati)', category: 'Kitchen and Groceries', unit: 'kg', aliases: 'rice, chawal, basmati, चावल', min: 2, qty: 0 },
        { name: 'Sugar', category: 'Kitchen and Groceries', unit: 'kg', aliases: 'sugar, cheeni, chini, चीनी', min: 1, qty: 1 },
        { name: 'Mustard Oil', category: 'Kitchen and Groceries', unit: 'bottle', aliases: 'oil, cooking oil, mustard oil, tel, तेल', min: 1, qty: 2 },
        { name: 'Tea Leaves (Tata Tea)', category: 'Kitchen and Groceries', unit: 'packet', aliases: 'tea, chai, chai patti, चाय', min: 1, qty: 2 },
        { name: 'Good Day Biscuits', category: 'Snacks and Beverages', unit: 'packet', aliases: 'good day, biscuit, biscuits, बिस्कुट', min: 2, qty: 1 },
        { name: 'Parle-G', category: 'Snacks and Beverages', unit: 'packet', aliases: 'parle g, parle-g, biscuit, पार्ले-जी', min: 2, qty: 3 },
        { name: 'Amul Taaza Milk', category: 'Dairy and Fridge', unit: 'packet', aliases: 'milk, doodh, dudh, amul milk, दूध', min: 2, qty: 1, expDays: 1 },
        { name: 'Eggs', category: 'Dairy and Fridge', unit: 'piece', aliases: 'egg, eggs, anda, ande, अंडे', min: 6, qty: 12, expDays: 10 },
        { name: 'Vim Bar', category: 'Cleaning', unit: 'piece', aliases: 'vim, vim bar, dishwash, bartan soap', min: 1, qty: 2 },
        { name: 'Surf Excel', category: 'Cleaning', unit: 'packet', aliases: 'surf, surf excel, detergent, washing powder', min: 1, qty: 1 },
        { name: 'Crocin (Paracetamol)', category: 'Medicine and First Aid', unit: 'pack', aliases: 'crocin, paracetamol, fever tablet, dawai', min: 1, qty: 2, expDays: 180 }
      ];

      const prodRows = [];
      const invRows = [];
      const txRows = [];
      const expRows = [];

      for (const s of samples) {
        const pid = generateId('PRD');
        prodRows.push({
          product_id: pid,
          name: s.name,
          category: s.category,
          unit: s.unit,
          aliases: s.aliases,
          minimum_stock: s.min,
          active: true,
          created_at: now,
          updated_at: now
        });
        invRows.push({
          product_id: pid,
          quantity: s.qty,
          unit: s.unit,
          updated_at: now
        });
        if (s.qty > 0) {
          txRows.push({
            transaction_id: generateId('TXN'),
            product_id: pid,
            action: 'ADD',
            quantity: s.qty,
            unit: s.unit,
            before_quantity: 0,
            after_quantity: s.qty,
            note: 'Starter household setup',
            source: 'seed',
            created_at: now
          });
        }
        if (s.expDays && s.qty > 0) {
          expRows.push({
            batch_id: generateId('EXP'),
            product_id: pid,
            quantity: s.qty,
            unit: s.unit,
            expiry_date: getDateIsoOffset(s.expDays),
            status: 'active',
            created_at: now
          });
        }
      }

      await repo.appendRecords('Products', prodRows);
      await repo.appendRecords('Inventory', invRows);
      if (txRows.length) await repo.appendRecords('StockTransactions', txRows);
      if (expRows.length) await repo.appendRecords('ExpiryBatches', expRows);
      await repo.appendRecords('ShoppingList', [
        {
          item_id: generateId('SHP'),
          product_name: 'Rice (Basmati)',
          quantity: 5,
          unit: 'kg',
          status: 'pending',
          added_at: now,
          completed_at: ''
        },
        {
          item_id: generateId('SHP'),
          product_name: 'Amul Taaza Milk',
          quantity: 2,
          unit: 'packet',
          status: 'pending',
          added_at: now,
          completed_at: ''
        }
      ]);

      return {
        status: 'OK',
        message: 'Added 12 starter household items.',
        state: await getAppStateSnapshot()
      };
    });
  }

  return {
    getAppStateSnapshot,
    setupSheets: () => withProcessLock(() => repo.setupSheets()),
    createProduct,
    bulkCreateProducts,
    updateProduct,
    setProductActive,
    adjustStock,
    addExpiryBatch,
    resolveExpiryBatch,
    addShoppingItem,
    updateShoppingItem,
    toggleShoppingItem,
    mergeDuplicateShoppingItems,
    deleteShoppingItem,
    clearBoughtShoppingItems,
    addLowStockToShoppingList,
    updateAppSettings,
    seedSampleHouseholdData
  };
}
