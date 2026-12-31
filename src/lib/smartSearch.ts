import type { CatalogProduct, MainCategorySection } from '../data/categoryCatalog';
import { compareProductSearchTieBreaker } from './productScopeFilter';

const BENGALI_DIGITS_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const BENGALI_SPELLING_REPLACEMENTS: Array<[RegExp, string]> = [
  [/শাড়ী/g, 'শাড়ি'],
  [/পাঞ্জাবী/g, 'পাঞ্জাবি'],
  [/পান্জাবি/g, 'পাঞ্জাবি'],
  [/হুডী/g, 'হুডি'],
  [/সোয়েটার/g, 'সুয়েটার'],
  [/সুয়াটার/g, 'সুয়েটার'],
  [/সোয়াটার/g, 'সুয়েটার'],
  [/বোরখা/g, 'বোরকা'],
  [/স্লীভ/g, 'স্লিভ'],
  [/পীস/g, 'পিস'],
  [/পিচ/g, 'পিস'],
  [/ট্রাউ\s+জার/g, 'ট্রাউজার'],
];

const BENGALI_SEARCH_REPLACEMENTS: Array<[RegExp, string]> = [
  ...BENGALI_SPELLING_REPLACEMENTS,
  [/টি[\s-]+শার্ট/g, 'টিশার্ট'],
  [/থ্রি[\s-]+পিস/g, 'থ্রিপিস'],
  [/থ্রি[\s-]+পিস/g, 'থ্রিপিস'],
  [/টু[\s-]+পিস/g, 'টুপিস'],
  [/তিন[\s-]+পিস/g, 'থ্রিপিস'],
  [/পাওয়ার[\s-]+ব্যাংক/g, 'পাওয়ারব্যাংক'],
  [/ফুল[\s-]+স্লিভ/g, 'ফুলস্লিভ'],
  [/লং[\s-]+স্লিভ/g, 'লংস্লিভ'],
  [/হাফ[\s-]+স্লিভ/g, 'হাফস্লিভ'],
];

/**
 * Bidirectional Bengali / English / Banglish keyword & synonym clusters.
 * Used for both query expansion (DB search) and category/product relevance scoring.
 */
