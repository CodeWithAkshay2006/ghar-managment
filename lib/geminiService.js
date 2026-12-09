import { GHAR_CONSTANTS, getServerConfig, normalizeText, normalizeKey, normalizeUnit } from './security.js';
import { matchProductInCatalog } from './productMatcher.js';
import { parseWithRules } from './ruleParser.js';

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING', nullable: true },
    intent: {
      type: 'STRING',
      enum: GHAR_CONSTANTS.SUPPORTED_INTENTS
    },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          product_name: { type: 'STRING' },
          quantity: { type: 'NUMBER', nullable: true },
          unit: { type: 'STRING', nullable: true }
        },
        required: ['product_name']
      }
    },
    needs_clarification: { type: 'BOOLEAN' },
    clarification_question: { type: 'STRING', nullable: true },
    response_language: {
      type: 'STRING',
      enum: ['hindi', 'english', 'hinglish']
    }
  },
  required: ['intent', 'items', 'needs_clarification', 'response_language']
};

const GEMINI_AUDIO_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    intent: GEMINI_RESPONSE_SCHEMA.properties.intent,
    items: GEMINI_RESPONSE_SCHEMA.properties.items,
    needs_clarification: GEMINI_RESPONSE_SCHEMA.properties.needs_clarification,
    clarification_question: GEMINI_RESPONSE_SCHEMA.properties.clarification_question,
    response_language: GEMINI_RESPONSE_SCHEMA.properties.response_language
  },
  required: ['transcript', 'intent', 'items', 'needs_clarification', 'response_language']
};

const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/opus',
  'audio/wav',
  'audio/x-wav',
  'audio/3gpp',
  'audio/amr'
];

function buildGeminiSystemPrompt(activeProducts, languageHint) {
  const catalogLines = activeProducts.map(
    (p) => `- ${p.name} (unit: ${p.unit}${p.aliases ? `, aliases: ${p.aliases}` : ''})`
  );

  return [
    'You are the natural-language command parser for Ghar Manager, a personal Indian household inventory app.',
    'You understand Hindi (Devanagari and Romanized), English, and Hinglish.',
    `Preferred user language hint: ${languageHint || 'hinglish'}.`,
    '',
    'Your ONLY job is to classify the user command into a single intent and extract item names, quantities, and units as strict JSON.',
    'Do NOT invent items that were not mentioned. Do NOT execute actions.',
    '',
    'Supported intents:',
    '- ADD_STOCK: user bought, received, or wants to add stock (e.g. "5 kilo atta add kar do", "Add 2 bottles of cooking oil").',
    '- CONSUME_STOCK: user used, finished, or consumed stock (e.g. "Ek packet biscuit khatam ho gaya", "We finished 1 packet of biscuits").',
    '- SET_QUANTITY: user states the exact current stock remaining (e.g. "Cheeni 2 kilo hai", "Rice is 3 kg now").',
    '- GET_STOCK: user asks how much of an item is left (e.g. "Ghar mein kitna doodh bacha hai?", "How much rice is left?").',
    '- GET_LOW_STOCK: user asks what is running low or finished.',
    '- ADD_SHOPPING_ITEM: user wants to add one or more items to the shopping list.',
    '- REMOVE_SHOPPING_ITEM: user wants to remove an item from the shopping list.',
    '- GET_SHOPPING_LIST: user asks what is on the shopping list.',
    '- GET_EXPIRING_ITEMS: user asks what items are expiring soon or expired.',
    '- UNKNOWN: command is unrelated or cannot be understood.',
    '',
    'Rules:',
    '1. Convert Hindi number words ("ek" -> 1, "do" -> 2, "teen" -> 3, "aadha" -> 0.5, "dedh" -> 1.5, "dhai" -> 2.5, "ek darjan" -> 12).',
    '2. If the user names a product that closely matches one in the household catalog below, output that catalog product_name; otherwise output the exact item name the user said.',
    '3. If quantity is missing for ADD_STOCK, CONSUME_STOCK, or SET_QUANTITY, set quantity to null and needs_clarification to true.',
    '4. For ADD_SHOPPING_ITEM without an explicit quantity, default quantity to 1.',
    '5. Set response_language to "hindi", "english", or "hinglish" matching the user command.',
    '',
    'Current household product catalog:',
    catalogLines.length ? catalogLines.join('\n') : '(Catalog is currently empty)'
  ].join('\n');
}

