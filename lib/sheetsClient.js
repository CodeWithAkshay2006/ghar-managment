import crypto from 'node:crypto';
import { getServerConfig, sanitizeForSheet, GHAR_CONSTANTS } from './security.js';

export const SHEET_SCHEMAS = {
  Products: [
    'product_id',
    'name',
    'category',
    'unit',
    'aliases',
    'minimum_stock',
    'active',
    'created_at',
    'updated_at'
  ],
  Inventory: [
    'product_id',
    'quantity',
    'unit',
    'updated_at'
  ],
  StockTransactions: [
    'transaction_id',
    'product_id',
    'action',
    'quantity',
    'unit',
    'before_quantity',
    'after_quantity',
    'note',
    'source',
    'created_at'
  ],
  ShoppingList: [
    'item_id',
    'product_name',
    'quantity',
    'unit',
    'status',
    'added_at',
    'completed_at'
  ],
  ExpiryBatches: [
    'batch_id',
    'product_id',
    'quantity',
    'unit',
    'expiry_date',
    'status',
    'created_at'
  ],
  Settings: [
    'key',
    'value'
  ]
};

export const DEFAULT_APP_SETTINGS = {
  household_name: 'My Home',
  owner_name: 'Owner',
  default_language: 'hinglish',
  expiring_soon_days: '7',
  theme_mode: 'light'
};

let cachedToken = { accessToken: '', expiresAtMs: 0, email: '' };

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Mints a Google OAuth2 access token using a Service Account JWT signed with Node crypto.
 * Zero external SDK dependencies.
 */
