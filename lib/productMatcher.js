import { normalizeKey, parseSheetBool } from './security.js';

export const HOUSEHOLD_SYNONYM_GROUPS = [
  ['atta', 'aata', 'wheat flour', 'gehu ka atta', 'आटा'],
  ['rice', 'chawal', 'basmati', 'चावल'],
  ['sugar', 'cheeni', 'chini', 'shakkar', 'चीनी'],
  ['milk', 'doodh', 'dudh', 'दूध'],
  ['oil', 'cooking oil', 'tel', 'mustard oil', 'refined oil', 'तेल'],
  ['salt', 'namak', 'नमक'],
  ['tea', 'tea leaves', 'chai', 'chay', 'chai patti', 'चाय'],
  ['coffee', 'कॉफी'],
  ['eggs', 'egg', 'anda', 'ande', 'अंडे'],
  ['bread', 'pav', 'ब्रेड'],
  ['butter', 'makkhan', 'मक्खन'],
  ['curd', 'dahi', 'yogurt', 'दही'],
  ['paneer', 'पनीर'],
  ['biscuit', 'biscuits', 'cookies', 'बिस्कुट'],
  ['soap', 'sabun', 'साबुन'],
  ['detergent', 'surf', 'surf excel', 'washing powder', 'सर्फ'],
  ['dishwash', 'vim', 'vim bar', 'bartan soap', 'dishwash liquid'],
  ['toothpaste', 'colgate', 'pepsodent', 'पेस्ट'],
  ['dal', 'daal', 'lentils', 'toor dal', 'moong dal', 'दाल'],
  ['onion', 'onions', 'pyaz', 'pyaaz', 'प्याज'],
  ['potato', 'potatoes', 'aloo', 'alu', 'आलू'],
  ['tomato', 'tomatoes', 'tamatar', 'टमाटर'],
  ['ghee', 'desi ghee', 'घी'],
  ['medicine', 'dawai', 'dawa', 'tablet', 'paracetamol', 'crocin', 'दवाई']
];

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  let curr = new Array(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let k = 1; k <= b.length; k++) {
      const cost = a.charAt(i - 1) === b.charAt(k - 1) ? 0 : 1;
      curr[k] = Math.min(curr[k - 1] + 1, prev[k] + 1, prev[k - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[b.length];
}

function expandQuerySynonyms(normalizedQuery) {
  const terms = [normalizedQuery];
  for (const group of HOUSEHOLD_SYNONYM_GROUPS) {
    if (group.includes(normalizedQuery)) {
      for (const word of group) {
        if (!terms.includes(word)) terms.push(word);
      }
      break;
    }
  }
  return terms;
}

function getProductSearchTerms(product) {
  const terms = [];
  const nameKey = normalizeKey(product.name);
  if (nameKey) terms.push(nameKey);

  const baseName = normalizeKey(String(product.name || '').replace(/\([^)]*\)/g, ' '));
  if (baseName && !terms.includes(baseName)) terms.push(baseName);

  const aliasStr = String(product.aliases || '');
  if (aliasStr) {
    for (const part of aliasStr.split(/[,;|]/)) {
      const ak = normalizeKey(part);
      if (ak && !terms.includes(ak)) terms.push(ak);
    }
  }
  return terms;
}

export function scoreProductMatch(product, rawQuery) {
  const q = normalizeKey(rawQuery);
  if (!q) return 0;

  if (normalizeKey(product.name) === q) return 100;

  const productTerms = getProductSearchTerms(product);
  const queryVariants = expandQuerySynonyms(q);
  let best = 0;

  for (let v = 0; v < queryVariants.length; v++) {
    const variant = queryVariants[v];
    const penalty = v > 0 ? 8 : 0;

    for (let t = 0; t < productTerms.length; t++) {
      const term = productTerms[t];
      if (!term) continue;

      if (term === variant) {
        best = Math.max(best, (t === 0 ? 100 : 95) - penalty);
        continue;
      }

      if (term.includes(variant) || variant.includes(term)) {
        const lenRatio = Math.min(term.length, variant.length) / Math.max(term.length, variant.length);
        best = Math.max(best, Math.round(72 + lenRatio * 20) - penalty);
        continue;
      }

      const qWords = variant.split(' ');
      const tWords = term.split(' ');
      let overlap = 0;
      for (const qw of qWords) {
        if (qw.length >= 2 && tWords.includes(qw)) overlap++;
      }
      if (overlap > 0) {
        const wordScore = Math.round((overlap / Math.max(qWords.length, tWords.length)) * 84) - penalty;
        best = Math.max(best, wordScore);
      }

      if (Math.abs(term.length - variant.length) <= 2 && Math.max(term.length, variant.length) >= 4) {
        const dist = levenshtein(term, variant);
        if (dist <= 2) {
          best = Math.max(best, (dist === 1 ? 82 : 68) - penalty);
        }
      }
    }
  }
  return Math.max(0, best);
}

export function matchProductInCatalog(queryName, activeProducts) {
  const q = normalizeKey(queryName);
  if (!q) return { status: 'NOT_FOUND', matchedProduct: null, candidates: [] };

  const scored = [];
  for (const product of activeProducts) {
    const score = scoreProductMatch(product, q);
    if (score >= 55) scored.push({ product, score });
  }
  scored.sort((a, b) => b.score - a.score);

  if (scored.length === 0) return { status: 'NOT_FOUND', matchedProduct: null, candidates: [] };

  const top = scored[0];
  const second = scored[1] || null;

  if (top.score >= 92 && (!second || top.score - second.score >= 10)) {
    return { status: 'EXACT', matchedProduct: top.product, candidates: scored.slice(0, 5) };
  }
  if (top.score >= 78 && (!second || top.score - second.score >= 14)) {
    return { status: 'EXACT', matchedProduct: top.product, candidates: scored.slice(0, 5) };
  }
  return { status: 'AMBIGUOUS', matchedProduct: null, candidates: scored.slice(0, 5) };
}

export function findDuplicateProduct(name, existingProducts, excludeProductId = null) {
  const candidateKey = normalizeKey(name);
  if (!candidateKey) return null;

  for (const p of existingProducts) {
    if (excludeProductId && p.product_id === excludeProductId) continue;
    if (!parseSheetBool(p.active)) continue;
    if (normalizeKey(p.name) === candidateKey) return p;
  }
  return null;
}
