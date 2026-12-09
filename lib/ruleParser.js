import { normalizeKey, normalizeUnit } from './security.js';
import { HOUSEHOLD_SYNONYM_GROUPS } from './productMatcher.js';

const NUMBER_WORDS = {
  half: 0.5, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, twentyfive: 25, thirty: 30, forty: 40, fifty: 50, hundred: 100,
  aadha: 0.5, adha: 0.5, dedh: 1.5, dhai: 2.5, dhaai: 2.5, sava: 1.25,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, ath: 8, nau: 9, das: 10,
  barah: 12, pandrah: 15, bees: 20, pachees: 25, pachis: 25, tees: 30, pachas: 50, sau: 100,
  'आधा': 0.5, 'डेढ़': 1.5, 'ढाई': 2.5, 'सवा': 1.25, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5,
  'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'बारह': 12, 'बीस': 20
};

const UNIT_WORDS = [
  'kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms', 'किलो',
  'g', 'gm', 'gms', 'gram', 'grams', 'ग्राम',
  'l', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres', 'लीटर',
  'ml', 'milliliter', 'millilitre',
  'packet', 'packets', 'pkt', 'pkts', 'पैकेट',
  'piece', 'pieces', 'pc', 'pcs', 'पीस',
  'dozen', 'dozens', 'darjan', 'दर्जन',
  'bottle', 'bottles', 'btl', 'बोतल',
  'pack', 'packs', 'पैक',
  'box', 'boxes', 'dibba', 'dabba', 'डिब्बा'
];

const STOP_WORDS = new Set([
  'add', 'kar', 'karo', 'do', 'karna', 'please', 'plz', 'bought', 'restock', 'daal', 'dalo', 'daalo', 'mein', 'me',
  'shopping', 'list', 'remove', 'hatao', 'delete', 'khatam', 'ho', 'gaya', 'gayi', 'used', 'finished', 'finish',
  'consume', 'consumed', 'nikalo', 'kam', 'set', 'hai', 'hain', 'kitna', 'kitni', 'kitne', 'bacha', 'bachi', 'bache',
  'how', 'much', 'is', 'left', 'remaining', 'in', 'home', 'ghar', 'of', 'the', 'a', 'an', 'to', 'my', 'from', 'on',
  'what', 'running', 'low', 'expiring', 'soon', 'expired', 'show', 'check', 'batao', 'aur', 'and', 'we', 'have',
  'में', 'का', 'की', 'के', 'है', 'हैं', 'कितना', 'कितनी', 'कितने', 'बचा', 'खत्म', 'हो', 'गया', 'डाल', 'दो', 'कर'
]);

function extractNumberAndUnit(text) {
  const tokens = normalizeKey(text).split(' ').filter(Boolean);
  let quantity = null;
  let unit = null;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (quantity === null) {
      if (/^\d+(?:\.\d+)?$/.test(tok)) {
        quantity = Number(tok);
      } else if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, tok)) {
        quantity = NUMBER_WORDS[tok];
      }
    }
    if (!unit && UNIT_WORDS.includes(tok)) {
      unit = normalizeUnit(tok);
    }
  }
  return { quantity, unit };
}

function detectRuleIntent(text) {
  const lower = normalizeKey(text);

  if (/\b(shopping list|shopping|mangwana|khareedna|lana hai)\b/.test(lower)) {
    if (/\b(remove|delete|hatao|nikalo)\b/.test(lower)) return 'REMOVE_SHOPPING_ITEM';
    if (/\b(show|what|kya|check|batao|read|list)\b/.test(lower) && !/\b(add|daal|daalo|put)\b/.test(lower)) {
      return 'GET_SHOPPING_LIST';
    }
    return 'ADD_SHOPPING_ITEM';
  }

  if (/\b(expir|expire|expiring|kharab)\b/.test(lower)) {
    return 'GET_EXPIRING_ITEMS';
  }

  if (/\b(low stock|running low|running out|kya kam hai|what is low)\b/.test(lower)) {
    return 'GET_LOW_STOCK';
  }

  if (/\b(kitna|kitni|kitne|how much|how many|bacha|bachi|bache|left|remaining|check)\b/.test(lower)) {
    return 'GET_STOCK';
  }

  if (/\b(khatam|finished|finish|used|use|consume|consumed|nikalo|kam karo|spent)\b/.test(lower)) {
    return 'CONSUME_STOCK';
  }

  if (/\b(add|kar do|kharida|bought|restock|aaya|aa gaya|jodo)\b/.test(lower)) {
    return 'ADD_STOCK';
  }

  // Statements like "Cheeni 2 kilo hai" or "Rice is 3 kg"
  if (/\b(hai|is|set)\b/.test(lower) && /\d/.test(lower)) {
    return 'SET_QUANTITY';
  }

  return 'UNKNOWN';
}