async function getAccessToken(cfg, fetchImpl = fetch) {
  const now = Date.now();
  if (cachedToken.accessToken && cachedToken.email === cfg.serviceEmail && now < cachedToken.expiresAtMs - 60000) {
    return cachedToken.accessToken;
  }

  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: cfg.serviceEmail,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp
    })
  );

  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = base64UrlEncode(signer.sign(cfg.privateKey));
  const assertion = `${unsigned}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion
  });

  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });

  const json = await res.json();
  if (!res.ok || !json.access_token) {
    throw new Error(`Google Sheets auth failed: ${json.error_description || json.error || res.status}`);
  }

  cachedToken = {
    accessToken: json.access_token,
    expiresAtMs: now + (Number(json.expires_in || 3600) * 1000),
    email: cfg.serviceEmail
  };
  return cachedToken.accessToken;
}

/**
 * Creates a Google Sheets API v4 repository client.
 * Accepts optional `fetchImpl` & `env` for deterministic unit testing.
 */
export function createSheetsRepo({ env = process.env, fetchImpl = fetch } = {}) {
  const cfg = getServerConfig(env);
  const baseUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cfg.spreadsheetId)}`;

  async function request(pathSuffix, options = {}) {
    const token = await getAccessToken(cfg, fetchImpl);
    const res = await fetchImpl(`${baseUrl}${pathSuffix}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    const text = await res.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = {};
    }
    if (!res.ok) {
      const msg = json?.error?.message || `Google Sheets API error (HTTP ${res.status})`;
      throw new Error(msg);
    }
    return json;
  }

  function recordToRow(headers, record) {
    return headers.map((h) => sanitizeForSheet(record[h]));
  }

  async function getSpreadsheetMetadata() {
    return request('?fields=sheets.properties');
  }

  async function readRecords(tabName) {
    const headers = SHEET_SCHEMAS[tabName];
    const range = encodeURIComponent(`${tabName}!A1:Z`);
    const data = await request(`/values/${range}`);
    const values = Array.isArray(data.values) ? data.values : [];
    if (values.length <= 1) return [];

    const records = [];
    for (let r = 1; r < values.length; r++) {
      const row = values[r] || [];
      const isBlank = row.every((v) => v === '' || v === null || v === undefined);
      if (isBlank) continue;

      const obj = { _rowIndex: r + 1 };
      for (let c = 0; c < headers.length; c++) {
        obj[headers[c]] = row[c] !== undefined ? row[c] : '';
      }
      records.push(obj);
    }
    return records;
  }

  async function readAllTabs(tabNames) {
    const rangesQuery = tabNames
      .map((name) => `ranges=${encodeURIComponent(`${name}!A1:Z`)}`)
      .join('&');
    const data = await request(`/values:batchGet?${rangesQuery}`);
    const valueRanges = Array.isArray(data.valueRanges) ? data.valueRanges : [];
    const result = {};

    for (let i = 0; i < tabNames.length; i++) {
      const tabName = tabNames[i];
      const headers = SHEET_SCHEMAS[tabName];
      const values = valueRanges[i]?.values || [];
      const records = [];
      for (let r = 1; r < values.length; r++) {
        const row = values[r] || [];
        if (row.every((v) => v === '' || v === null || v === undefined)) continue;
        const obj = { _rowIndex: r + 1 };
        for (let c = 0; c < headers.length; c++) {
          obj[headers[c]] = row[c] !== undefined ? row[c] : '';
        }
        records.push(obj);
      }
      result[tabName] = records;
    }
    return result;
  }

  async function appendRecord(tabName, record) {
    const headers = SHEET_SCHEMAS[tabName];
    const row = recordToRow(headers, record);
    const range = encodeURIComponent(`${tabName}!A1`);
    await request(`/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      body: JSON.stringify({ values: [row] })
    });
  }

  async function appendRecords(tabName, records) {
    if (!records.length) return;
    const headers = SHEET_SCHEMAS[tabName];
    const rows = records.map((rec) => recordToRow(headers, rec));
    const range = encodeURIComponent(`${tabName}!A1`);
    await request(`/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      body: JSON.stringify({ values: rows })
    });
  }

  async function updateRecordAtRow(tabName, rowIndex, record) {
    const headers = SHEET_SCHEMAS[tabName];
    const row = recordToRow(headers, record);
    const endCol = String.fromCharCode(64 + headers.length);
    const range = encodeURIComponent(`${tabName}!A${rowIndex}:${endCol}${rowIndex}`);
    await request(`/values/${range}?valueInputOption=RAW`, {
      method: 'PUT',
      body: JSON.stringify({ values: [row] })
    });
  }

  async function deleteRows(tabName, rowIndices) {
    if (!rowIndices || !rowIndices.length) return;
    const meta = await getSpreadsheetMetadata();
    const sheetMeta = (meta.sheets || []).find((s) => s.properties?.title === tabName);
    if (!sheetMeta) return;
    const sheetId = sheetMeta.properties.sheetId;

    // Sort descending so row indices don't shift while deleting
    const sorted = [...rowIndices].filter((idx) => idx >= 2).sort((a, b) => b - a);
    if (!sorted.length) return;

    const requests = sorted.map((rowIndex) => ({
      deleteDimension: {
        range: {
          sheetId,
          dimension: 'ROWS',
          startIndex: rowIndex - 1,
          endIndex: rowIndex
        }
      }
    }));

    await request(':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({ requests })
    });
  }

  /**
   * Idempotent setupSheets(): creates missing tabs & header rows without erasing existing data.
   */
  async function setupSheets() {
    const meta = await getSpreadsheetMetadata();
    const existingByTitle = {};
    for (const s of meta.sheets || []) {
      if (s.properties?.title) {
        existingByTitle[s.properties.title] = s.properties;
      }
    }

    const tabNames = Object.keys(SHEET_SCHEMAS);
    const createdTabs = [];
    const existingTabs = [];
    const addRequests = [];

    for (const tabName of tabNames) {
      if (!existingByTitle[tabName]) {
        createdTabs.push(tabName);
        addRequests.push({
          addSheet: {
            properties: {
              title: tabName,
              gridProperties: { frozenRowCount: 1 }
            }
          }
        });
      } else {
        existingTabs.push(tabName);
      }
    }

    if (addRequests.length > 0) {
      await request(':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ requests: addRequests })
      });
    }

    // Ensure headers exist on newly created or empty tabs
    for (const tabName of tabNames) {
      const headers = SHEET_SCHEMAS[tabName];
      const endCol = String.fromCharCode(64 + headers.length);
      const headerRange = encodeURIComponent(`${tabName}!A1:${endCol}1`);
      const existingHeader = await request(`/values/${headerRange}`);
      const firstRow = existingHeader.values?.[0] || [];
      if (firstRow.length === 0) {
        await request(`/values/${headerRange}?valueInputOption=RAW`, {
          method: 'PUT',
          body: JSON.stringify({ values: [headers] })
        });
      }
    }

    // Seed default Settings keys if missing
    const existingSettings = await readRecords('Settings');
    const existingMap = new Set(existingSettings.map((r) => String(r.key)));
    const toAppend = [];
    for (const key of Object.keys(DEFAULT_APP_SETTINGS)) {
      if (!existingMap.has(key)) {
        toAppend.push({ key, value: DEFAULT_APP_SETTINGS[key] });
      }
    }
    if (toAppend.length) {
      await appendRecords('Settings', toAppend);
    }

    return { createdTabs, existingTabs };
  }

  async function readAppSettings() {
    const rows = await readRecords('Settings');
    const result = { ...DEFAULT_APP_SETTINGS };
    for (const r of rows) {
      const k = String(r.key || '');
      if (GHAR_CONSTANTS.ALLOWED_SETTINGS_KEYS.includes(k)) {
        result[k] = String(r.value !== undefined ? r.value : '');
      }
    }
    return result;
  }

  return {
    cfg,
    setupSheets,
    readRecords,
    readAllTabs,
    appendRecord,
    appendRecords,
    updateRecordAtRow,
    deleteRows,
    readAppSettings
  };
}