export function parseAndValidateGeminiJson(rawText) {
  let cleaned = String(rawText || '').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  const parsed = JSON.parse(cleaned);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON structure from Gemini.');
  }

  let intent = normalizeText(parsed.intent, 40).toUpperCase();
  if (!GHAR_CONSTANTS.SUPPORTED_INTENTS.includes(intent)) {
    intent = 'UNKNOWN';
  }

  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  const items = [];
  for (let i = 0; i < rawItems.length && i < 10; i++) {
    const item = rawItems[i] || {};
    const pName = normalizeText(item.product_name, 100);
    if (!pName) continue;

    let qty = null;
    if (item.quantity !== null && item.quantity !== undefined && item.quantity !== '') {
      const n = Number(item.quantity);
      if (Number.isFinite(n) && !Number.isNaN(n)) {
        qty = Math.round(n * 1000) / 1000;
      }
    }

    const unit = item.unit ? normalizeUnit(item.unit) : null;
    items.push({ product_name: pName, quantity: qty, unit });
  }

  let lang = normalizeText(parsed.response_language, 20).toLowerCase();
  if (!['hindi', 'english', 'hinglish'].includes(lang)) lang = 'hinglish';

  return {
    transcript: parsed.transcript ? normalizeText(parsed.transcript, 400) : null,
    intent,
    items,
    needs_clarification: !!parsed.needs_clarification,
    clarification_question: parsed.clarification_question ? normalizeText(parsed.clarification_question, 240) : null,
    response_language: lang,
    parser_source: 'gemini'
  };
}

export async function callGeminiAudioParser(base64Audio, mimeType, activeProducts, languageHint, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = getServerConfig(env);
  if (!cfg.geminiApiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const model = encodeURIComponent(cfg.geminiModel);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.geminiApiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: buildGeminiSystemPrompt(activeProducts, languageHint) +
              '\n6. Because the user input is an audio recording, transcribe the exact spoken words into the JSON "transcript" field.'
          }]
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Audio
                }
              },
              {
                text: 'Listen to this household inventory voice command (Hindi, English, or Hinglish). Transcribe it into "transcript" and extract the structured JSON command.'
              }
            ]
          }
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_AUDIO_RESPONSE_SCHEMA
        }
      }),
      signal: controller.signal
    });

    const bodyText = await response.text();
    if (!response.ok) {
      let msg = `Gemini audio request failed (HTTP ${response.status}).`;
      try {
        const errJson = JSON.parse(bodyText);
        if (errJson?.error?.message) msg = `Gemini API error: ${errJson.error.message}`;
      } catch {}
      throw new Error(msg);
    }

    const outer = JSON.parse(bodyText);
    const candidateText = outer?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) throw new Error('Could not understand that audio clip. Please try speaking clearly.');

    return parseAndValidateGeminiJson(candidateText);
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function callGeminiParser(transcript, activeProducts, languageHint, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = getServerConfig(env);
  if (!cfg.geminiApiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  const model = encodeURIComponent(cfg.geminiModel);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.geminiApiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildGeminiSystemPrompt(activeProducts, languageHint) }]
        },
        contents: [{ role: 'user', parts: [{ text: transcript }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_AUDIO_RESPONSE_SCHEMA
        }
      }),
      signal: controller.signal
    });

    const bodyText = await response.text();
    if (!response.ok) {
      let msg = `Gemini API request failed (HTTP ${response.status}).`;
      try {
        const errJson = JSON.parse(bodyText);
        if (errJson?.error?.message) msg = `Gemini API error: ${errJson.error.message}`;
      } catch {}
      throw new Error(msg);
    }

    const outer = JSON.parse(bodyText);
    const candidateText = outer?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) throw new Error('Gemini returned an empty response.');

    return parseAndValidateGeminiJson(candidateText);
  } finally {
    clearTimeout(timeoutId);
  }
}

