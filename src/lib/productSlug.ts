/**
 * Readable, collision-free product URL slug utilities.
 * Format: /products/<kebab-slug>-<short-8-hex-id>
 * Example: /products/mens-black-punjabi-31ca40da
 */

const BANGLA_DIGITS: Record<string, string> = {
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

const BANGLA_VOWELS: Record<string, string> = {
  'অ': 'o',
  'আ': 'a',
  'ই': 'i',
  'ঈ': 'ee',
  'উ': 'u',
  'ঊ': 'oo',
  'ঋ': 'ri',
  'এ': 'e',
  'ঐ': 'oi',
  'ও': 'o',
  'ঔ': 'ou',
};

const BANGLA_SIGNS: Record<string, string> = {
  'া': 'a',
  'ি': 'i',
  'ী': 'ee',
  'ু': 'u',
  'ূ': 'oo',
  'ৃ': 'ri',
  'ে': 'e',
  'ৈ': 'oi',
  'ো': 'o',
  'ৌ': 'ou',
  'ং': 'ng',
  'ঃ': 'h',
  'ঁ': '',
  '্': '',
  'ৎ': 't',
  'ড়': 'r',
  'ঢ়': 'rh',
  'য়': 'y',
};

const BANGLA_CONSONANTS: Record<string, string> = {
  'ক': 'k',
  'খ': 'kh',
  'গ': 'g',
  'ঘ': 'gh',
  'ঙ': 'ng',
  'চ': 'ch',
  'ছ': 'chh',
  'জ': 'j',
  'ঝ': 'jh',
  'ঞ': 'n',
  'ট': 't',
  'ঠ': 'th',
  'ড': 'd',
  'ঢ': 'dh',
  'ণ': 'n',
  'ত': 't',
  'থ': 'th',
  'দ': 'd',
  'ধ': 'dh',
  'ন': 'n',
  'প': 'p',
  'ফ': 'f',
  'ব': 'b',
  'ভ': 'bh',
  'ম': 'm',
  'য': 'j',
  'র': 'r',
  'ল': 'l',
  'শ': 'sh',
  'ষ': 'sh',
  'স': 's',
  'হ': 'h',
  'য়': 'y',
  'ড়': 'r',
  'ঢ়': 'rh',
};

const BANGLA_CONJUNCTS: Array<[string, string]> = [
  ['ক্ষ', 'kkh'],
  ['জ্ঞ', 'gg'],
  ['ঞ্জ', 'nj'],
  ['ঞ্চ', 'nch'],
  ['ঙ্ক', 'nk'],
  ['ঙ্গ', 'ng'],
  ['ন্ত', 'nt'],
  ['ন্দ', 'nd'],
  ['ন্ধ', 'ndh'],
  ['ম্প', 'mp'],
  ['ম্ব', 'mb'],
  ['স্ত', 'st'],
  ['স্থ', 'sth'],
  ['স্প', 'sp'],
  ['স্ব', 'sw'],
  ['ত্র', 'tr'],
  ['শ্র', 'shr'],
  ['প্র', 'pr'],
  ['ব্র', 'br'],
  ['গ্র', 'gr'],
  ['ক্র', 'kr'],
  ['দ্র', 'dr'],
  ['ভ্র', 'bhr'],
];

export function transliterateBanglaToLatin(input: string): string {
  // Compose base + nukta (e.g., ড + ় -> ড়) even when NFC leaves NFD sequences or mixed ZWNJ/ZWJ
  const normalized = (input || '')
    .normalize('NFC')
    .replace(/[\u200c\u200d]/g, '')
    .replace(/ড\u09bc/g, 'ড়')
    .replace(/ঢ\u09bc/g, 'ঢ়')
    .replace(/য\u09bc/g, 'য়')
    .replace(/ড়/g, 'ড়')
    .replace(/ঢ়/g, 'ঢ়')
    .replace(/য়/g, 'য়')
    .replace(/\u09bc/g, '');

  let out = '';

  for (let i = 0; i < normalized.length; i++) {
    // Check known 3-char conjuncts first
    const three = normalized.slice(i, i + 3);
    const conjunctMatch = BANGLA_CONJUNCTS.find(([seq]) => seq === three);
    if (conjunctMatch) {
      out += conjunctMatch[1];
      i += 2;
      continue;
    }

    const ch = normalized[i];
    if (BANGLA_DIGITS[ch] !== undefined) {
      out += BANGLA_DIGITS[ch];
      continue;
    }
    if (BANGLA_VOWELS[ch] !== undefined) {
      out += BANGLA_VOWELS[ch];
      continue;
    }
    if (ch === '্') {
      const next = normalized[i + 1];
      if (next === 'য') {
        // য-ফলা (jophola) -> 'y' (or 'ya' if followed by া handled in next iter)
        out += 'y';
        i += 1;
      } else if (next === 'র') {
        out += 'r';
        i += 1;
      } else if (next === 'ব') {
        out += 'w';
        i += 1;
      }
      continue;
    }
    if (BANGLA_SIGNS[ch] !== undefined) {
      out += BANGLA_SIGNS[ch];
      continue;
    }
    if (BANGLA_CONSONANTS[ch] !== undefined) {
      out += BANGLA_CONSONANTS[ch];
      const next = normalized[i + 1];
      const isNextViramaOrSign =
        next === '্' || (next !== undefined && BANGLA_SIGNS[next] !== undefined);
      const isWordEnd =
        !next || /[\s\-_,./()[\]{}:;!?|]/.test(next);
      // Insert implicit vowel 'o' inside Bengali consonant clusters when not followed by kar/virama
      if (!isNextViramaOrSign && !isWordEnd && BANGLA_CONSONANTS[next] !== undefined) {
        out += 'o';
      }
      continue;
    }
    out += ch;
  }

  return out;
}

export function slugifyProductName(name?: string | null, maxLength = 60): string {
  const transliterated = transliterateBanglaToLatin(String(name || ''))
    .toLowerCase()
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!transliterated) return 'product';
  if (transliterated.length <= maxLength) return transliterated;

  const sliced = transliterated.slice(0, maxLength).replace(/-+$/g, '');
  const lastHyphen = sliced.lastIndexOf('-');
  if (lastHyphen > 24) {
    return sliced.slice(0, lastHyphen);
  }
  return sliced || 'product';
}

