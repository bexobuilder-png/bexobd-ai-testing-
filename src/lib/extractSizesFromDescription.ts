const LETTER_SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'] as const;

const VALID_LETTER_SIZES = new Set<string>([
  'XXS',
  'XS',
  'S',
  'M',
  'L',
  'XL',
  'XXL',
  'XXXL',
  '2XL',
  '3XL',
  '4XL',
  '5XL',
  '6XL',
  '7XL',
  '8XL',
]);

const BED_SIZE_MAP: Record<string, string> = {
  single: 'Single',
  'semi double': 'Semi Double',
  'semi-double': 'Semi Double',
  double: 'Double',
  queen: 'Queen',
  king: 'King',
  'super king': 'Super King',
};

const BENGALI_LETTER_SIZE_MAP: Record<string, string> = {
  'এক্সএস': 'XS',
  'এস': 'S',
  'এম': 'M',
  'এল': 'L',
  'এক্সএল': 'XL',
  'এক্সএক্সএল': 'XXL',
  'এক্স এক্স এল': 'XXL',
  'ডাবল এক্সএল': 'XXL',
  '2এক্সএল': 'XXL',
  '২এক্সএল': 'XXL',
  'থ্রি এক্সএল': '3XL',
  '3এক্সএল': '3XL',
  '৩এক্সএল': '3XL',
  '4এক্সএল': '4XL',
  '৪এক্সএল': '4XL',
};

const BENGALI_DIGITS: Record<string, string> = {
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

const NUMBER_WORD_MAP: Record<string, number> = {
  'শূন্য': 0,
  'এক': 1,
  'দুই': 2,
  'দু': 2,
  'তিন': 3,
  'চার': 4,
  'পাঁচ': 5,
  'পাচ': 5,
  'ছয়': 6,
  'ছয়': 6,
  'সাত': 7,
  'আট': 8,
  'নয়': 9,
  'নয়': 9,
  'দশ': 10,
  'এগারো': 11,
  'এগার': 11,
  'বারো': 12,
  'বার': 12,
  'তেরো': 13,
  'তের': 13,
  'চৌদ্দ': 14,
  'পনেরো': 15,
  'পনের': 15,
  'ষোলো': 16,
  'ষোল': 16,
  'সতেরো': 17,
  'আঠারো': 18,
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
};

const FREE_SIZE_PHRASE_PATTERN =
  '(?:free\\s*[-–—]?\\s*size|freesize|one\\s*[-–—]?\\s*size|onesize|all\\s*[-–—]?\\s*size|(?:ফ্রি|ফ্রী|প্রি|প্রী)\\s*[-–—]?\\s*সাইজ|(?:ফ্রি|ফ্রী|প্রি|প্রী)সাইজ|(?:ওয়ান|ওয়ান|অল)\\s*[-–—]?\\s*সাইজ)';

const FREE_SIZE_EXACT_REGEX = new RegExp(`^${FREE_SIZE_PHRASE_PATTERN}$`, 'i');

const FREE_SIZE_STANDALONE_REGEX = new RegExp(
  `(?:^|[\\s•✅✔📌🔹🔸\\-–—:|/,(])${FREE_SIZE_PHRASE_PATTERN}(?:$|[\\s.,!?;:)/।])`,
  'im'
);

const MEASUREMENT_KEYWORD_REGEX =
  /(?:^|[\s(\-:ঃ=,./])(?:chest|length|long|body|waist|hip|shoulder|sleeve|bust|inseam|width|height|thigh|neck|collar|size|বডি|বুক|চেস্ট|লম্বা|দৈর্ঘ্য|কোমর|ঝুল|হাতা|কাঁধ|হিপ|ঘের|কলার|ইঞ্চি|inch|inches|cm)(?:$|[\s)\-:ঃ=,."”\d])/i;

function toAsciiDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => BENGALI_DIGITS[ch] ?? ch);
}

function parseSmallNumberToken(raw: string): number | null {
  const cleaned = toAsciiDigits(raw).trim().toLowerCase();
  if (!cleaned) return null;
  if (/^\d{1,2}$/.test(cleaned)) {
    return Number(cleaned);
  }
  if (Object.prototype.hasOwnProperty.call(NUMBER_WORD_MAP, cleaned)) {
    return NUMBER_WORD_MAP[cleaned];
  }
  return null;
}

function cleanLinePrefix(line: string): string {
  // Remove leading bullets, emojis, variation selectors, numbering symbols, and whitespace
  return line
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .trim();
}

function isMeasurementChartHeader(cleanedLine: string): boolean {
  const withoutUnitParens = cleanedLine
    .replace(/\((?:in\s*)?(?:inch(?:es)?|cm|ইঞ্চি|সেমি)[^)]*\)\s*$/i, '')
    .trim();

  return /^(?:(?:product\s+)?size\s*(?:measurement|measurements|chart|guide|details|detail|table|info)|(?:product\s+)?measurements?|সাইজ\s*(?:চার্ট|মেজারমেন্ট|মাপ|তালিকা|ডিটেইলস?|বিবরণ|ইনফো|গাইড)|বডি\s*মেজারমেন্ট|মেজারমেন্ট\s*(?:চার্ট|তালিকা)?|মাপের\s*তালিকা)\s*[:：\u0983\-–—]?\s*$/i.test(
    withoutUnitParens
  );
}