export function resolveParsedNluCommand(nlu, transcript, state) {
  const activeProducts = (state.products || []).filter((p) => p.active);
  const intent = nlu.intent;

  if (intent === 'GET_LOW_STOCK') {
    const low = activeProducts.filter((p) => p.stock_status === 'LOW' || p.stock_status === 'KHATAM');
    return {
      status: 'ANSWER',
      type: 'ANSWER',
      intent,
      transcript,
      parserSource: nlu.parser_source || 'gemini',
      title: low.length ? `${low.length} items need attention` : 'All items are well stocked',
      answer: low.length
        ? low.map((p) => `${p.name}: ${p.quantity} ${p.unit} (${p.stock_status === 'KHATAM' ? 'Khatam' : 'Low'})`).join('\n')
        : 'Every active item in your home is above its minimum stock level.',
      items: low.map((p) => ({
        product_id: p.product_id,
        name: p.name,
        quantity: p.quantity,
        unit: p.unit,
        stock_status: p.stock_status
      }))
    };
  }

  if (intent === 'GET_EXPIRING_ITEMS') {
    const exp = (state.expiringBatches || []).filter((b) => b.is_expiring_soon || b.is_expired);
    return {
      status: 'ANSWER',
      type: 'ANSWER',
      intent,
      transcript,
      parserSource: nlu.parser_source || 'gemini',
      title: exp.length ? `${exp.length} batches expiring soon` : 'Nothing expiring soon',
      answer: exp.length
        ? exp.map((b) => {
            const label = b.is_expired ? 'Expired' : (b.days_left === 0 ? 'Expires today' : `In ${b.days_left} days`);
            return `${b.product_name} (${b.quantity} ${b.unit}) — ${label} (${b.expiry_date})`;
          }).join('\n')
        : `No tracked items are expiring within the next ${state.settings.expiring_soon_days} days.`,
      batches: exp
    };
  }

  if (intent === 'GET_SHOPPING_LIST') {
    const pending = (state.shoppingList || []).filter((s) => s.status === 'pending');
    return {
      status: 'ANSWER',
      type: 'ANSWER',
      intent,
      transcript,
      parserSource: nlu.parser_source || 'gemini',
      title: pending.length ? `${pending.length} items on shopping list` : 'Shopping list is clear',
      answer: pending.length
        ? pending.map((s) => `${s.product_name} — ${s.quantity} ${s.unit}`).join('\n')
        : 'Your shopping list has no pending items.',
      shoppingItems: pending
    };
  }

  if (intent === 'GET_STOCK') {
    if (!nlu.items.length) {
      return {
        status: 'CLARIFICATION',
        type: 'CLARIFICATION',
        intent,
        transcript,
        clarificationType: 'MISSING_PRODUCT',
        message: nlu.clarification_question || 'Which item do you want to check?'
      };
    }
    const lines = [];
    const matchedItems = [];
    for (const item of nlu.items) {
      const m = matchProductInCatalog(item.product_name, activeProducts);
      if (m.status === 'EXACT') {
        const prod = m.matchedProduct;
        const stLabel = prod.stock_status === 'KHATAM' ? 'Khatam' : (prod.stock_status === 'LOW' ? 'Low stock' : 'In stock');
        lines.push(`${prod.name}: ${prod.quantity} ${prod.unit} (${stLabel})`);
        matchedItems.push(prod);
      } else if (m.status === 'AMBIGUOUS') {
        lines.push(
          `Multiple matches for "${item.product_name}": ` +
          m.candidates.map((c) => `${c.product.name} (${c.product.quantity} ${c.product.unit})`).join(', ')
        );
      } else {
        lines.push(`"${item.product_name}" was not found in your inventory.`);
      }
    }
    return {
      status: 'ANSWER',
      type: 'ANSWER',
      intent,
      transcript,
      parserSource: nlu.parser_source || 'gemini',
      title: 'Current Stock',
      answer: lines.join('\n'),
      items: matchedItems
    };
  }

  if (intent === 'UNKNOWN' || !nlu.items.length) {
    return {
      status: 'CLARIFICATION',
      type: 'CLARIFICATION',
      intent,
      transcript,
      clarificationType: 'UNKNOWN',
      message: nlu.clarification_question || 'I could not match that to a household action. Edit the text or tap an example.',
      examples: [
        '5 kilo atta add kar do',
        'Ek packet biscuit khatam ho gaya',
        'Ghar mein kitna doodh bacha hai?',
        'Surf Excel shopping list mein daal do'
      ]
    };
  }

  if (intent === 'ADD_SHOPPING_ITEM') {
    const shopProposals = nlu.items.map((si) => {
      const catMatch = matchProductInCatalog(si.product_name, activeProducts);
      const matched = catMatch.status === 'EXACT' ? catMatch.matchedProduct : null;
      return {
        product_name: matched ? matched.name : si.product_name,
        quantity: si.quantity !== null && si.quantity > 0 ? si.quantity : 1,
        unit: si.unit || (matched ? matched.unit : 'packet'),
        matched_product_id: matched ? matched.product_id : null
      };
    });
    return {
      status: 'CONFIRMATION',
      type: 'CONFIRMATION',
      intent,
      transcript,
      parserSource: nlu.parser_source || 'gemini',
      summaryTitle: 'Add to Shopping List',
      items: shopProposals
    };
  }

  if (intent === 'REMOVE_SHOPPING_ITEM') {
    const pendingList = (state.shoppingList || []).filter((x) => x.status === 'pending');
    const removeTargets = [];
    const missingNames = [];
    for (const ri of nlu.items) {
      const targetName = normalizeKey(ri.product_name);
      const found = pendingList.find((p) => {
        const pk = normalizeKey(p.product_name);
        return pk === targetName || pk.includes(targetName) || targetName.includes(pk);
      });
      if (found) {
        removeTargets.push({
          item_id: found.item_id,
          product_name: found.product_name,
          quantity: found.quantity,
          unit: found.unit
        });
      } else {
        missingNames.push(ri.product_name);
      }
    }
    if (!removeTargets.length) {
      return {
        status: 'CLARIFICATION',
        type: 'CLARIFICATION',
        intent,
        transcript,
        clarificationType: 'SHOPPING_NOT_FOUND',
        message: `Could not find "${missingNames.join(', ')}" on your pending shopping list.`
      };
    }
    return {
      status: 'CONFIRMATION',
      type: 'CONFIRMATION',
      intent,
      transcript,
      parserSource: nlu.parser_source || 'gemini',
      summaryTitle: 'Remove from Shopping List',
      items: removeTargets
    };
  }

  const proposedItems = [];
  const clarifications = [];

  for (const rawItem of nlu.items) {
    const match = matchProductInCatalog(rawItem.product_name, activeProducts);

    if (match.status === 'NOT_FOUND') {
      clarifications.push({
        reason: 'UNKNOWN_PRODUCT',
        spoken_name: rawItem.product_name,
        quantity: rawItem.quantity !== null && rawItem.quantity > 0 ? rawItem.quantity : 1,
        unit: rawItem.unit || 'packet',
        candidates: [],
        message: `"${rawItem.product_name}" is not in your catalog yet. Choose an existing item or create it.`
      });
      continue;
    }

    if (match.status === 'AMBIGUOUS') {
      clarifications.push({
        reason: 'AMBIGUOUS_PRODUCT',
        spoken_name: rawItem.product_name,
        quantity: rawItem.quantity,
        unit: rawItem.unit,
        candidates: match.candidates.map((c) => ({
          product_id: c.product.product_id,
          name: c.product.name,
          unit: c.product.unit,
          quantity: c.product.quantity
        })),
        message: `Which "${rawItem.product_name}" did you mean?`
      });
      continue;
    }

    const prod = match.matchedProduct;
    const reqQty = rawItem.quantity;
    const minAllowed = intent === 'SET_QUANTITY' ? 0 : 0.001;
    if (reqQty === null || !Number.isFinite(reqQty) || reqQty < minAllowed) {
      clarifications.push({
        reason: 'MISSING_QUANTITY',
        spoken_name: rawItem.product_name,
        product_id: prod.product_id,
        product_name: prod.name,
        unit: prod.unit,
        current_quantity: prod.quantity,
        candidates: [],
        message: nlu.clarification_question || `How many ${prod.unit} of ${prod.name}?`
      });
      continue;
    }

    let afterQty = prod.quantity;
    let exceedsStock = false;
    if (intent === 'ADD_STOCK') {
      afterQty = Math.round((prod.quantity + reqQty) * 1000) / 1000;
    } else if (intent === 'CONSUME_STOCK') {
      if (reqQty > prod.quantity) {
        exceedsStock = true;
        afterQty = 0;
      } else {
        afterQty = Math.round((prod.quantity - reqQty) * 1000) / 1000;
      }
    } else if (intent === 'SET_QUANTITY') {
      afterQty = reqQty;
    }

    proposedItems.push({
      product_id: prod.product_id,
      product_name: prod.name,
      quantity: reqQty,
      unit: prod.unit,
      before_quantity: prod.quantity,
      after_quantity: afterQty,
      exceeds_stock: exceedsStock
    });
  }

  if (clarifications.length > 0 || (nlu.needs_clarification && proposedItems.length === 0)) {
    return {
      status: 'CLARIFICATION',
      type: 'CLARIFICATION',
      intent,
      transcript,
      clarifications,
      proposedItems,
      catalogOptions: activeProducts.map((p) => ({
        product_id: p.product_id,
        name: p.name,
        unit: p.unit,
        quantity: p.quantity
      })),
      message: clarifications[0]?.message || nlu.clarification_question || 'Please clarify your command.'
    };
  }

  const titleMap = {
    ADD_STOCK: 'Confirm Stock Addition',
    CONSUME_STOCK: 'Confirm Stock Usage',
    SET_QUANTITY: 'Confirm Stock Update'
  };

  return {
    status: 'CONFIRMATION',
    type: 'CONFIRMATION',
    intent,
    transcript,
    parserSource: nlu.parser_source || 'gemini',
    summaryTitle: titleMap[intent] || 'Confirm Action',
    items: proposedItems
  };
}