function extractCandidateProductNames(text, activeProducts) {
  const norm = normalizeKey(text);
  if (!norm) return [];

  // Split multi-item phrases on "aur" / "and" / ","
  const segments = norm.split(/\s+(?:aur|and)\s+|,/).map((s) => s.trim()).filter(Boolean);
  const results = [];

  for (const seg of segments) {
    // 1. Check direct alias/name/synonym substring inside segment
    let matchedName = null;
    for (const prod of activeProducts) {
      const pName = normalizeKey(prod.name);
      const base = normalizeKey(String(prod.name).replace(/\([^)]*\)/g, ' '));
      const aliases = String(prod.aliases || '')
        .split(/[,;|]/)
        .map((a) => normalizeKey(a))
        .filter(Boolean);
      const allTerms = [pName, base, ...aliases].filter(Boolean);

      for (const term of allTerms) {
        if (term.length >= 2 && new RegExp(`(^|\\s)${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(seg)) {
          matchedName = prod.name;
          break;
        }
      }
      if (matchedName) break;
    }

    if (!matchedName) {
      // Check synonym groups
      for (const grp of HOUSEHOLD_SYNONYM_GROUPS) {
        for (const w of grp) {
          if (w.length >= 2 && new RegExp(`(^|\\s)${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(seg)) {
            matchedName = w;
            break;
          }
        }
        if (matchedName) break;
      }
    }

    if (!matchedName) {
      // Strip numbers, units, and stop words to isolate the spoken item noun
      const leftover = seg
        .split(' ')
        .filter((tok) => {
          if (!tok || /^\d+(?:\.\d+)?$/.test(tok)) return false;
          if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, tok)) return false;
          if (UNIT_WORDS.includes(tok)) return false;
          if (STOP_WORDS.has(tok)) return false;
          return true;
        })
        .join(' ')
        .trim();
      if (leftover) matchedName = leftover;
    }

    if (matchedName) {
      const { quantity, unit } = extractNumberAndUnit(seg);
      results.push({ product_name: matchedName, quantity, unit });
    }
  }

  return results;
}

/**
 * Deterministic rule-based parser fallback (adapted from voice-based-inventory-management-system).
 * Used when GEMINI_API_KEY is absent or Gemini API is temporarily unreachable.
 */
export function parseWithRules(transcript, activeProducts = [], languageHint = 'hinglish') {
  const intent = detectRuleIntent(transcript);
  const items = extractCandidateProductNames(transcript, activeProducts);
  const globalNumUnit = extractNumberAndUnit(transcript);

  const normalizedItems = items.map((it) => ({
    product_name: it.product_name,
    quantity: it.quantity !== null ? it.quantity : globalNumUnit.quantity,
    unit: it.unit || globalNumUnit.unit
  }));

  if (intent === 'CONSUME_STOCK' && normalizedItems.length > 0 && normalizedItems[0].quantity === null) {
    // "biscuit khatam ho gaya" without number -> default 1 if single item, else ask
    if (/\bek\b|\bone\b/.test(normalizeKey(transcript))) {
      normalizedItems[0].quantity = 1;
    }
  }

  const needsClarification =
    intent === 'UNKNOWN' ||
    (['ADD_STOCK', 'CONSUME_STOCK', 'SET_QUANTITY'].includes(intent) &&
      (normalizedItems.length === 0 || normalizedItems.some((x) => x.quantity === null)));

  return {
    intent,
    items: normalizedItems,
    needs_clarification: needsClarification,
    clarification_question: needsClarification ? 'Please confirm the item and quantity.' : null,
    response_language: ['hindi', 'english', 'hinglish'].includes(languageHint) ? languageHint : 'hinglish',
    parser_source: 'rules'
  };
}