function parseAgeSizeToken(rawToken: string, maxYearSpan = 10): string | null {
  const normalized = toAsciiDigits(rawToken)
    .replace(/["""''`()[\]{}।.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return null;

  // Reject tokens containing unit/price/fabric markers unrelated to age
  if (/(?:gsm|tk|৳|টাকা|gm|kg|ml|cm|mm|ft|inch|inches|pcs|পিস|%|\+)/i.test(normalized)) {
    return null;
  }

  // Newborn variants
  if (/^(?:nb|new\s*born|নিউ\s*বর্ন|নিউবর্ন)$/i.test(normalized)) {
    return 'Newborn';
  }

  const numTokenPattern = '(\\d{1,2}|[\\p{L}\\p{M}]{1,12})';

  // Age range with explicit unit at end or both sides:
  // e.g. "3-4Y", "9-10Y", "6-12M", "3-4 Years", "3 to 4 Years",
  // "৩-৪ বছর", "৩ বছর থেকে ৪ বছর", "এক বছর থেকে দুই বছর", "ছয় মাস থেকে বারো মাস"
  const ageRangeRegex = new RegExp(
    `^${numTokenPattern}(?:\\s*(?:y|yr|yrs|year|years|m|mo|mos|month|months|বছর(?:ের)?|মাস(?:ের)?))?\\s*(?:[-–—]|to|থেকে)\\s*${numTokenPattern}\\s*(y|yr|yrs|year|years|m|mo|mos|month|months|বছর(?:ের)?|মাস(?:ের)?)(?:\\s*(?:বয়সী|বয়সী|বেবি|বাচ্চা))?$`,
    'iu'
  );
  const rangeMatch = normalized.match(ageRangeRegex);
  if (rangeMatch) {
    const start = parseSmallNumberToken(rangeMatch[1]);
    const end = parseSmallNumberToken(rangeMatch[2]);
    const unitRaw = rangeMatch[3].toLowerCase();
    const isMonth = unitRaw.startsWith('m') || unitRaw.startsWith('মাস');
    const unitSuffix = isMonth ? 'M' : 'Y';

    if (
      start !== null &&
      end !== null &&
      start <= end &&
      (isMonth ? end <= 36 : end <= 18 && end - start <= maxYearSpan)
    ) {
      return start === end ? `${start}${unitSuffix}` : `${start}-${end}${unitSuffix}`;
    }
  }

  // Single age token: e.g. "2Y", "2 Years", "২ বছর", "দুই বছর", "6M", "6 Months", "৬ মাস"
  const singleAgeRegex = new RegExp(
    `^${numTokenPattern}\\s*(y|yr|yrs|year|years|m|mo|mos|month|months|বছর|মাস)$`,
    'iu'
  );
  const singleMatch = normalized.match(singleAgeRegex);
  if (singleMatch) {
    const num = parseSmallNumberToken(singleMatch[1]);
    const unitRaw = singleMatch[2].toLowerCase();
    const isMonth = unitRaw.startsWith('m') || unitRaw.startsWith('মাস');
    if (num !== null && (isMonth ? num >= 1 && num <= 36 : num >= 1 && num <= 18)) {
      return `${num}${isMonth ? 'M' : 'Y'}`;
    }
  }

  return null;
}

function extractAgeTokensFromPhrase(text: string, maxYearSpan = 10): string[] {
  const ascii = toAsciiDigits(text).trim();
  if (!ascii) return [];

  const numOrWord = '(?:\\d{1,2}|এক|দুই|দু|তিন|চার|পাঁচ|পাচ|ছয়|ছয়|সাত|আট|নয়|নয়|দশ|এগারো|এগার|বারো|বার|তেরো|তের|চৌদ্দ|পনেরো|পনের|ষোলো|ষোল|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
  const unitPat = '(?:y|yr|yrs|year|years|m|mo|mos|month|months|বছর|মাস)';

  const globalAgePattern = new RegExp(
    `(?:${numOrWord}(?:\\s*${unitPat})?\\s*(?:[-–—]|to|থেকে)\\s*${numOrWord}\\s*${unitPat}|${numOrWord}\\s*${unitPat}|\\bnew\\s*born\\b|নিউ\\s*বর্ন|নিউবর্ন)`,
    'giu'
  );

  const found: string[] = [];
  const matches = ascii.match(globalAgePattern);
  if (!matches) return found;

  for (const m of matches) {
    const parsed = parseAgeSizeToken(m, maxYearSpan);
    if (parsed) {
      found.push(parsed);
    }
  }

  return found;
}

function isExplicitSizeLabelLine(cleanedLine: string): { matched: boolean; valuePart: string; isBodyOnlyLabel?: boolean } {
  if (isMeasurementChartHeader(cleanedLine)) {
    return { matched: false, valuePart: '' };
  }

  // Matches parenthetical inline size lines like "সাইজ (M, L, XL)" or "Available Size (S/M/L)"
  const parenLabelMatch = cleanedLine.match(
    /^(?:available\s+sizes?|product\s+sizes?|body\s+sizes?|sizes?\s*available|sizes?\s*options?|sizes?|বডি\s*সাইজ|সাইজ(?:\s*সমূহ|\s*গুলো|\s*আছে|\s*অপশন|\s*ডিটেইলস?)?|এভেইলেবল\s*সাইজ|মাপ)\s*\(([^)]+)\)\s*[:：\u0983\-–—]?\s*$/i
  );
  if (parenLabelMatch && parenLabelMatch[1]) {
    const inner = parenLabelMatch[1].trim();
    if (!/^(?:measurement|measurements|chart|guide|details|table|ইঞ্চি|inch|cm)\b/i.test(inner)) {
      return { matched: true, valuePart: inner };
    }
  }

  // Matches e.g.:
  // "সাইজ: M, L, XL", "সাইজঃ 38, 40, 42", "বডি সাইজ: ৩৮, ৪০, ৪২, ৪৪, ৪৬", "বডি: 38, 40, 42"
  // "সাইজ ডিটেইলস: M, L, XL" (only when valuePart has real sizes, not chart text)
  const labelRegex =
    /^(available\s+sizes?|product\s+sizes?|body\s+sizes?|sizes?\s*available|sizes?\s*options?|sizes?|বডি\s*সাইজ|বডি|সাইজ(?:\s*সমূহ|\s*গুলো|\s*আছে|\s*অপশন|\s*ডিটেইলস?)?|এভেইলেবল\s*সাইজ|মাপ)\s*(?:[:：\u0983\-–—]|হলো|হচ্ছে)\s*(.*)$/i;

  const match = cleanedLine.match(labelRegex);
  if (!match) {
    return { matched: false, valuePart: '' };
  }

  const label = (match[1] || '').trim().toLowerCase();
  const valuePart = (match[2] || '').trim();

  // Guard: if valuePart starts with measurement chart words
  if (/^(?:measurement|measurements|chart|guide|details|table)\b/i.test(valuePart)) {
    return { matched: false, valuePart: '' };
  }

  const isBodyOnlyLabel = label === 'বডি' || label === 'body';
  if (isBodyOnlyLabel) {
    // Reject single garment measurement like "বডি: ৪০ ইঞ্চি" or "বডি: 38\""
    if (!valuePart || /(?:"|”|inch|inches|ইঞ্চি|cm)/i.test(valuePart)) {
      return { matched: false, valuePart: '' };
    }
  }

  return { matched: true, valuePart, isBodyOnlyLabel };
}

function normalizeSingleSizeToken(rawToken: string): string[] {
  const token = toAsciiDigits(rawToken)
    .replace(/["""''`()[\]{}।.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!token) return [];

  // Reject tokens containing unit/price markers
  if (/(?:gsm|tk|৳|টাকা|gm|kg|ml|cm|mm|ft|inch|inches|pcs|পিস|%|\+)/i.test(token)) {
    return [];
  }

  const lower = token.toLowerCase();

  // Free size variants (English & Bengali, including voice-typing variants like প্রি-সাইজ)
  if (FREE_SIZE_EXACT_REGEX.test(lower)) {
    return ['Free Size'];
  }
  if (lower === 'free' || lower === 'ফ্রি' || lower === 'ফ্রী') {
    return ['Free Size'];
  }

  // Bed sizes
  if (BED_SIZE_MAP[lower]) {
    return [BED_SIZE_MAP[lower]];
  }

  // Bengali phonetic letter sizes (e.g. এম, এল, এক্সএল)
  if (BENGALI_LETTER_SIZE_MAP[token]) {
    return [BENGALI_LETTER_SIZE_MAP[token]];
  }

  // Standard letter sizes (M, L, XL, XXL, 3XL, etc.)
  const upperNoSpace = token.toUpperCase().replace(/\s+/g, '');
  if (VALID_LETTER_SIZES.has(upperNoSpace)) {
    return [upperNoSpace];
  }

  // Letter size range like "S-XL", "M-XXL", "S to XL", "M থেকে XL"
  const letterRangeMatch = token.match(
    /^(XXS|XS|S|M|L|XL|XXL|XXXL)\s*(?:-|–|—|to|থেকে)\s*(XXS|XS|S|M|L|XL|XXL|XXXL)$/i
  );
  if (letterRangeMatch) {
    const startIdx = LETTER_SIZE_ORDER.indexOf(letterRangeMatch[1].toUpperCase() as (typeof LETTER_SIZE_ORDER)[number]);
    const endIdx = LETTER_SIZE_ORDER.indexOf(letterRangeMatch[2].toUpperCase() as (typeof LETTER_SIZE_ORDER)[number]);
    if (startIdx !== -1 && endIdx !== -1 && startIdx <= endIdx) {
      return LETTER_SIZE_ORDER.slice(startIdx, endIdx + 1);
    }
  }

  // Kids / baby age sizes & ranges (e.g. "3-4Y", "9-10Y", "6-12M", "এক বছর থেকে দুই বছর")
  const ageSize = parseAgeSizeToken(token, 10);
  if (ageSize) {
    return [ageSize];
  }

  // Numeric apparel / shoe / borka size (e.g. 28, 30, 32, 38, 40, 42, 44, 50, 52, 54, 56)
  if (/^\d{2}$/.test(upperNoSpace)) {
    const num = Number(upperNoSpace);
    if (num >= 16 && num <= 64) {
      return [String(num)];
    }
  }

  // Numeric range on explicit size line like "39-44" or "38-44"
  const numericRangeMatch = upperNoSpace.match(/^(\d{2})[-–—](\d{2})$/);
  if (numericRangeMatch) {
    const start = Number(numericRangeMatch[1]);
    const end = Number(numericRangeMatch[2]);
    if (start >= 16 && end <= 64 && start < end && end - start <= 12) {
      return [`${start}-${end}`];
    }
  }

  return [];
}

function parseTokensFromSizeValue(rawValue: string): string[] {
  // Strip parenthetical content ONLY if it looks like measurements or qualifiers,
  // preserving size lists inside parentheses like "Asian Size (M, L, XL)"
  const processedParens = toAsciiDigits(rawValue).replace(/\(([^)]*)\)/g, (_, inner: string) => {
    if (/(?:chest|body|long|length|waist|hip|bust|inch|cm|বুক|বডি|লম্বা|ইঞ্চি|approx)/i.test(inner)) {
      return ' ';
    }
    return ` ${inner} `;
  });

  // Normalize dot-separated sizes like "M.L.XL"
  const normalizedDots = processedParens.replace(/(?<=[A-Za-z0-9])\.(?=[A-Za-z0-9])/g, ',');
  const hasSpacedHyphenList = /\s+[-–—]\s+/.test(normalizedDots);
  const splitRegex = hasSpacedHyphenList
    ? /[,/|;&\n]+|\s+[-–—]\s+|\b(?:and)\b|\s+(?:ও|এবং)\s+/i
    : /[,/|;&\n]+|\b(?:and)\b|\s+(?:ও|এবং)\s+/i;

  const rawChunks = normalizedDots
    .split(splitRegex)
    .map((s) => s.trim())
    .filter(Boolean);

  const results: string[] = [];

  for (const chunk of rawChunks) {
    const normalized = normalizeSingleSizeToken(chunk);
    if (normalized.length > 0) {
      results.push(...normalized);
      continue;
    }

    // Try extracting multiple age expressions inside a single unseparated chunk (e.g. "১-২ বছর ৩-৪ বছর")
    const embeddedAges = extractAgeTokensFromPhrase(chunk, 10);
    if (embeddedAges.length > 0) {
      results.push(...embeddedAges);
      continue;
    }

    // Handle space-separated sizes on an explicit size line, e.g. "M L XL" or "38 40 42"
    // Also handle hyphenated letter list like "M-L-XL"
    const subParts = chunk
      .split(/[\s]+|(?<=[A-Za-z])[-–—](?=[A-Za-z])/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (subParts.length > 1) {
      for (let i = 0; i < subParts.length; i++) {
        const twoWords = i + 1 < subParts.length ? `${subParts[i]} ${subParts[i + 1]}` : '';
        const twoWordRes = twoWords ? normalizeSingleSizeToken(twoWords) : [];
        if (twoWordRes.length > 0) {
          results.push(...twoWordRes);
          i++;
          continue;
        }
        const singleRes = normalizeSingleSizeToken(subParts[i]);
        if (singleRes.length > 0) {
          results.push(...singleRes);
        }
      }
    }
  }

  return results;
}

function extractLeadingMeasurementSize(cleanedLine: string, inMeasurementSection: boolean): string[] {
  // Matches measurement rows like:
  // "M - ( Chest-38, Long-27 )"
  // "3-4Y = Body-12\", Long-16\""
  // "L: Chest 40, Length 28"
  // "XL - বুক ৪২, লম্বা ২৯"
  // "XXL (Chest 44, Length 30)"
  // "১-২ বছর = বডি ১০, লম্বা ১৪"
  const asciiLine = toAsciiDigits(cleanedLine).trim();

  // Separator intentionally preserves internal hyphens inside "3-4Y" or "Free-Size"
  const rowMatch = asciiLine.match(
    /^(.+?)\s*(?:[=:：\u0983]|\s+[-–—]\s*|\s*[-–—]\s+|\s*[-–—]?\s*(?=\())\s*(.+)$/
  );
  if (!rowMatch) return [];

  const candidate = rowMatch[1].trim();
  const rest = rowMatch[2].trim();

  if (!candidate || candidate.length > 32) return [];

  // Only treat as a measurement row if the right side looks like body/garment measurements
  // OR we are already inside a Measurement Chart header section and the right side has numeric dimensions
  const looksLikeMeasurement =
    MEASUREMENT_KEYWORD_REGEX.test(rest) ||
    /\d+\s*["”]/.test(rest) ||
    (inMeasurementSection && /\d{2}/.test(rest));

  if (!looksLikeMeasurement) return [];

  return normalizeSingleSizeToken(candidate);
}

/**
 * Extracts clean, deduplicated product sizes (e.g. ['M', 'L', 'XL'], ['3-4Y', '5-6Y'], ['38', '40'], ['Free Size'])
 * from a product description. Context-aware to avoid false positives from GSM, prices, weights, or set counts.
 */
export function extractSizesFromDescription(rawDescription: string): string[] {
  if (!rawDescription || !rawDescription.trim()) return [];

  // Strip embedded [VIDEO:...] tags
  const cleanText = rawDescription.replace(/\[VIDEO:.*?\]/g, '');
  const rawLines = cleanText.split(/\r?\n/);

  const explicitFound: string[] = [];
  const measurementFound: string[] = [];
  let inMeasurementSection = false;
  let consecutiveBlankLines = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const line = cleanLinePrefix(rawLines[i]);
    if (!line) {
      consecutiveBlankLines++;
      if (consecutiveBlankLines >= 2) {
        inMeasurementSection = false;
      }
      continue;
    }
    consecutiveBlankLines = 0;

    if (isMeasurementChartHeader(line)) {
      inMeasurementSection = true;
      continue;
    }

    // Priority 1: Explicit "Size: ..." / "সাইজ: ..." / "বডি সাইজ: ..." line
    const labelCheck = isExplicitSizeLabelLine(line);
    if (labelCheck.matched) {
      const prevInMeasurement = inMeasurementSection;
      inMeasurementSection = false;
      if (labelCheck.valuePart) {
        const parsed = parseTokensFromSizeValue(labelCheck.valuePart);
        if (labelCheck.isBodyOnlyLabel) {
          // For bare "বডি: ..." require either 2+ numeric sizes or non-numeric size (Letter / Free Size)
          const hasNonNumeric = parsed.some((s) => !/^\d+$/.test(s));
          if (parsed.length >= 2 || hasNonNumeric) {
            explicitFound.push(...parsed);
          } else {
            inMeasurementSection = prevInMeasurement;
          }
        } else if (parsed.length > 0) {
          explicitFound.push(...parsed);
        }
      } else if (i + 1 < rawLines.length) {
        // Handle "Available Sizes:\nM, L, XL"
        const nextLine = cleanLinePrefix(rawLines[i + 1]);
        if (nextLine && !isMeasurementChartHeader(nextLine)) {
          const nextTokens = parseTokensFromSizeValue(nextLine);
          if (nextTokens.length > 0) {
            explicitFound.push(...nextTokens);
          }
        }
      }
      continue;
    }

    // Priority 2: Measurement table rows (e.g. "3-4Y = Body-12\", Long-16\"" or "M - ( Chest-38, Long-27 )")
    const hasMeasurementCue =
      inMeasurementSection ||
      /=/.test(line) ||
      MEASUREMENT_KEYWORD_REGEX.test(line) ||
      /\d+\s*["”]/.test(line);

    if (hasMeasurementCue) {
      const rowSizes = extractLeadingMeasurementSize(line, inMeasurementSection);
      if (rowSizes.length > 0) {
        measurementFound.push(...rowSizes);
        continue;
      }
    }

    // If a line inside measurement section has a clear non-size colon label (e.g. "দাম:", "কালার:"), exit measurement mode
    if (inMeasurementSection && /^[^=:]{2,25}[:：\u0983]/.test(line)) {
      inMeasurementSection = false;
    }
  }

  let chosen = explicitFound.length > 0 ? explicitFound : measurementFound;

  // Priority 3: Standalone Free Size / প্রি-সাইজ OR standalone age-bracket lines (when no explicit label or chart matched)
  if (chosen.length === 0) {
    const standaloneAges: string[] = [];
    for (const rawLine of rawLines) {
      const line = cleanLinePrefix(rawLine);
      if (!line) continue;
      // Avoid turning marketing summaries ("৩ বছর থেকে ১০ বছরের বেবিদের জন্য") or warranty notes ("২ বছর ওয়ারেন্টি") into sizes
      if (
        /(?:বছরের|মাসের)\s*(?:বেবি|বাচ্চা|শিশু|জন্য)/i.test(line) ||
        /(?:ওয়ারেন্টি|গ্যারান্টি|warranty|guarantee|টেকসই|ব্যবহার)/i.test(line)
      ) {
        continue;
      }
      const lineAges = extractAgeTokensFromPhrase(line, 4);
      const hasRangeOrMultiple = lineAges.length > 1 || lineAges.some((t) => t.includes('-') || t === 'Newborn');
      if (hasRangeOrMultiple) {
        standaloneAges.push(...lineAges);
      }
    }

    if (standaloneAges.length > 0) {
      chosen = standaloneAges;
    } else if (FREE_SIZE_STANDALONE_REGEX.test(cleanText)) {
      return ['Free Size'];
    }
  }

  // Deduplicate preserving first-seen order
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of chosen) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item);
    }
  }

  return unique;
}
