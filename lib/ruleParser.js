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
  'jodo', 'jod', 'kharida', 'liya', 'liye', 'pi', 'kha', 'put', 'are', 'there', 'now',
  'में', 'का', 'की', 'के', 'है', 'हैं', 'कितना', 'कितनी', 'कितने', 'बचा', 'बची', 'खत्म', 'हो', 'गया',
  'डाल', 'दो', 'कर', 'जोड़ो', 'खरीदा', 'घर', 'शॉपिंग', 'लिस्ट', 'हटाओ', 'क्या'
]);

function hasPhrase(text, phrases) {
  const norm = ` ${normalizeKey(text)} `;
  for (const p of phrases) {
    const clean = normalizeKey(p);
    if (clean && norm.includes(` ${clean} `)) return true;
  }
  return false;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeTerm(segment, term) {
  if (!term) return false;
  return new RegExp(`(?:^|\\s)${escapeRegExp(term)}(?=\\s|$)`).test(segment);
}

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

  if (hasPhrase(lower, ['shopping list', 'शॉपिंग लिस्ट', 'mangwana', 'khareedna', 'lana hai'])) {
    if (hasPhrase(lower, ['remove', 'delete', 'hatao', 'nikalo', 'हटाओ', 'हटा'])) {
      return 'REMOVE_SHOPPING_ITEM';
    }
    if (
      hasPhrase(lower, ['show', 'what', 'kya', 'check', 'batao', 'read', 'list', 'बताओ', 'क्या']) &&
      !hasPhrase(lower, ['add', 'daal', 'daalo', 'dalo', 'put', 'डाल', 'जोड़ो'])
    ) {
      return 'GET_SHOPPING_LIST';
    }
    return 'ADD_SHOPPING_ITEM';
  }

  if (/\b(expir\w*|kharab)\b/.test(lower) || hasPhrase(lower, ['एक्सपायर', 'खराब'])) {
    return 'GET_EXPIRING_ITEMS';
  }

  if (hasPhrase(lower, ['low stock', 'running low', 'running out', 'kya kam hai', 'what is low', 'khatam hone wala', 'khatam ho raha', 'कम है', 'खत्म होने वाला'])) {
    return 'GET_LOW_STOCK';
  }

  if (hasPhrase(lower, ['kitna', 'kitni', 'kitne', 'how much', 'how many', 'bacha', 'bachi', 'bache', 'left', 'remaining', 'check', 'कितना', 'कितनी', 'कितने', 'बचा', 'बची'])) {
    return 'GET_STOCK';
  }

  if (hasPhrase(lower, ['khatam', 'finished', 'finish', 'used', 'use', 'consume', 'consumed', 'nikalo', 'kam karo', 'spent', 'use kiya', 'use kar liya', 'ghata do', 'खत्म', 'इस्तेमाल', 'निकालो'])) {
    return 'CONSUME_STOCK';
  }

  if (hasPhrase(lower, ['add', 'kar do', 'karo', 'kharida', 'khareeda', 'bought', 'restock', 'aaya', 'aa gaya', 'jodo', 'jod do', 'daal do', 'dalo', 'bhar do', 'जोड़ो', 'डालो', 'खरीदा', 'आया'])) {
    return 'ADD_STOCK';
  }

  if (hasPhrase(lower, ['hai', 'is', 'set', 'है']) && extractNumberAndUnit(lower).quantity !== null) {
    return 'SET_QUANTITY';
  }

  return 'UNKNOWN';
}

function extractCandidateProductNames(text, activeProducts) {
  const norm = normalizeKey(text);
  if (!norm) return [];

  const segments = norm.split(/\s+(?:aur|and|और)\s+|,/).map((s) => s.trim()).filter(Boolean);
  const results = [];

  for (const seg of segments) {
    // Find ALL active products whose name or alias appears inside the segment
    const matchingProducts = [];
    let matchedTermUsed = null;

    for (const prod of activeProducts) {
      const pName = normalizeKey(prod.name);
      const base = normalizeKey(String(prod.name).replace(/\([^)]*\)/g, ' '));
      const aliases = String(prod.aliases || '')
        .split(/[,;|]/)
        .map((a) => normalizeKey(a))
        .filter(Boolean);

      const allTerms = [pName, base, ...aliases]
        .filter(Boolean)
        .sort((a, b) => b.length - a.length); // longest/most specific term first

      for (const term of allTerms) {
        if (term.length >= 2 && containsWholeTerm(seg, term)) {
          matchingProducts.push({ product: prod, term });
          if (!matchedTermUsed || term.length > matchedTermUsed.length) {
            matchedTermUsed = term;
          }
          break;
        }
      }
    }

    let matchedName = null;
    if (matchingProducts.length === 1) {
      matchedName = matchingProducts[0].product.name;
    } else if (matchingProducts.length > 1) {
      // Preserve the spoken term (e.g. "biscuit") so ProductMatcher triggers Clarification instead of guessing!
      matchedName = matchedTermUsed;
    }

    if (!matchedName) {
      for (const grp of HOUSEHOLD_SYNONYM_GROUPS) {
        for (const w of grp) {
          if (w.length >= 2 && containsWholeTerm(seg, w)) {
            matchedName = w;
            break;
          }
        }
        if (matchedName) break;
      }
    }

    if (!matchedName) {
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
 * Deterministic rule-based parser (works 100% without AI / GEMINI_API_KEY).
 * Understands Hindi (Devanagari & Romanized), English, and Hinglish commands.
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
    if (hasPhrase(transcript, ['ek', 'one', 'एक'])) {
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