export function createVoiceService(inventoryService, { env = process.env, fetchImpl = fetch } = {}) {
  async function interpretVoiceCommand(transcript, languageHint) {
    const cleanTranscript = normalizeText(transcript, 400);
    if (!cleanTranscript) {
      return {
        status: 'CLARIFICATION',
        type: 'CLARIFICATION',
        transcript: '',
        message: 'Please speak or type a command first.',
        examples: [
          '5 kilo atta add kar do',
          'Ek packet biscuit khatam ho gaya',
          'Ghar mein kitna doodh bacha hai?'
        ]
      };
    }

    const state = await inventoryService.getAppStateSnapshot();
    const activeProducts = (state.products || []).filter((p) => p.active);
    const lang = languageHint || state.settings.default_language || 'hinglish';

    let nlu = null;
    if (String(env.GEMINI_API_KEY || '').trim()) {
      try {
        nlu = await callGeminiParser(cleanTranscript, activeProducts, lang, { env, fetchImpl });
      } catch (err) {
        // Fallback cleanly to deterministic rule parser when Gemini is unavailable/rate-limited
        nlu = parseWithRules(cleanTranscript, activeProducts, lang);
        nlu.fallback_reason = err.message;
      }
    } else {
      nlu = parseWithRules(cleanTranscript, activeProducts, lang);
    }

    return resolveParsedNluCommand(nlu, cleanTranscript, state);
  }

  async function interpretVoiceAudio(rawBase64Audio, rawMimeType, languageHint) {
    const cleanMime = normalizeText(rawMimeType, 60).toLowerCase().split(';')[0].trim();
    if (!ALLOWED_AUDIO_MIME_TYPES.includes(cleanMime)) {
      throw new Error(`Unsupported audio format: ${cleanMime || 'unknown'}`);
    }

    let b64 = String(rawBase64Audio || '').trim();
    const commaIdx = b64.indexOf(',');
    if (commaIdx !== -1 && b64.startsWith('data:')) {
      b64 = b64.slice(commaIdx + 1);
    }
    b64 = b64.replace(/\s+/g, '');

    if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
      throw new Error('Invalid audio recording data.');
    }
    if (b64.length > 4 * 1024 * 1024) {
      throw new Error('Voice clip is too large. Please keep commands under 20 seconds.');
    }

    const state = await inventoryService.getAppStateSnapshot();
    const activeProducts = (state.products || []).filter((p) => p.active);
    const lang = languageHint || state.settings.default_language || 'hinglish';

    if (!String(env.GEMINI_API_KEY || '').trim()) {
      return {
        status: 'CLARIFICATION',
        type: 'CLARIFICATION',
        intent: 'UNKNOWN',
        transcript: '',
        clarificationType: 'AUDIO_NEEDS_KEY',
        message: 'Audio recording transcription needs GEMINI_API_KEY. Use Chrome/Edge Live Voice (works without AI) or type your command below.',
        examples: [
          '5 kilo atta add kar do',
          'Ek packet biscuit khatam ho gaya',
          'Ghar mein kitna doodh bacha hai?',
          'Surf Excel shopping list mein daal do'
        ]
      };
    }

    const nlu = await callGeminiAudioParser(b64, cleanMime, activeProducts, lang, { env, fetchImpl });
    const transcript = nlu.transcript || '';
    const resolved = resolveParsedNluCommand(nlu, transcript, state);
    resolved.transcript = transcript;
    return resolved;
  }

  async function executeConfirmedVoiceAction(confirmedAction) {
    if (!confirmedAction || !confirmedAction.intent) {
      throw new Error('Invalid confirmed action payload.');
    }

    const intent = normalizeText(confirmedAction.intent, 40).toUpperCase();
    const items = Array.isArray(confirmedAction.items) ? confirmedAction.items : [];
    if (!items.length) throw new Error('No items to apply.');

    const messages = [];

    if (intent === 'ADD_SHOPPING_ITEM') {
      let latestState = null;
      for (const it of items) {
        const res = await inventoryService.addShoppingItem({
          product_name: it.product_name,
          quantity: it.quantity,
          unit: it.unit,
          merge_duplicate: true
        });
        messages.push(res.message);
        latestState = res.state;
      }
      return { status: 'OK', message: messages.join(' '), state: latestState };
    }

    if (intent === 'REMOVE_SHOPPING_ITEM') {
      let latestState = null;
      for (const it of items) {
        if (it.item_id) {
          const res = await inventoryService.deleteShoppingItem(it.item_id);
          messages.push(res.message);
          latestState = res.state;
        }
      }
      return { status: 'OK', message: messages.join(' '), state: latestState };
    }

    const actionMap = {
      ADD_STOCK: 'ADD',
      CONSUME_STOCK: 'CONSUME',
      SET_QUANTITY: 'SET'
    };
    const stockAction = actionMap[intent];
    if (!stockAction) throw new Error(`Unsupported action intent: ${intent}`);

    let latestState = null;
    for (const item of items) {
      const res = await inventoryService.adjustStock({
        product_id: item.product_id,
        action: stockAction,
        quantity: item.quantity,
        note: confirmedAction.transcript ? `Voice: "${normalizeText(confirmedAction.transcript, 120)}"` : 'Voice command',
        source: 'voice',
        confirm_exceed: !!item.confirm_exceed
      });
      if (res.status === 'CONFIRM_EXCEED') return res;
      messages.push(res.message);
      latestState = res.state;
    }

    return { status: 'OK', message: messages.join(' '), state: latestState };
  }

  return {
    interpretVoiceCommand,
    interpretVoiceAudio,
    executeConfirmedVoiceAction
  };
}