export function shortIdFromUuid(id?: string | null): string {
  const clean = String(id || '').trim().toLowerCase();
  if (!clean) return '';
  const hexMatch = clean.match(/^([0-9a-f]{8})-[0-9a-f]{4}-/);
  if (hexMatch) return hexMatch[1];
  const compact = clean.replace(/[^a-z0-9]/g, '');
  return compact.slice(0, 8);
}

export function buildProductSlug(product: { id?: string | null; name?: string | null }): string {
  const baseSlug = slugifyProductName(product?.name);
  const shortId = shortIdFromUuid(product?.id);
  if (!shortId) return baseSlug;
  return `${baseSlug}-${shortId}`;
}

export function buildProductPath(
  product: { id?: string | null; name?: string | null },
  isDashboard = false
): string {
  const slug = buildProductSlug(product);
  const prefix = isDashboard ? '/dashboard/products' : '/products';
  return `${prefix}/${encodeURIComponent(slug)}`;
}

export interface ParsedProductRouteParam {
  raw: string;
  isFullUuid: boolean;
  fullUuid?: string;
  shortId?: string;
  slugPart?: string;
}

const FULL_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_WITH_SHORT_ID_REGEX = /^(?:(.+)-)?([0-9a-f]{8})$/i;

export function parseProductRouteParam(param: string): ParsedProductRouteParam {
  let raw = String(param || '').trim();
  try {
    raw = decodeURIComponent(raw).trim();
  } catch {
    // Use raw value if malformed URI sequence
  }

  if (FULL_UUID_REGEX.test(raw)) {
    const lower = raw.toLowerCase();
    return {
      raw,
      isFullUuid: true,
      fullUuid: lower,
      shortId: lower.slice(0, 8),
    };
  }

  const slugMatch = raw.match(SLUG_WITH_SHORT_ID_REGEX);
  if (slugMatch) {
    return {
      raw,
      isFullUuid: false,
      slugPart: slugMatch[1] || '',
      shortId: slugMatch[2].toLowerCase(),
    };
  }

  return {
    raw,
    isFullUuid: false,
  };
}

export function uuidPrefixRange(hex8: string): { min: string; max: string } | null {
  const clean = String(hex8 || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(clean)) return null;
  return {
    min: `${clean}-0000-0000-0000-000000000000`,
    max: `${clean}-ffff-ffff-ffff-ffffffffffff`,
  };
}