export const BILINGUAL_SYNONYM_GROUPS: string[][] = [
  // Gadgets & Electronics
  ['headphones', 'headphone', 'hedphone', 'headfon', 'hedfon', 'earphone', 'earphones', 'earbuds', 'airpods', 'neckband', 'headset', 'হেডফোন', 'হেডফন', 'ইয়ারফোন', 'ইয়ারবাড', 'এয়ারপডস', 'নেকব্যান্ড'],
  ['power-bank', 'power bank', 'powerbank', 'powar bank', 'charger', 'battery', 'পাওয়ার ব্যাংক', 'পাওয়ারব্যাংক', 'পাওয়ার', 'চার্জার'],
  ['lighter', 'laiter', 'electric lighter', 'gas lighter', 'লাইটার', 'গ্যাস লাইটার'],
  ['gadgets', 'gadget', 'gajet', 'gejet', 'electronics', 'electronic', 'smart gadget', 'গ্যাজেট', 'গ্যাজেটস', 'ইলেকট্রনিক্স'],
  ['mobile accessories', 'mobile acc', 'mobile', 'phone', 'cable', 'stand', 'holder', 'tripod', 'cover', 'case', 'মোবাইল', 'এক্সেসরিজ', 'ফোন', 'ক্যাবল', 'স্ট্যান্ড'],
  ['watch', 'smartwatch', 'smart watch', 'ghori', 'ঘড়ি', 'স্মার্টওয়াচ', 'স্মার্ট ওয়াচ'],
  ['speaker', 'bluetooth speaker', 'sound', 'স্পিকার', 'ব্লুটুথ'],
  ['fan', 'mini fan', 'cooler', 'ফ্যান', 'মিনি ফ্যান'],
  ['light', 'lamp', 'led', 'ring light', 'torch', 'লাইট', 'ল্যাম্প', 'টর্চ'],

  // Tops, Shirts, Winter & Outerwear
  ['হুডি', 'হুডী', 'hoodie', 'hoody', 'hoddie', 'hudi', 'hudie', 'কনট্রাস্ট হুডি', 'সলিড হুডি', 'হুডি সেট'],
  ['জ্যাকেট', 'জেকেট', 'jacket', 'jaket', 'jakt', 'jeket', 'puffer', 'padding', 'varsity', 'vest', 'বম্বার', 'bomber'],
  ['প্যাডিং', 'padding', 'puffer', 'প্যাডিং জ্যাকেট'],
  ['ভার্সিটি', 'varsity', 'ভার্সিটি জ্যাকেট'],
  ['ভেস্ট', 'ডেস্ট', 'vest', 'ভেস্ট জ্যাকেট', 'ডেস্ট জ্যাকেট'],
  ['সুয়েটার', 'সোয়েটার', 'সুয়াটার', 'সুইট শার্ট', 'সুইটশার্ট', 'sweatshirt', 'sweet shirt', 'sweater', 'sweter', 'swetar', 'sueter', 'knit', 'cardigan'],
  ['লং স্লিভ', 'লং-স্লিভ', 'লংস্লিভ', 'long sleeve', 'longsleeve', 'ফুল স্লিভ', 'ফুল-স্লিভ', 'ফুলস্লিভ', 'full sleeve', 'fullsleeve'],
  ['হাফ স্লিভ', 'হাফ-স্লিভ', 'হাফস্লিভ', 'half sleeve', 'halfsleeve'],
  ['ওভারকোট', 'overcoat', 'coat', 'কোট'],
  ['শাল', 'shawl', 'চাদর'],
  ['কাতুয়া', 'katua', 'fatua', 'fotua', 'ফতুয়া', 'ফতুওয়া'],
  ['পলো', 'পোলো', 'polo', 'palo', 'polo shirt', 'পলো শার্ট'],
  ['টিশার্ট', 'টি-শার্ট', 'টি শার্ট', 'tshirt', 't-shirt', 't shirt', 'tshrt', 'tee', 'ড্রপসোল্ডার', 'ড্রপ শোল্ডার', 'drop shoulder', 'dropsholder'],
  ['শার্ট', 'শাট', 'শারট', 'shirt', 'shart', 'sart', 'sat', 'প্রিন্ট শাট', 'প্রিন্ট শার্ট', 'সলিড শার্ট', 'চেক শার্ট'],
  ['পাঞ্জাবি', 'পাঞ্জাবী', 'পান্জাবি', 'panjabi', 'punjabi', 'panjbi', 'পাজামা', 'pajama'],

  // Women & Traditional
  ['শাড়ি', 'শাড়ী', 'saree', 'sari', 'shari', 'sharee', 'jamdani', 'জামদানি', 'তাঁতের শাড়ী', 'হ্যান্ডপ্রিন্ট'],
  ['থ্রিপিস', 'থ্রি-পিস', 'থ্রি পিস', 'three piece', 'threepiece', '3 piece', '3pcs', '3 pcs', 'আনস্টিজ', 'আনস্টিচ', 'unstitched', 'রেডিমেড', 'readymade'],
  ['গাউন', 'কুর্তি', 'কুতি', 'কামিজ', 'gown', 'kurti', 'kuti', 'kameez', 'kamiz'],
  ['লেহেঙ্গা', 'পার্টি', 'lehenga', 'lahenga', 'party', 'western', 'ওয়েস্টার্ন', 'ড্রেস', 'dress'],
  ['ইনার', 'নাইটি', 'inner', 'nighty', 'lingerie'],
  ['বোরকা', 'বোরখা', 'আবায়া', 'borka', 'burka', 'burkha', 'borkha', 'abaya', 'সুন্নাতি'],
  ['হিজাব', 'ওড়না', 'নিকাব', 'নিকার', 'hijab', 'scarf', 'orna', 'niqab', 'nikab', 'nikar'],

  // Bottoms
  ['প্যান্ট', 'pant', 'pants', 'jeans', 'denim', 'trouser', 'trousers', 'jogger', 'joggers', 'cargo', 'gabardine', 'ডেনিম', 'জিন্স', 'ট্রাউজার', 'ট্রাউ জার', 'জগার্স', 'কার্গো'],

  // Audience & Seasons
  ['ছেলেদের', 'পুরুষ', 'জেন্টস', 'বয়েজ', 'gents', 'gent', 'men', 'mens', 'man', 'boy', 'boys'],
  ['মেয়েদের', 'মহিলা', 'লেডিস', 'গার্লস', 'women', 'womens', 'woman', 'ladies', 'lady', 'girl', 'girls'],
  ['বাচ্চাদের', 'বেবি', 'কিডস', 'baby', 'kids', 'kid', 'child', 'children', 'পরী ড্রেস'],
  ['উইন্টার', 'শীত', 'শীতের', 'winter', 'wintar', 'wintr'],

  // Footwear & Bags
  ['জুতা', 'shoe', 'shoes', 'sneaker', 'sneakers', 'loafer', 'sandal', 'স্নিকার', 'লোফার', 'স্যান্ডেল'],
  ['ব্যাগ', 'bag', 'bags', 'backpack', 'purse', 'handbag', 'ব্যাকপ্যাক', 'পার্স'],

  // Fabrics, Styles & Colors
  ['সলিড', 'solid'],
  ['কনট্রাস্ট', 'contrast'],
  ['প্রিন্ট', 'প্রিন্টেড', 'print', 'printed'],
  ['চেক', 'check', 'checked'],
  ['জিপার', 'ziper', 'zipper', 'zip'],
  ['এমব্রয়ডারি', 'এমব্রো', 'embroidery', 'embroidered'],
  ['প্রিমিয়াম', 'premium'],
  ['কটন', 'সুতি', 'cotton', 'koton'],
  ['কম্বো', 'সেট', 'combo', 'set', 'pack'],
  ['কালো', 'black', 'blck', 'kalo'],
  ['সাদা', 'white', 'wht', 'sada'],
  ['লাল', 'red', 'lal'],
  ['নীল', 'ব্লু', 'blue', 'navy', 'nevy'],
  ['সবুজ', 'green', 'grn', 'olive'],
  ['হলুদ', 'yellow', 'ylw'],
  ['গোলাপি', 'pink', 'pnk'],
  ['মেরুন', 'maroon'],
  ['অ্যাশ', 'গ্রে', 'ash', 'grey', 'gray'],
  ['পারফিউম', 'আতর', 'perfume', 'parfum', 'attar', 'ator', 'scent', 'body spray', 'bodyspray', 'স্প্রে'],
  ['কসমেটিকস', 'বিউটি', 'ক্রিম', 'সিরাম', 'cosmetics', 'cosmetic', 'beauty', 'cream', 'serum', 'facewash', 'face wash', 'lipstick', 'lotion', 'লোশন', 'ফেসওয়াশ'],
  ['সানগ্লাস', 'চশমা', 'sunglass', 'sunglasses', 'glasses', 'eyewear', 'choshma'],
  ['মানিব্যাগ', 'ওয়ালেট', 'বেল্ট', 'wallet', 'moneybag', 'money bag', 'belt'],
  ['লেদার', 'চামড়া', 'leather', 'pu leather'],
  ['ঘড়ি', 'ওয়াচ', 'স্মার্টওয়াচ', 'watch', 'smartwatch', 'smart watch', 'clock', 'ghori'],
  ['টুপি', 'ক্যাপ', 'cap', 'hat', 'beanie', 'tupi'],
  ['মাজা', 'মোজা', 'socks', 'sock', 'moja'],
  ['টিউশন', 'ব্যাগপ্যাক', 'স্কুল ব্যাগ', 'school bag', 'travel bag', 'laptop bag', 'ট্রাভেল ব্যাগ'],
  ['বেডশিট', 'চাদর', 'bedsheet', 'bed sheet', 'pillow', 'কভার'],
  ['কিচেন', 'হোম', 'kitchen', 'home', 'decor', 'organizer', 'বক্স', 'box'],
  ['নতুন', 'নিউ', 'new', 'latest', 'collection', 'কালেকশন', 'টপ', 'best', 'top'],
];

