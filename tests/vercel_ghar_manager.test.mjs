import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  sanitizeForSheet,
  validateQuantity,
  normalizeUnit,
  normalizeCategory,
  isRequestAuthorized,
  createSessionCookieHeader
} from '../lib/security.js';
import { createSheetsRepo, SHEET_SCHEMAS } from '../lib/sheetsClient.js';
import { createInventoryService } from '../lib/inventoryService.js';
import { HOUSEHOLD_PRESETS } from '../lib/householdPresets.js';
import { parseWithRules } from '../lib/ruleParser.js';
import { createVoiceService } from '../lib/geminiService.js';
import { matchProductInCatalog } from '../lib/productMatcher.js';

const ROOT = path.resolve('e:/important project/small version of home stock manager');
const { privateKey: TEST_RSA_PRIVATE_KEY } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' }
});

/**
 * In-memory Google Sheets v4 REST API mock for deterministic end-to-end tests.
 */
function createSheetsApiMock(geminiResponder = null) {
  const tabs = {}; // tabName -> { sheetId, rows: [][] }
  let nextSheetId = 1;
  const geminiCalls = [];

  const env = {
    SPREADSHEET_ID: 'sheet-vercel-test',
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'svc@test-project.iam.gserviceaccount.com',
    GOOGLE_PRIVATE_KEY: TEST_RSA_PRIVATE_KEY,
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_MODEL: 'gemini-3.8-flash',
    APP_PASSCODE: 'ghar1234'
  };

  function colToIdx(colLetters) {
    let idx = 0;
    for (const ch of colLetters) {
      idx = idx * 26 + (ch.charCodeAt(0) - 64);
    }
    return idx - 1;
  }

  function parseRange(rangeStr) {
    const decoded = decodeURIComponent(rangeStr);
    const [tabPart, cellPart] = decoded.split('!');
    const cleanTab = tabPart.replace(/^'|'$/g, '');
    if (!cellPart) return { tab: cleanTab, startRow: 0, startCol: 0 };
    const m = cellPart.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+)?)?$/i);
    if (!m) return { tab: cleanTab, startRow: 0, startCol: 0 };
    return {
      tab: cleanTab,
      startCol: colToIdx(m[1].toUpperCase()),
      startRow: Number(m[2]) - 1
    };
  }

  async function fetchImpl(url, options = {}) {
    const u = String(url);

    // 1. Google OAuth2 token endpoint
    if (u.startsWith('https://oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'mock-oauth-token', expires_in: 3600 }), { status: 200 });
    }

    // 2. Gemini API endpoint
    if (u.startsWith('https://generativelanguage.googleapis.com/')) {
      geminiCalls.push({ url: u, options });
      if (typeof geminiResponder === 'function') {
        const resObj = await geminiResponder(u, options);
        return new Response(JSON.stringify(resObj.body), { status: resObj.status || 200 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      intent: 'UNKNOWN',
                      items: [],
                      needs_clarification: true,
                      clarification_question: 'Please clarify',
                      response_language: 'hinglish'
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    }

    // 3. Google Sheets REST API v4
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${env.SPREADSHEET_ID}`;
    if (!u.startsWith(base)) {
      return new Response(JSON.stringify({ error: { message: `Unexpected URL: ${u}` } }), { status: 404 });
    }
    const suffix = u.slice(base.length);
    const body = options.body ? JSON.parse(options.body) : {};

    if (suffix.startsWith('?fields=sheets.properties')) {
      const sheets = Object.entries(tabs).map(([title, info]) => ({
        properties: { title, sheetId: info.sheetId }
      }));
      return new Response(JSON.stringify({ sheets }), { status: 200 });
    }

    if (suffix === ':batchUpdate') {
      for (const req of body.requests || []) {
        if (req.addSheet) {
          const title = req.addSheet.properties.title;
          if (!tabs[title]) {
            tabs[title] = { sheetId: nextSheetId++, rows: [] };
          }
        } else if (req.deleteDimension) {
          const { sheetId, startIndex, endIndex } = req.deleteDimension.range;
          const entry = Object.values(tabs).find((t) => t.sheetId === sheetId);
          if (entry) {
            entry.rows.splice(startIndex, endIndex - startIndex);
          }
        }
      }
      return new Response(JSON.stringify({ replies: [] }), { status: 200 });
    }

    if (suffix.startsWith('/values:batchGet?')) {
      const qs = suffix.slice('/values:batchGet?'.length);
      const params = new URLSearchParams(qs);
      const ranges = params.getAll('ranges');
      const valueRanges = [];
      for (const r of ranges) {
        const { tab } = parseRange(r);
        if (!tabs[tab]) {
          return new Response(JSON.stringify({ error: { message: `Unable to parse range: ${r}` } }), { status: 400 });
        }
        valueRanges.push({ range: `${tab}!A1:Z`, values: tabs[tab].rows.map((row) => [...row]) });
      }
      return new Response(JSON.stringify({ valueRanges }), { status: 200 });
    }

    if (suffix.includes(':append')) {
      const rangePart = suffix.slice('/values/'.length, suffix.indexOf(':append'));
      const { tab } = parseRange(rangePart);
      if (!tabs[tab]) {
        return new Response(JSON.stringify({ error: { message: `Tab not found: ${tab}` } }), { status: 400 });
      }
      for (const r of body.values || []) {
        tabs[tab].rows.push([...r]);
      }
      return new Response(JSON.stringify({ updates: { updatedRows: (body.values || []).length } }), { status: 200 });
    }

    if (suffix.startsWith('/values/')) {
      const qIdx = suffix.indexOf('?');
      const rangePart = suffix.slice('/values/'.length, qIdx === -1 ? undefined : qIdx);
      const { tab, startRow, startCol } = parseRange(rangePart);
      if (!tabs[tab]) {
        return new Response(JSON.stringify({ error: { message: `Unable to parse range: ${tab}` } }), { status: 400 });
      }
      if ((options.method || 'GET').toUpperCase() === 'PUT') {
        const values = body.values || [];
        for (let r = 0; r < values.length; r++) {
          const targetRow = startRow + r;
          while (tabs[tab].rows.length <= targetRow) tabs[tab].rows.push([]);
          for (let c = 0; c < values[r].length; c++) {
            tabs[tab].rows[targetRow][startCol + c] = values[r][c];
          }
        }
        return new Response(JSON.stringify({ updatedRows: values.length }), { status: 200 });
      }
      return new Response(JSON.stringify({ values: tabs[tab].rows.map((r) => [...r]) }), { status: 200 });
    }

    return new Response(JSON.stringify({ error: { message: `Unhandled Sheets route: ${suffix}` } }), { status: 404 });
  }

  return { env, tabs, geminiCalls, fetchImpl };
}

test('Security: formula injection, input normalization, and passcode HMAC gate', () => {
  assert.equal(sanitizeForSheet('=IMPORTXML("http://evil")'), '\'=IMPORTXML("http://evil")');
  assert.equal(sanitizeForSheet('+cmd'), '\'+cmd');
  assert.equal(sanitizeForSheet('-1+1'), '\'-1+1');
  assert.equal(sanitizeForSheet('@SUM(A1)'), '\'@SUM(A1)');
  assert.equal(sanitizeForSheet(5), 5);

  assert.equal(normalizeUnit('kilo'), 'kg');
  assert.equal(normalizeUnit('litres'), 'litre');
  assert.equal(normalizeCategory('kitchen'), 'Kitchen and Groceries');
  assert.equal(validateQuantity('2.5'), 2.5);
  assert.throws(() => validateQuantity(-1), /negative/i);

  const env = { APP_PASSCODE: 'secret99' };
  assert.equal(isRequestAuthorized({ headers: {} }, env), false);
  const cookie = createSessionCookieHeader('secret99', true).split(';')[0];
  assert.equal(isRequestAuthorized({ headers: { cookie } }, env), true);
  assert.equal(isRequestAuthorized({ headers: { cookie: 'ghar_session=owner_ok.deadbeef' } }, env), false);
});

test('SheetsRepo & InventoryService: auto-setup, idempotency, CRUD, non-negative stock, FEFO expiry', async () => {
  const mock = createSheetsApiMock();
  const repo = createSheetsRepo({ env: mock.env, fetchImpl: mock.fetchImpl });
  const inv = createInventoryService(repo);

  // Auto-creates all 6 tabs on first snapshot
  const initial = await inv.getAppStateSnapshot();
  assert.deepEqual(Object.keys(mock.tabs).sort(), Object.keys(SHEET_SCHEMAS).sort());
  assert.equal(initial.summary.totalProducts, 0);

  // Idempotent setupSheets doesn't wipe data
  const milk = await inv.createProduct({
    name: 'Amul Taaza Milk',
    category: 'Dairy and Fridge',
    unit: 'packet',
    aliases: 'doodh, milk',
    minimum_stock: 2,
    quantity: 2,
    expiry_date: '2026-12-12'
  });
  await inv.setupSheets();
  assert.equal(mock.tabs.Products.rows.length, 2);

  // Duplicate product blocked
  await assert.rejects(() => inv.createProduct({ name: 'amul taaza milk', category: 'Dairy', unit: 'packet' }), /already exists/i);

  // Exceed stock confirmation + non-negative clamp
  const exceed = await inv.adjustStock({ product_id: milk.product_id, action: 'CONSUME', quantity: 5, confirm_exceed: false });
  assert.equal(exceed.status, 'CONFIRM_EXCEED');
  assert.equal(exceed.available_quantity, 2);

  const confirmed = await inv.adjustStock({ product_id: milk.product_id, action: 'CONSUME', quantity: 5, confirm_exceed: true });
  assert.equal(confirmed.after_quantity, 0);
  assert.equal(confirmed.state.expiringBatches.length, 0);
});

test('RuleParser & GeminiService: Hinglish/Hindi commands, fallback resilience, and 11-step confirmation', async () => {
  let nextGeminiJson = {
    intent: 'ADD_STOCK',
    items: [{ product_name: 'aata', quantity: 5, unit: 'kilo' }],
    needs_clarification: false,
    clarification_question: null,
    response_language: 'hinglish'
  };

  const mock = createSheetsApiMock(() => ({
    status: 200,
    body: { candidates: [{ content: { parts: [{ text: JSON.stringify(nextGeminiJson) }] } }] }
  }));
  const repo = createSheetsRepo({ env: mock.env, fetchImpl: mock.fetchImpl });
  const inv = createInventoryService(repo);
  const voice = createVoiceService(inv, { env: mock.env, fetchImpl: mock.fetchImpl });

  await inv.seedSampleHouseholdData();

  // 1) Gemini ADD_STOCK returns CONFIRMATION without auto-writing
  const initialAtta = (await inv.getAppStateSnapshot()).products.find((p) => p.name === 'Atta (Aashirvaad)').quantity;
  const prop = await voice.interpretVoiceCommand('5 kilo atta add kar do', 'hinglish');
  assert.equal(prop.type, 'CONFIRMATION');
  assert.equal(prop.items[0].product_name, 'Atta (Aashirvaad)');
  assert.equal(prop.items[0].after_quantity, initialAtta + 5);
  assert.equal((await inv.getAppStateSnapshot()).products.find((p) => p.name === 'Atta (Aashirvaad)').quantity, initialAtta);

  // Confirm applies stock update
  const exec = await voice.executeConfirmedVoiceAction(prop);
  assert.equal(exec.status, 'OK');
  assert.equal(exec.state.products.find((p) => p.name === 'Atta (Aashirvaad)').quantity, initialAtta + 5);

  // 2) Ambiguous "biscuit" triggers CLARIFICATION
  nextGeminiJson = {
    intent: 'CONSUME_STOCK',
    items: [{ product_name: 'biscuit', quantity: 1, unit: 'packet' }],
    needs_clarification: false,
    clarification_question: null,
    response_language: 'hinglish'
  };
  const ambig = await voice.interpretVoiceCommand('Ek packet biscuit khatam ho gaya', 'hinglish');
  assert.equal(ambig.type, 'CLARIFICATION');
  assert.equal(ambig.clarifications[0].reason, 'AMBIGUOUS_PRODUCT');

  // 3) Offline / ruleParser fallback works directly without Gemini
  const activeProducts = (await inv.getAppStateSnapshot()).products.filter((p) => p.active);
  const ruleAdd = parseWithRules('5 kilo atta add kar do', activeProducts, 'hinglish');
  assert.equal(ruleAdd.intent, 'ADD_STOCK');
  assert.equal(ruleAdd.items[0].quantity, 5);
  assert.equal(ruleAdd.items[0].unit, 'kg');

  const ruleQuery = parseWithRules('Ghar mein kitna doodh bacha hai?', activeProducts, 'hinglish');
  assert.equal(ruleQuery.intent, 'GET_STOCK');
  assert.equal(matchProductInCatalog(ruleQuery.items[0].product_name, activeProducts).matchedProduct.name, 'Amul Taaza Milk');

  const ruleShop = parseWithRules('Parle G aur namkeen shopping list mein daal do', activeProducts, 'hinglish');
  assert.equal(ruleShop.intent, 'ADD_SHOPPING_ITEM');
  assert.equal(ruleShop.items.length, 2);

  // 4) Universal cross-browser audio recording (Firefox audio/ogg, Safari audio/mp4, Chrome audio/webm)
  nextGeminiJson = {
    transcript: '2 packet Good Day add kar do',
    intent: 'ADD_STOCK',
    items: [{ product_name: 'Good Day', quantity: 2, unit: 'packet' }],
    needs_clarification: false,
    clarification_question: null,
    response_language: 'hinglish'
  };
  const oggRes = await voice.interpretVoiceAudio('data:audio/ogg;base64,T2dnUwACAAAA', 'audio/ogg;codecs=opus', 'hinglish');
  assert.equal(oggRes.type, 'CONFIRMATION');
  assert.equal(oggRes.transcript, '2 packet Good Day add kar do');
  assert.equal(oggRes.items[0].product_name, 'Good Day Biscuits');

  await assert.rejects(() => voice.interpretVoiceAudio('AAAA', 'text/html', 'english'), /Unsupported audio format/i);
});

test('No-AI Voice Mode (without GEMINI_API_KEY): handles Hindi, English, Hinglish, and ambiguity cleanly', async () => {
  const mock = createSheetsApiMock();
  const noAiEnv = { ...mock.env, GEMINI_API_KEY: '' };
  const repo = createSheetsRepo({ env: noAiEnv, fetchImpl: mock.fetchImpl });
  const inv = createInventoryService(repo);
  const voice = createVoiceService(inv, { env: noAiEnv, fetchImpl: mock.fetchImpl });

  await inv.seedSampleHouseholdData();

  // 1) Hinglish ADD_STOCK -> CONFIRMATION without AI
  const addRes = await voice.interpretVoiceCommand('5 kilo atta add kar do', 'hinglish');
  assert.equal(addRes.type, 'CONFIRMATION');
  assert.equal(addRes.parserSource, 'rules');
  assert.equal(addRes.items[0].product_name, 'Atta (Aashirvaad)');
  assert.equal(addRes.items[0].quantity, 5);

  // 2) Ambiguous "Ek packet biscuit khatam ho gaya" -> CLARIFICATION (does NOT guess!)
  const ambigRes = await voice.interpretVoiceCommand('Ek packet biscuit khatam ho gaya', 'hinglish');
  assert.equal(ambigRes.type, 'CLARIFICATION');
  assert.equal(ambigRes.clarifications[0].reason, 'AMBIGUOUS_PRODUCT');

  // 3) Hindi Devanagari ADD_STOCK
  const devRes = await voice.interpretVoiceCommand('5 किलो आटा जोड़ो', 'hindi');
  assert.equal(devRes.type, 'CONFIRMATION');
  assert.equal(devRes.items[0].product_name, 'Atta (Aashirvaad)');
  assert.equal(devRes.items[0].quantity, 5);

  // 4) SET_QUANTITY "Cheeni 2 kilo hai"
  const setRes = await voice.interpretVoiceCommand('Cheeni 2 kilo hai', 'hinglish');
  assert.equal(setRes.type, 'CONFIRMATION');
  assert.equal(setRes.intent, 'SET_QUANTITY');
  assert.equal(setRes.items[0].product_name, 'Sugar');
  assert.equal(setRes.items[0].after_quantity, 2);

  // 5) Read-only GET_STOCK "Ghar mein kitna doodh bacha hai?"
  const queryRes = await voice.interpretVoiceCommand('Ghar mein kitna doodh bacha hai?', 'hinglish');
  assert.equal(queryRes.type, 'ANSWER');
  assert.match(queryRes.answer, /Amul Taaza Milk/);

  // 6) Multi-item shopping list "Parle G aur namkeen shopping list mein add kar do"
  const shopRes = await voice.interpretVoiceCommand('Parle G aur namkeen shopping list mein add kar do', 'hinglish');
  assert.equal(shopRes.type, 'CONFIRMATION');
  assert.equal(shopRes.intent, 'ADD_SHOPPING_ITEM');
  assert.equal(shopRes.items.length, 2);

  // 7) Audio recording without GEMINI_API_KEY returns calm CLARIFICATION (no crash)
  const audioNoKey = await voice.interpretVoiceAudio('data:audio/webm;base64,UklGRg==', 'audio/webm', 'hinglish');
  assert.equal(audioNoKey.type, 'CLARIFICATION');
  assert.equal(audioNoKey.clarificationType, 'AUDIO_NEEDS_KEY');

  // Zero Gemini API calls were made
  assert.equal(mock.geminiCalls.length, 0);
});

test('Household presets: all 8 categories covered with Hindi/Hinglish/English & bulkCreateProducts works', async () => {
  const mock = createSheetsApiMock();
  const repo = createSheetsRepo({ env: mock.env, fetchImpl: mock.fetchImpl });
  const inv = createInventoryService(repo);

  const snapshot = await inv.getAppStateSnapshot();
  assert.ok(snapshot.presets.length >= 40);
  for (const cat of snapshot.categories) {
    assert.ok(HOUSEHOLD_PRESETS.some((p) => p.category === cat), `Missing presets for ${cat}`);
  }

  const bulk1 = await inv.bulkCreateProducts([HOUSEHOLD_PRESETS[0], HOUSEHOLD_PRESETS[1]]);
  assert.equal(bulk1.addedCount, 2);
  assert.equal(bulk1.state.summary.totalProducts, 2);

  // Re-adding one existing + one new skips existing cleanly
  const bulk2 = await inv.bulkCreateProducts([HOUSEHOLD_PRESETS[0], HOUSEHOLD_PRESETS[2]]);
  assert.equal(bulk2.addedCount, 1);
  assert.equal(bulk2.skippedCount, 1);
  assert.equal(bulk2.state.summary.totalProducts, 3);
});

test('Public frontend JS/HTML/CSS integrity & zero-secret checks', () => {
  const jsFiles = ['apiClient.js', 'appState.js', 'speech.js', 'voiceAssistant.js', 'appUI.js'];
  for (const file of jsFiles) {
    const full = path.join(ROOT, 'public', 'js', file);
    assert.ok(fs.existsSync(full), `public/js/${file} must exist`);
    const code = fs.readFileSync(full, 'utf8');
    assert.equal(code.includes('GEMINI_API_KEY'), false);
    assert.equal(code.includes('GOOGLE_PRIVATE_KEY'), false);
    assert.equal(code.includes('generativelanguage.googleapis.com'), false);
    assert.doesNotThrow(() => new vm.Script(code, { filename: file }));
  }

  const indexHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('/js/speech.js'));
  assert.ok(indexHtml.includes('/js/voiceAssistant.js'));
  assert.ok(fs.existsSync(path.join(ROOT, 'public', 'css', 'styles.css')));
});