export function toAsciiDigits(input: string): string {
  return String(input || '').replace(/[০-৯]/g, (d) => BENGALI_DIGITS_MAP[d] || d);
}

export function normalizeSearchTextPreservingSpaces(input: string): string {
  let text = toAsciiDigits(String(input || '').toLowerCase().trim());
  for (const [pattern, replacement] of BENGALI_SPELLING_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }
  return text
    .replace(/[_/\\|,+&()[\]{}'"!?:;.·–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSearchText(input: string): string {
  let text = toAsciiDigits(String(input || '').toLowerCase().trim());
  for (const [pattern, replacement] of BENGALI_SEARCH_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }
  return text
    .replace(/[_/\\|,+&()[\]{}'"!?:;.·–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSearchText(input: string): string[] {
  const norm = normalizeSearchText(input);
  if (!norm) return [];
  return Array.from(new Set(norm.split(/\s+/).filter(Boolean)));
}

/**
 * Generates a phonetic consonant-focused skeleton for fuzzy cross-spelling comparison
 * across both English/Banglish typos and Bengali spelling variants.
 */
export function toPhoneticSkeleton(raw: string): string {
  const s = normalizeSearchText(raw).replace(/\s+/g, '');
  if (!s) return '';

  // Check if contains Bengali characters
  if (/[\u0980-\u09FF]/.test(s)) {
    return s
      .replace(/[ী]/g, 'ি')
      .replace(/[ূ]/g, 'ু')
      .replace(/[ৈ]/g, 'ে')
      .replace(/[ৌ]/g, 'ো')
      .replace(/[শষস]/g, 'স')
      .replace(/[জয]/g, 'জ')
      .replace(/[বভ]/g, 'ব')
      .replace(/[ড়ঢ়র]/g, 'র')
      .replace(/[ণন]/g, 'ন')
      .replace(/[তৎ]/g, 'ত')
      .replace(/[খক]/g, 'ক')
      .replace(/[ঁংঃ]/g, '')
      .replace(/[িুৃেোা্]/g, '') // consonant skeleton for Bengali fuzzy match
      .replace(/(.)\1+/g, '$1');
  }

  // English / Banglish phonetic skeleton
  const mapped = s
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'k')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'c')
    .replace(/th/g, 't')
    .replace(/gh/g, 'g')
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/ee|ea|ie|ey/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/c(?![eiy])/g, 'k')
    .replace(/z/g, 'j')
    .replace(/w/g, 'o')
    .replace(/(.)\1+/g, '$1');

  // Preserve leading vowel if word starts with vowel, strip interior vowels
  if (mapped.length <= 2) return mapped;
  return mapped[0] + mapped.slice(1).replace(/[aeiouy]/g, '');
}

/**
 * Damerau-Levenshtein edit distance (supports adjacent character transpositions).
 */
export function damerauLevenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (a === b) return 0;

  // Quick lower bound on length difference
  if (Math.abs(m - n) > 4 && Math.min(m, n) <= 6) {
    return Math.abs(m - n) + 2;
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function getBigrams(str: string): Set<string> {
  const set = new Set<string>();
  if (str.length < 2) {
    if (str) set.add(str);
    return set;
  }
  for (let i = 0; i < str.length - 1; i++) {
    set.add(str.slice(i, i + 2));
  }
  return set;
}

export function bigramDiceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const setA = getBigrams(a);
  const setB = getBigrams(b);
  let overlap = 0;
  for (const bg of setA) {
    if (setB.has(bg)) overlap++;
  }
  return (2 * overlap) / (setA.size + setB.size);
}

/**
 * Computes similarity score in [0..1] between two normalized single tokens.
 * Returns 0 when tokens are not meaningfully similar.
 */
export function computeTokenSimilarity(queryToken: string, targetToken: string): number {
  if (!queryToken || !targetToken) return 0;
  if (queryToken === targetToken) return 1;

  const qCompact = queryToken.replace(/\s+/g, '');
  const tCompact = targetToken.replace(/\s+/g, '');
  if (qCompact === tCompact) return 0.98;

  // Substring / prefix match
  if (qCompact.length >= 2 && tCompact.includes(qCompact)) {
    const ratio = qCompact.length / tCompact.length;
    return tCompact.startsWith(qCompact) ? Math.max(0.86, ratio) : Math.max(0.76, ratio);
  }
  if (tCompact.length >= 3 && qCompact.includes(tCompact)) {
    return Math.max(0.74, tCompact.length / qCompact.length);
  }

  // Only allow fuzzy matching for tokens of length >= 3
  if (qCompact.length < 3 || tCompact.length < 3) return 0;

  // Phonetic skeleton comparison
  const qSkel = toPhoneticSkeleton(qCompact);
  const tSkel = toPhoneticSkeleton(tCompact);
  if (qSkel.length >= 2 && tSkel.length >= 2) {
    if (qSkel === tSkel) return 0.84;
    if (qSkel.length >= 3 && (tSkel.includes(qSkel) || qSkel.includes(tSkel))) {
      return 0.72;
    }
    const skelDist = damerauLevenshteinDistance(qSkel, tSkel);
    const maxSkelLen = Math.max(qSkel.length, tSkel.length);
    if (skelDist <= 1 && maxSkelLen >= 3) {
      return 0.68;
    }
  }

  // Damerau-Levenshtein on normalized text
  const maxLen = Math.max(qCompact.length, tCompact.length);
  const minLen = Math.min(qCompact.length, tCompact.length);
  const dist = damerauLevenshteinDistance(qCompact, tCompact);
  const maxAllowedDist = maxLen <= 4 ? 1 : maxLen <= 7 ? 2 : 3;

  if (dist <= maxAllowedDist && minLen >= 3) {
    const levSim = 1 - dist / maxLen;
    if (levSim >= 0.45) {
      return Math.min(0.8, levSim * 0.92);
    }
  }

  // Bigram Dice fallback for longer misspelled words
  if (minLen >= 4) {
    const dice = bigramDiceSimilarity(qCompact, tCompact);
    if (dice >= 0.52) {
      return Math.min(0.72, dice * 0.85);
    }
  }

  return 0;
}

// Precompute normalized synonym dictionary entries once for fast lookup & fuzzy correction
interface NormalizedSynonymEntry {
  groupIndex: number;
  term: string;
  compact: string;
  skeleton: string;
}

const NORMALIZED_SYNONYM_GROUPS: string[][] = BILINGUAL_SYNONYM_GROUPS.map((grp) =>
  Array.from(new Set(grp.map((item) => normalizeSearchText(item)).filter(Boolean)))
);

const SYNONYM_VOCAB: NormalizedSynonymEntry[] = [];
NORMALIZED_SYNONYM_GROUPS.forEach((grp, groupIndex) => {
  grp.forEach((term) => {
    SYNONYM_VOCAB.push({
      groupIndex,
      term,
      compact: term.replace(/\s+/g, ''),
      skeleton: toPhoneticSkeleton(term),
    });
  });
});

/**
 * Returns direct synonym variants AND fuzzy-corrected synonym group terms if a user
 * misspelled a known word (e.g. "hedphne" -> "headphone", "headphones", "হেডফোন").
 */
export function getTokenVariantsSmart(token: string): {
  exactVariants: string[];
  fuzzyVariants: string[];
} {
  const normalized = normalizeSearchText(token);
  if (!normalized) return { exactVariants: [], fuzzyVariants: [] };

  const compact = normalized.replace(/\s+/g, '');
  const exactSet = new Set<string>([normalized]);
  if (compact && compact !== normalized) exactSet.add(compact);

  const fuzzySet = new Set<string>();
  const matchedExactGroups = new Set<number>();

  // 1. Exact or substring match against synonym dictionary
  for (const entry of SYNONYM_VOCAB) {
    if (
      entry.term === normalized ||
      entry.compact === compact ||
      (normalized.length >= 3 && (entry.term.includes(normalized) || entry.compact.includes(compact)))
    ) {
      matchedExactGroups.add(entry.groupIndex);
    }
  }

  for (const gIdx of matchedExactGroups) {
    for (const item of NORMALIZED_SYNONYM_GROUPS[gIdx]) {
      exactSet.add(item);
      const itemCompact = item.replace(/\s+/g, '');
      if (itemCompact) exactSet.add(itemCompact);
    }
  }

  // 2. If no exact group matched and token is >= 3 chars, check fuzzy similarity against dictionary
  if (matchedExactGroups.size === 0 && compact.length >= 3) {
    const scoredGroups = new Map<number, number>();
    for (const entry of SYNONYM_VOCAB) {
      // Compare both full term and individual words inside multi-word dictionary terms
      const sim = computeTokenSimilarity(normalized, entry.term);
      if (sim >= 0.58) {
        const prev = scoredGroups.get(entry.groupIndex) || 0;
        if (sim > prev) scoredGroups.set(entry.groupIndex, sim);
      }
    }

    const bestGroups = Array.from(scoredGroups.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2);

    for (const [gIdx] of bestGroups) {
      for (const item of NORMALIZED_SYNONYM_GROUPS[gIdx]) {
        fuzzySet.add(item);
        const itemCompact = item.replace(/\s+/g, '');
        if (itemCompact) fuzzySet.add(itemCompact);
      }
    }
  }

  return {
    exactVariants: Array.from(exactSet),
    fuzzyVariants: Array.from(fuzzySet),
  };
}

/**
 * Generates expanded search terms for Supabase DB `.or(...)` queries,
 * prioritizing full phrases and direct user tokens BEFORE synonym/fuzzy expansions
 * so multi-word queries never lose words during truncation.
 */
export function expandQueryTermsForDb(
  rawQuery: string,
  maxTerms = 14,
  options: { includeShortPrefixes?: boolean } = {}
): string[] {
  const clean = toAsciiDigits(String(rawQuery || '').trim()).replace(/[,%()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const terms = new Set<string>();
  const spacedPreserved = normalizeSearchTextPreservingSpaces(clean);
  const normalized = normalizeSearchText(clean);

  // 1. Always add full phrases first (raw, spaced-normalized, and compound-normalized)
  if (clean.length >= 2) terms.add(clean);
  if (spacedPreserved && spacedPreserved.length >= 2) terms.add(spacedPreserved);
  if (normalized && normalized.length >= 2) terms.add(normalized);

  // 2. Add ALL direct tokens (both spaced-preserved and compound-collapsed) BEFORE synonyms
  const rawSpacedTokens = spacedPreserved ? spacedPreserved.split(/\s+/).filter(Boolean) : [];
  const collapsedTokens = tokenizeSearchText(clean);
  const allDirectTokens = Array.from(new Set([...rawSpacedTokens, ...collapsedTokens]));

  for (const tok of allDirectTokens.slice(0, 6)) {
    if (tok.length >= 2) terms.add(tok);
  }

  // 3. Add synonym expansions balanced across tokens (2-3 top variants per token)
  const variantPool: string[] = [];
  for (const tok of allDirectTokens.slice(0, 4)) {
    const { exactVariants, fuzzyVariants } = getTokenVariantsSmart(tok);
    for (const v of exactVariants.slice(0, 4)) {
      if (v.length >= 2) variantPool.push(v);
    }
    for (const v of fuzzyVariants.slice(0, 3)) {
      if (v.length >= 2) variantPool.push(v);
    }
  }
  for (const v of variantPool) {
    if (terms.size >= maxTerms) break;
    terms.add(v);
  }

  // 4. Optional short 3-char prefixes strictly for typo fallback phase (never primary DB OR)
  if (options.includeShortPrefixes) {
    for (const tok of allDirectTokens.slice(0, 4)) {
      if (terms.size >= maxTerms) break;
      if (tok.length >= 5) {
        terms.add(tok.slice(0, 3));
      }
    }
  }

  return Array.from(terms)
    .map((t) => t.replace(/[,%()]/g, ' ').trim())
    .filter((t) => t.length >= 2)
    .slice(0, maxTerms);
}

/**
 * Scores a single text field against a query (full phrase + tokens + synonyms + fuzzy similarity).
 */
function scoreTextAgainstQuery(
  rawText: string,
  rawQuery: string,
  queryTokens: string[],
  tokenVariantList: Array<{ token: string; exact: string[]; fuzzy: string[] }>
): { score: number; matchKind: 'exact' | 'synonym' | 'similar' | 'none' } {
  const normText = normalizeSearchText(rawText);
  if (!normText) return { score: 0, matchKind: 'none' };

  const normQuery = normalizeSearchText(rawQuery);
  const compactText = normText.replace(/\s+/g, '');
  const compactQuery = normQuery.replace(/\s+/g, '');

  // 1. Direct phrase inclusion
  if (normQuery && (normText.includes(normQuery) || (compactQuery.length >= 3 && compactText.includes(compactQuery)))) {
    const starts = normText.startsWith(normQuery) ? 12 : 0;
    return { score: 100 + starts, matchKind: 'exact' };
  }

  const textWords = normText.split(/\s+/).filter(Boolean);
  let matchedCount = 0;
  let totalTokenScore = 0;
  let bestKind: 'exact' | 'synonym' | 'similar' | 'none' = 'none';

  for (const item of tokenVariantList) {
    let bestTokenScore = 0;
    let tokenKind: 'exact' | 'synonym' | 'similar' | 'none' = 'none';

    // Direct token inclusion
    if (normText.includes(item.token) || (item.token.length >= 3 && compactText.includes(item.token))) {
      bestTokenScore = 88;
      tokenKind = 'exact';
    }

    // Synonym inclusion (exact group)
    if (bestTokenScore < 80) {
      for (const variant of item.exact) {
        if (variant.length < 2) continue;
        if (normText.includes(variant)) {
          bestTokenScore = Math.max(bestTokenScore, variant === item.token ? 88 : 74);
          tokenKind = variant === item.token ? 'exact' : 'synonym';
          break;
        }
      }
    }

    // Fuzzy-corrected synonym inclusion (e.g., typo "hedphne" -> "headphone" in text)
    if (bestTokenScore < 68 && item.fuzzy.length > 0) {
      for (const variant of item.fuzzy) {
        if (variant.length < 2) continue;
        if (normText.includes(variant)) {
          bestTokenScore = Math.max(bestTokenScore, 64);
          if (tokenKind === 'none') tokenKind = 'similar';
          break;
        }
      }
    }

    // Word-by-word & adjacent 2-word fuzzy / phonetic / edit-distance similarity against actual text words
    if (bestTokenScore < 62 && item.token.length >= 3) {
      for (let i = 0; i < textWords.length; i++) {
        const word = textWords[i];
        const sim = computeTokenSimilarity(item.token, word);
        if (sim >= 0.5) {
          const pts = Math.round(sim * 68);
          if (pts > bestTokenScore) {
            bestTokenScore = pts;
            tokenKind = sim >= 0.88 ? 'exact' : 'similar';
          }
        }
        // Check adjacent word pair merged (e.g. "powerbnk" vs "power bank", "tshrt" vs "t shirt")
        if (i + 1 < textWords.length) {
          const mergedPair = `${word}${textWords[i + 1]}`;
          const pairSim = computeTokenSimilarity(item.token, mergedPair);
          if (pairSim >= 0.55) {
            const pts = Math.round(pairSim * 68);
            if (pts > bestTokenScore) {
              bestTokenScore = pts;
              tokenKind = pairSim >= 0.88 ? 'exact' : 'similar';
            }
          }
        }
      }
    }

    if (bestTokenScore > 0) {
      matchedCount++;
      totalTokenScore += bestTokenScore;
      if (
        tokenKind === 'exact' ||
        (tokenKind === 'synonym' && bestKind !== 'exact') ||
        (tokenKind === 'similar' && bestKind === 'none')
      ) {
        bestKind = tokenKind;
      }
    }
  }

  if (matchedCount === 0) {
    // Last check: whole compact query vs each word (handles missing space typos like "powerbank" vs "power bank")
    if (compactQuery.length >= 4) {
      const sim = computeTokenSimilarity(compactQuery, compactText);
      if (sim >= 0.55) {
        return { score: Math.round(sim * 65), matchKind: 'similar' };
      }
    }
    return { score: 0, matchKind: 'none' };
  }

  const coverageBonus = queryTokens.length > 1 ? (matchedCount / queryTokens.length) * 28 : 0;
  const avgScore = totalTokenScore / queryTokens.length;
  return {
    score: Math.round(avgScore + coverageBonus),
    matchKind: bestKind,
  };
}

export interface SmartCategorySearchResult {
  categories: MainCategorySection[];
  isFuzzyMatch: boolean;
  matchedCategoryIds: string[];
  matchedSubcategoryIds: string[];
}

/**
 * Searches main categories & subcategories with bilingual synonyms and fuzzy/typo tolerance.
 */
export function searchCategoriesSmart(
  categories: MainCategorySection[],
  rawQuery: string
): SmartCategorySearchResult {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) {
    return {
      categories,
      isFuzzyMatch: false,
      matchedCategoryIds: [],
      matchedSubcategoryIds: [],
    };
  }

  const queryTokens = tokenizeSearchText(trimmed);
  if (queryTokens.length === 0) {
    return {
      categories,
      isFuzzyMatch: false,
      matchedCategoryIds: [],
      matchedSubcategoryIds: [],
    };
  }

  const tokenVariantList = queryTokens.map((token) => {
    const { exactVariants, fuzzyVariants } = getTokenVariantsSmart(token);
    return { token, exact: exactVariants, fuzzy: fuzzyVariants };
  });

  const scoredCats: Array<{
    cat: MainCategorySection;
    score: number;
    hasDirectOrSynonym: boolean;
  }> = [];

  const matchedCatIds: string[] = [];
  const matchedSubIds: string[] = [];

  for (const cat of categories) {
    const catTitle = `${cat.nameBn || ''} ${cat.name || ''}`.trim();
    const catHit = scoreTextAgainstQuery(catTitle, trimmed, queryTokens, tokenVariantList);

    const scoredSubs = (cat.subcategories || [])
      .map((sub) => {
        const subText = `${sub.name || ''} ${sub.slug || ''}`.trim();
        const subHit = scoreTextAgainstQuery(subText, trimmed, queryTokens, tokenVariantList);
        return { sub, score: subHit.score, matchKind: subHit.matchKind };
      })
      .filter((item) => item.score >= 34)
      .sort((a, b) => b.score - a.score);

    const bestSubScore = scoredSubs.length > 0 ? scoredSubs[0].score : 0;
    const catMatchesStrong = catHit.score >= 40;

    if (catMatchesStrong || scoredSubs.length > 0) {
      if (catMatchesStrong) matchedCatIds.push(cat.id);
      scoredSubs.forEach((s) => matchedSubIds.push(s.sub.id));

      const effectiveSubs =
        catHit.score >= 75 && scoredSubs.length === 0
          ? cat.subcategories
          : scoredSubs.length > 0
          ? scoredSubs.map((s) => s.sub)
          : cat.subcategories;

      const hasDirectOrSynonym =
        catHit.matchKind === 'exact' ||
        catHit.matchKind === 'synonym' ||
        scoredSubs.some((s) => s.matchKind === 'exact' || s.matchKind === 'synonym');

      scoredCats.push({
        cat: {
          ...cat,
          subcategories: effectiveSubs,
        },
        score: Math.max(catHit.score, bestSubScore),
        hasDirectOrSynonym,
      });
    }
  }

  scoredCats.sort((a, b) => b.score - a.score);

  const anyDirect = scoredCats.some((c) => c.hasDirectOrSynonym);
  return {
    categories: scoredCats.map((c) => c.cat),
    isFuzzyMatch: scoredCats.length > 0 && !anyDirect,
    matchedCategoryIds: matchedCatIds,
    matchedSubcategoryIds: matchedSubIds,
  };
}

export type ProductMatchKind = 'exact' | 'keyword' | 'synonym' | 'similar' | 'none';

export interface ProductSearchScore {
  score: number;
  matchKind: ProductMatchKind;
}

export type SearchableProductLike = Partial<CatalogProduct> & {
  id: string;
  name: string;
  code?: string;
  slug?: string;
  description?: string;
  main_category_name?: string;
  subcategory_name?: string;
  category_name?: string;
  sub_category?: string;
  colors?: string[];
  sizes?: string[];
  unit?: string;
  sort_order?: number;
  created_at?: string;
};

/**
 * Scores a single product against a search query across:
 * - Product Name
 * - SKU / Code
 * - Description (Keywords!)
 * - Category & Subcategory names
 * - Colors, Sizes, Slug
 * With synonym expansion and typo/similar-word fallback.
 */
export function scoreProductMatch(product: SearchableProductLike, rawQuery: string): ProductSearchScore {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return { score: 1, matchKind: 'exact' };

  const queryTokens = tokenizeSearchText(trimmed);
  if (queryTokens.length === 0) return { score: 0, matchKind: 'none' };

  const cleanCodeNeedle = toAsciiDigits(trimmed).replace(/^#/, '').replace(/\s+/g, '').toUpperCase();
  const cleanProdCode = toAsciiDigits(product.code || '').replace(/^#/, '').replace(/\s+/g, '').toUpperCase();

  // 1. Exact > prefix > contains SKU/Code check
  if (cleanCodeNeedle && cleanProdCode) {
    if (cleanProdCode === cleanCodeNeedle) {
      return { score: 1000, matchKind: 'exact' };
    }
    if (cleanProdCode.startsWith(cleanCodeNeedle)) {
      return { score: 850, matchKind: 'exact' };
    }
    if (cleanProdCode.includes(cleanCodeNeedle)) {
      return { score: 700, matchKind: 'exact' };
    }
  }

  const tokenVariantList = queryTokens.map((token) => {
    const { exactVariants, fuzzyVariants } = getTokenVariantsSmart(token);
    return { token, exact: exactVariants, fuzzy: fuzzyVariants };
  });

  const nameText = product.name || '';
  const descText = product.description || '';
  const categoryText = [
    product.main_category_name,
    product.categoryName,
    product.category_name,
    product.subcategory_name,
    product.subcategoryName,
    product.sub_category,
  ]
    .filter(Boolean)
    .join(' ');
  const attributesText = [
    ...(Array.isArray(product.colors) ? product.colors : []),
    ...(Array.isArray(product.sizes) ? product.sizes : []),
    product.unit,
    product.slug,
  ]
    .filter(Boolean)
    .join(' ');

  const nameHit = scoreTextAgainstQuery(nameText, trimmed, queryTokens, tokenVariantList);
  const descHit = scoreTextAgainstQuery(descText, trimmed, queryTokens, tokenVariantList);
  const catHit = scoreTextAgainstQuery(categoryText, trimmed, queryTokens, tokenVariantList);
  const attrHit = scoreTextAgainstQuery(attributesText, trimmed, queryTokens, tokenVariantList);

  // Combined multi-field token coverage (so e.g. "black hoodie" matches "black" in colors/desc + "hoodie" in name/cat!)
  const combinedAll = `${nameText} ${categoryText} ${descText} ${attributesText}`;
  const combinedHit =
    queryTokens.length > 1
      ? scoreTextAgainstQuery(combinedAll, trimmed, queryTokens, tokenVariantList)
      : { score: 0, matchKind: 'none' as const };

  const weightedName = nameHit.score * 1.25;
  const weightedCat = catHit.score * 0.95;
  const weightedDesc = descHit.score * 0.9;
  const weightedAttr = attrHit.score * 0.85;
  const weightedCombined = combinedHit.score * 1.05;

  const trimmedLower = trimmed.toLowerCase();
  const prodNameLower = nameText.trim().toLowerCase();
  const exactNameBoost =
    prodNameLower === trimmedLower
      ? 550
      : prodNameLower.startsWith(trimmedLower)
        ? 450
        : prodNameLower.includes(trimmedLower)
          ? 350
          : 0;

  let bestScore = Math.max(exactNameBoost, weightedName, weightedCat, weightedDesc, weightedAttr, weightedCombined);

  // Also check fuzzy SKU similarity for wrong digits/codes (e.g. 150319 -> 150311)
  if (bestScore < 35 && cleanCodeNeedle.length >= 3 && cleanProdCode.length >= 3) {
    const codeDist = damerauLevenshteinDistance(cleanCodeNeedle, cleanProdCode);
    if (codeDist <= 2 && Math.max(cleanCodeNeedle.length, cleanProdCode.length) >= 4) {
      bestScore = Math.max(bestScore, 58 - codeDist * 10);
    }
  }

  if (bestScore < 34) {
    return { score: 0, matchKind: 'none' };
  }

  let matchKind: ProductMatchKind = 'similar';
  if (nameHit.matchKind === 'exact') {
    matchKind = 'exact';
  } else if (descHit.matchKind === 'exact' || attrHit.matchKind === 'exact' || catHit.matchKind === 'exact') {
    matchKind = 'keyword';
  } else if (
    nameHit.matchKind === 'synonym' ||
    descHit.matchKind === 'synonym' ||
    catHit.matchKind === 'synonym' ||
    combinedHit.matchKind === 'synonym'
  ) {
    matchKind = 'synonym';
  }

  return {
    score: Math.round(bestScore),
    matchKind,
  };
}

export interface RankedProductsResult<T extends SearchableProductLike> {
  products: T[];
  isSimilarFallback: boolean;
}

/**
 * Filters and ranks products by relevance score (exact > keyword > synonym > similar-word).
 */
export function filterAndRankProducts<T extends SearchableProductLike>(
  products: T[],
  rawQuery: string,
  options: { preserveOrderIfSorted?: boolean } = {}
): RankedProductsResult<T> {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) {
    return { products, isSimilarFallback: false };
  }

  const scored: Array<{ item: T; score: number; matchKind: ProductMatchKind }> = [];
  for (const item of products) {
    const res = scoreProductMatch(item, trimmed);
    if (res.score > 0 && res.matchKind !== 'none') {
      scored.push({ item, score: res.score, matchKind: res.matchKind });
    }
  }

  if (!options.preserveOrderIfSorted) {
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return compareProductSearchTieBreaker(a.item, b.item);
    });
  }

  const hasDirectMatch = scored.some((s) => s.matchKind !== 'similar');
  return {
    products: scored.map((s) => s.item),
    isSimilarFallback: scored.length > 0 && !hasDirectMatch,
  };
}
