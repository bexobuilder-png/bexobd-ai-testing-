import { extractSizesFromDescription } from './extractSizesFromDescription';

export type BulkImportMode = 'skip' | 'update';

export type BulkImportColumn =
  | 'name'
  | 'slug'
  | 'description'
  | 'category_id'
  | 'main_category_id'
  | 'main_category_name'
  | 'subcategory_id'
  | 'subcategory_name'
  | 'reseller_price'
  | 'regular_price'
  | 'cost_price'
  | 'stock_quantity'
  | 'stock_status'
  | 'image_url'
  | 'gallery'
  | 'sizes'
  | 'colors'
  | 'is_active'
  | 'is_new'
  | 'is_boosting'
  | 'is_top_selling'
  | 'is_verified'
  | 'unit'
  | 'rating'
  | 'sort_order';

export interface ParsedImportData {
  name?: string;
  slug?: string;
  code: string;
  description?: string;
  category_id?: string | null;
  main_category_id?: string;
  main_category_name?: string;
  subcategory_id?: string;
  subcategory_name?: string;
  reseller_price?: number;
  regular_price?: number;
  cost_price?: number;
  stock_quantity?: number;
  stock_status?: 'in_stock' | 'low_stock' | 'out_of_stock';
  image_url?: string;
  gallery?: string[];
  sizes?: string[];
  colors?: string[];
  is_active?: boolean;
  is_new?: boolean;
  is_boosting?: boolean;
  is_top_selling?: boolean;
  is_verified?: boolean;
  unit?: string;
  rating?: number;
  sort_order?: number;
}

export interface ParsedImportRow {
  /** 1-based row number in the spreadsheet/JSON (CSV header is row 1). */
  rowNumber: number;
  /** Normalized SKU/code (digits converted, trimmed, leading '#' stripped). */
  code: string;
  /** Case-insensitive normalized key for duplicate detection. */
  codeKey: string;
  /** Strictly parsed fields — ONLY columns actually supplied in the file are populated. */
  data: ParsedImportData;
  /** Exact list of columns present in this row (controls partial updates in 'update' mode). */
  presentColumns: BulkImportColumn[];
  /** Validation errors for this row. Empty array means row is valid. */
  errors: string[];
  /** Whether row failed validation (missing SKU, duplicate SKU, invalid boolean/number, etc.). */
  status: 'valid' | 'error';
  /** True when the row has no SKU/code. */
  isMissingSku: boolean;
  /** True when this SKU already appeared on an earlier row in the same file. */
  isDuplicateInFile: boolean;
  /** Row number of the first occurrence if isDuplicateInFile is true. */
  duplicateOfRow?: number;
  /** Raw source object for debugging/display. */
  raw: Record<string, unknown>;
}

export interface BulkImportParseResult {
  format: 'csv' | 'json' | 'empty';
  headers: string[];
  rows: ParsedImportRow[];
  validRows: ParsedImportRow[];
  errorRows: ParsedImportRow[];
  missingSkuCount: number;
  duplicateSkuCount: number;
  fileError?: string;
}

export interface ParseBulkImportOptions {
  mode?: BulkImportMode;
  defaultMainCategoryId?: string;
  defaultMainCategoryName?: string;
  defaultSubcategoryId?: string;
  defaultSubcategoryName?: string;
}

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

const TRUE_TOKENS = new Set(['true', '1', 'yes', 'y', 'on']);
const FALSE_TOKENS = new Set(['false', '0', 'no', 'n', 'off']);
const VALID_STOCK_STATUS = new Set(['in_stock', 'low_stock', 'out_of_stock']);
const UNSAFE_IMAGE_PROTOCOL_RE = /^(?:javascript|vbscript|data\s*:\s*text\/html):/i;

/**
 * Normalizes a product SKU/code identically to Postgres normalize_product_code_key():
 * converts Bengali digits to ASCII, trims whitespace, strips a single leading '#'.
 */
export function normalizeImportSku(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/[০-৯]/g, (d) => BENGALI_DIGITS[d] || d)
    .trim()
    .replace(/^#/, '')
    .trim();
}

export function getImportSkuKey(raw: unknown): string {
  return normalizeImportSku(raw).toLowerCase();
}

/**
 * Deterministic slug derived strictly from normalized SKU (never random or timestamped).
 */
export function buildDeterministicSkuSlug(code: string): string {
  const key = getImportSkuKey(code);
  const stem = key.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return stem ? `sku-${stem}` : '';
}

/**
 * Strict boolean parser:
 *   true  -> true, 1, "true", "1", "yes", "y", "on"
 *   false -> false, 0, "false", "0", "no", "n", "off"
 * Anything else returns an explicit validation error instead of silently coercing to true.
 */
export function parseStrictBoolean(
  raw: unknown,
  fieldName = 'boolean'
): { ok: true; value: boolean } | { ok: false; error: string } {
  if (typeof raw === 'boolean') return { ok: true, value: raw };
  if (typeof raw === 'number') {
    if (raw === 1) return { ok: true, value: true };
    if (raw === 0) return { ok: true, value: false };
    return { ok: false, error: `${fieldName}: "${raw}" বৈধ boolean নয় (true/false, 1/0, yes/no দিন)` };
  }
  const normalized = String(raw ?? '').trim().toLowerCase();
  if (TRUE_TOKENS.has(normalized)) return { ok: true, value: true };
  if (FALSE_TOKENS.has(normalized)) return { ok: true, value: false };
  return { ok: false, error: `${fieldName}: "${raw}" বৈধ boolean নয় (true/false, 1/0, yes/no দিন)` };
}

/**
 * Strict non-negative integer parser (preserves explicit 0 as 0!).
 */
export function parseStrictInteger(
  raw: unknown,
  fieldName: string,
  min = 0
): { ok: true; value: number } | { ok: false; error: string } {
  const cleaned =
    typeof raw === 'string'
      ? raw.replace(/[০-৯]/g, (d) => BENGALI_DIGITS[d] || d).trim()
      : raw;

  if (typeof cleaned === 'string' && cleaned === '') {
    return { ok: false, error: `${fieldName}: খালি সংখ্যা গ্রহণযোগ্য নয়` };
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { ok: false, error: `${fieldName}: "${raw}" পূর্ণসংখ্যা হতে হবে` };
  }
  if (num < min) {
    return { ok: false, error: `${fieldName}: ${min} বা তার বেশি হতে হবে` };
  }
  return { ok: true, value: num };
}

/**
 * Strict number parser (preserves explicit 0 as 0!).
 */
export function parseStrictNumber(
  raw: unknown,
  fieldName: string,
  min = 0
): { ok: true; value: number } | { ok: false; error: string } {
  const cleaned =
    typeof raw === 'string'
      ? raw.replace(/[০-৯]/g, (d) => BENGALI_DIGITS[d] || d).replace(/,/g, '').trim()
      : raw;

  if (typeof cleaned === 'string' && cleaned === '') {
    return { ok: false, error: `${fieldName}: খালি সংখ্যা গ্রহণযোগ্য নয়` };
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { ok: false, error: `${fieldName}: "${raw}" বৈধ সংখ্যা নয়` };
  }
  if (num < min) {
    return { ok: false, error: `${fieldName}: ${min} বা তার বেশি হতে হবে` };
  }
  return { ok: true, value: num };
}

/**
 * RFC-4180 CSV parser supporting:
 *   - UTF-8 BOM stripping
 *   - Quoted fields with commas
 *   - Escaped double quotes ("")
 *   - Quoted multiline fields (\n, \r\n, \r) preserved intact
 *   - Accurate 1-based starting line number per logical row
 *   - Unclosed quote detection
 */
export function parseCsvRfc4180(rawText: string): {
  rows: string[][];
  rowStartLines: number[];
  error?: string;
} {
  // Strip UTF-8 BOM if present
  const input = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;

  const rows: string[][] = [];
  const rowStartLines: number[] = [];

  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStartedQuoted = false;
  let line = 1;
  let currentRowStartLine = 1;
  let rowHasContent = false;

  const commitField = () => {
    // Only trim unquoted cells; preserve inner newlines/formatting of quoted fields
    row.push(fieldStartedQuoted ? field : field.trim());
    field = '';
    fieldStartedQuoted = false;
  };

  const commitRow = () => {
    commitField();
    const isCompletelyBlank = row.length === 1 && row[0].trim() === '' && !rowHasContent;
    if (!isCompletelyBlank) {
      rows.push(row);
      rowStartLines.push(currentRowStartLine);
    }
    row = [];
    rowHasContent = false;
    currentRowStartLine = line;
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else if (ch === '\r') {
        field += '\n';
        if (input[i + 1] === '\n') i++;
        line++;
      } else if (ch === '\n') {
        field += '\n';
        line++;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      fieldStartedQuoted = true;
      rowHasContent = true;
    } else if (ch === ',') {
      rowHasContent = true;
      commitField();
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i++;
      line++;
      commitRow();
    } else if (ch === '\n') {
      line++;
      commitRow();
    } else {
      if (ch !== ' ' && ch !== '\t') rowHasContent = true;
      field += ch;
    }
  }

  if (inQuotes) {
    return {
      rows: [],
      rowStartLines: [],
      error: `CSV পার্স ত্রুটি: লাইন ${currentRowStartLine}-এ বন্ধ না হওয়া উদ্ধৃতি চিহ্ন (") পাওয়া গেছে।`,
    };
  }

  if (row.length > 0 || field.length > 0 || rowHasContent) {
    commitRow();
  }

  return { rows, rowStartLines };
}

function splitListValue(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x).trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[|;,]/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return [];
}

function splitGalleryUrls(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x).trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    // Split on | ; newline or whitespace-comma (do NOT split inside URLs containing commas unless clearly delimited)
    return raw
      .split(/[|;\r\n]+|,(?=\s*(?:https?:\/\/|\/))/)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return [];
}

function hasSuppliedValue(obj: Record<string, unknown>, keys: string[]): { present: boolean; value: unknown; matchedKey?: string } {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const val = obj[key];
    if (val === undefined || val === null) continue;
    if (typeof val === 'string' && val.trim() === '') continue;
    return { present: true, value: val, matchedKey: key };
  }
  return { present: false, value: undefined };
}

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/\s+/g, '_');
}

function validateAndNormalizeRow(
  rawObj: Record<string, unknown>,
  rowNumber: number,
  options: {
    mode: BulkImportMode;
    isCsv: boolean;
    csvCellCount?: number;
    csvHeaderCount?: number;
    seenSkuFirstRow: Map<string, number>;
  }
): ParsedImportRow {
  const errors: string[] = [];
  const presentSet = new Set<BulkImportColumn>();

  if (options.isCsv && options.csvHeaderCount !== undefined && options.csvCellCount !== undefined) {
    if (options.csvCellCount > options.csvHeaderCount) {
      errors.push(
        `কলাম সংখ্যা মিলছে না: হেডারে ${options.csvHeaderCount} টি কলাম, এই রো-তে ${options.csvCellCount} টি।`
      );
    }
  }

  // 1. Required stable SKU/code
  const skuLookup = hasSuppliedValue(rawObj, ['code', 'sku', 'product_code']);
  const code = skuLookup.present ? normalizeImportSku(skuLookup.value) : '';
  const codeKey = code.toLowerCase();

  let isMissingSku = false;
  let isDuplicateInFile = false;
  let duplicateOfRow: number | undefined;

  if (!codeKey) {
    isMissingSku = true;
    errors.push('আবশ্যিক SKU/code নেই (random slug দিয়ে ইমপোর্ট নিষিদ্ধ)।');
  } else {
    const firstRow = options.seenSkuFirstRow.get(codeKey);
    if (firstRow !== undefined) {
      isDuplicateInFile = true;
      duplicateOfRow = firstRow;
      errors.push(`ডুপ্লিকেট SKU "${code}" (এই ফাইলের রো ${firstRow}-এ আগেই আছে)।`);
    } else {
      options.seenSkuFirstRow.set(codeKey, rowNumber);
    }
  }

  const data: ParsedImportData = { code };

  // 2. name (required in 'skip' / insert mode; optional in 'update' mode)
  const nameLookup = hasSuppliedValue(rawObj, ['name', 'title', 'product_name']);
  if (nameLookup.present) {
    const nameStr = String(nameLookup.value).trim();
    if (nameStr) {
      data.name = nameStr;
      presentSet.add('name');
    }
  } else if (options.mode === 'skip') {
    errors.push('নতুন প্রোডাক্টের জন্য name আবশ্যিক।');
  }

  // 3. slug (optional; if absent, deterministic SKU-derived slug is used on insert, NEVER random)
  const slugLookup = hasSuppliedValue(rawObj, ['slug']);
  if (slugLookup.present) {
    const slugStr = String(slugLookup.value).trim();
    if (slugStr) {
      data.slug = slugStr;
      presentSet.add('slug');
    }
  }

  // 4. description (preserve inner multiline text verbatim, only trim outer CR/LF spaces)
  const descLookup = hasSuppliedValue(rawObj, ['description', 'desc', 'details']);
  if (descLookup.present) {
    const descStr = String(descLookup.value).trim();
    if (descStr) {
      data.description = descStr;
      presentSet.add('description');
    }
  }

  // 5. Category fields (only recorded as present when actually supplied in file)
  const catIdLookup = hasSuppliedValue(rawObj, ['category_id']);
  if (catIdLookup.present) {
    data.category_id = String(catIdLookup.value).trim();
    presentSet.add('category_id');
  }
  const mainCatIdLookup = hasSuppliedValue(rawObj, ['main_category_id']);
  if (mainCatIdLookup.present) {
    data.main_category_id = String(mainCatIdLookup.value).trim();
    presentSet.add('main_category_id');
  }
  const mainCatNameLookup = hasSuppliedValue(rawObj, ['main_category_name', 'category_name', 'category']);
  if (mainCatNameLookup.present) {
    data.main_category_name = String(mainCatNameLookup.value).trim();
    presentSet.add('main_category_name');
  }
  const subCatIdLookup = hasSuppliedValue(rawObj, ['subcategory_id', 'sub_category_id']);
  if (subCatIdLookup.present) {
    data.subcategory_id = String(subCatIdLookup.value).trim();
    presentSet.add('subcategory_id');
  }
  const subCatNameLookup = hasSuppliedValue(rawObj, ['subcategory_name', 'sub_category']);
  if (subCatNameLookup.present) {
    data.subcategory_name = String(subCatNameLookup.value).trim();
    presentSet.add('subcategory_name');
  }

  // 6. Numeric prices (0 stays 0)
  const resellerLookup = hasSuppliedValue(rawObj, ['reseller_price', 'wholesale_price', 'price']);
  if (resellerLookup.present) {
    const res = parseStrictNumber(resellerLookup.value, 'reseller_price', 0);
    if (res.ok === true) {
      data.reseller_price = res.value;
      presentSet.add('reseller_price');
    } else if (res.ok === false) {
      errors.push((res as { ok: false; error: string }).error);
    }
  }

  const regularLookup = hasSuppliedValue(rawObj, ['regular_price', 'mrp', 'retail_price']);
  if (regularLookup.present) {
    const res = parseStrictNumber(regularLookup.value, 'regular_price', 0);
    if (res.ok === true) {
      data.regular_price = res.value;
      presentSet.add('regular_price');
    } else if (res.ok === false) {
      errors.push((res as { ok: false; error: string }).error);
    }
  }

  const costLookup = hasSuppliedValue(rawObj, ['cost_price', 'buy_price']);
  if (costLookup.present) {
    const res = parseStrictNumber(costLookup.value, 'cost_price', 0);
    if (res.ok === true) {
      data.cost_price = res.value;
      presentSet.add('cost_price');
    } else if (res.ok === false) {
      errors.push((res as { ok: false; error: string }).error);
    }
  }

  // 7. stock_quantity (CRITICAL: 0 / "0" stays 0!)
  const stockQtyLookup = hasSuppliedValue(rawObj, ['stock_quantity', 'stock', 'qty']);
  if (stockQtyLookup.present) {
    const res = parseStrictInteger(stockQtyLookup.value, 'stock_quantity', 0);
    if (res.ok === true) {
      data.stock_quantity = res.value;
      presentSet.add('stock_quantity');
    } else if (res.ok === false) {
      errors.push((res as { ok: false; error: string }).error);
    }
  }

  // 8. stock_status (strict validation when supplied)
  const stockStatusLookup = hasSuppliedValue(rawObj, ['stock_status']);
  if (stockStatusLookup.present) {
    const statusStr = String(stockStatusLookup.value).trim().toLowerCase();
    if (VALID_STOCK_STATUS.has(statusStr)) {
      data.stock_status = statusStr as ParsedImportData['stock_status'];
      presentSet.add('stock_status');
    } else {
      errors.push(`stock_status: "${stockStatusLookup.value}" বৈধ নয় (in_stock, low_stock, out_of_stock দিন)`);
    }
  }

  // 9. Image URLs — SAVED EXACTLY AS SUPPLIED (no rewriting, no resizing, no proxy!)
  const imageLookup = hasSuppliedValue(rawObj, ['image_url', 'image', 'thumbnail']);
  if (imageLookup.present) {
    const rawUrl = String(imageLookup.value).trim();
    if (UNSAFE_IMAGE_PROTOCOL_RE.test(rawUrl)) {
      errors.push('image_url: অনিরাপদ URL প্রোটোকল অনুমোদিত নয়।');
    } else {
      data.image_url = rawUrl;
      presentSet.add('image_url');
    }
  }

  const galleryLookup = hasSuppliedValue(rawObj, ['gallery', 'images']);
  if (galleryLookup.present) {
    const urls = splitGalleryUrls(galleryLookup.value);
    const hasUnsafe = urls.some((u) => UNSAFE_IMAGE_PROTOCOL_RE.test(u));
    if (hasUnsafe) {
      errors.push('gallery: অনিরাপদ URL প্রোটোকল অনুমোদিত নয়।');
    } else {
      data.gallery = urls;
      presentSet.add('gallery');
    }
  }

  // 10. Sizes & colors
  const sizesLookup = hasSuppliedValue(rawObj, ['sizes', 'size']);
  if (sizesLookup.present) {
    data.sizes = splitListValue(sizesLookup.value);
    presentSet.add('sizes');
  } else if (options.mode === 'skip' && data.description) {
    const extracted = extractSizesFromDescription(data.description);
    if (extracted.length > 0) {
      data.sizes = extracted;
      presentSet.add('sizes');
    }
  }

  const colorsLookup = hasSuppliedValue(rawObj, ['colors', 'color']);
  if (colorsLookup.present) {
    data.colors = splitListValue(colorsLookup.value).filter(
      (c) => c.toLowerCase() !== 'default'
    );
    presentSet.add('colors');
  }

  // 11. Strict boolean columns ("0"/"no"/"false" MUST become false!)
  const boolFields: Array<{ target: BulkImportColumn; aliases: string[] }> = [
    { target: 'is_active', aliases: ['is_active', 'active'] },
    { target: 'is_new', aliases: ['is_new', 'is_new_post', 'new'] },
    { target: 'is_boosting', aliases: ['is_boosting', 'boosting'] },
    { target: 'is_top_selling', aliases: ['is_top_selling', 'top_selling'] },
    { target: 'is_verified', aliases: ['is_verified', 'verified'] },
  ];

  for (const field of boolFields) {
    const lookup = hasSuppliedValue(rawObj, field.aliases);
    if (lookup.present) {
      const parsedBool = parseStrictBoolean(lookup.value, field.target);
      if (parsedBool.ok === true) {
        (data as any)[field.target] = parsedBool.value;
        presentSet.add(field.target);
      } else {
        errors.push((parsedBool as { ok: false; error: string }).error);
      }
    }
  }

  // 12. Optional metadata fields
  const unitLookup = hasSuppliedValue(rawObj, ['unit']);
  if (unitLookup.present) {
    data.unit = String(unitLookup.value).trim();
    presentSet.add('unit');
  }

  const ratingLookup = hasSuppliedValue(rawObj, ['rating']);
  if (ratingLookup.present) {
    const res = parseStrictNumber(ratingLookup.value, 'rating', 0);
    if (res.ok === true && res.value <= 5) {
      data.rating = res.value;
      presentSet.add('rating');
    } else {
      errors.push('rating: 0 থেকে 5 এর মধ্যে সংখ্যা হতে হবে');
    }
  }

  const sortOrderLookup = hasSuppliedValue(rawObj, ['sort_order']);
  if (sortOrderLookup.present) {
    const res = parseStrictInteger(sortOrderLookup.value, 'sort_order', -2147483648);
    if (res.ok === true) {
      data.sort_order = res.value;
      presentSet.add('sort_order');
    } else {
      errors.push((res as { ok: false; error: string }).error);
    }
  }

  return {
    rowNumber,
    code,
    codeKey,
    data,
    presentColumns: Array.from(presentSet),
    errors,
    status: errors.length > 0 ? 'error' : 'valid',
    isMissingSku,
    isDuplicateInFile,
    duplicateOfRow,
    raw: rawObj,
  };
}

/**
 * Parses CSV or JSON bulk import input ONCE (memoize in React!) and produces
 * full preview metadata and per-row validation errors.
 */
export function parseBulkImportInput(
  rawText: string,
  options: ParseBulkImportOptions = {}
): BulkImportParseResult {
  const mode: BulkImportMode = options.mode === 'update' ? 'update' : 'skip';
  const stripped = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const trimmed = stripped.trim();

  if (!trimmed) {
    return {
      format: 'empty',
      headers: [],
      rows: [],
      validRows: [],
      errorRows: [],
      missingSkuCount: 0,
      duplicateSkuCount: 0,
    };
  }

  const seenSkuFirstRow = new Map<string, number>();

  // JSON path
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.products)
        ? parsed.products
        : [parsed];

      if (!Array.isArray(rawList) || rawList.length === 0) {
        return {
          format: 'json',
          headers: [],
          rows: [],
          validRows: [],
          errorRows: [],
          missingSkuCount: 0,
          duplicateSkuCount: 0,
          fileError: 'JSON-এ কোনো প্রোডাক্ট রেকর্ড পাওয়া যায়নি।',
        };
      }

      const headerSet = new Set<string>();
      const rows: ParsedImportRow[] = [];

      for (let i = 0; i < rawList.length; i++) {
        const entry = rawList[i];
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          rows.push({
            rowNumber: i + 1,
            code: '',
            codeKey: '',
            data: { code: '' },
            presentColumns: [],
            errors: ['রেকর্ডটি বৈধ JSON object নয়।'],
            status: 'error',
            isMissingSku: true,
            isDuplicateInFile: false,
            raw: {},
          });
          continue;
        }

        const normalizedObj: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(entry as Record<string, unknown>)) {
          const nk = normalizeHeaderKey(k);
          normalizedObj[nk] = v;
          headerSet.add(nk);
        }

        rows.push(
          validateAndNormalizeRow(normalizedObj, i + 1, {
            mode,
            isCsv: false,
            seenSkuFirstRow,
          })
        );
      }

      const validRows = rows.filter((r) => r.status === 'valid');
      const errorRows = rows.filter((r) => r.status === 'error');
      return {
        format: 'json',
        headers: Array.from(headerSet),
        rows,
        validRows,
        errorRows,
        missingSkuCount: rows.filter((r) => r.isMissingSku).length,
        duplicateSkuCount: rows.filter((r) => r.isDuplicateInFile).length,
      };
    } catch (err: any) {
      return {
        format: 'json',
        headers: [],
        rows: [],
        validRows: [],
        errorRows: [],
        missingSkuCount: 0,
        duplicateSkuCount: 0,
        fileError: `JSON পার্স ত্রুটি: ${err?.message || 'ভুল ফরম্যাট'}`,
      };
    }
  }

  // RFC-4180 CSV path (supports quoted multiline fields!)
  const csv = parseCsvRfc4180(stripped);
  if (csv.error) {
    return {
      format: 'csv',
      headers: [],
      rows: [],
      validRows: [],
      errorRows: [],
      missingSkuCount: 0,
      duplicateSkuCount: 0,
      fileError: csv.error,
    };
  }

  if (csv.rows.length < 2) {
    return {
      format: 'csv',
      headers: csv.rows[0] ? csv.rows[0].map(normalizeHeaderKey) : [],
      rows: [],
      validRows: [],
      errorRows: [],
      missingSkuCount: 0,
      duplicateSkuCount: 0,
      fileError: 'CSV ফরম্যাটে হেডার লাইন ও কমপক্ষে ১টি প্রোডাক্ট রো থাকতে হবে।',
    };
  }

  const headers = csv.rows[0].map(normalizeHeaderKey);
  const rows: ParsedImportRow[] = [];

  for (let i = 1; i < csv.rows.length; i++) {
    const cells = csv.rows[i];
    const rowObj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) {
        rowObj[h] = cells[idx] ?? '';
      }
    });

    rows.push(
      validateAndNormalizeRow(rowObj, csv.rowStartLines[i] ?? i + 1, {
        mode,
        isCsv: true,
        csvCellCount: cells.length,
        csvHeaderCount: headers.length,
        seenSkuFirstRow,
      })
    );
  }

  const validRows = rows.filter((r) => r.status === 'valid');
  const errorRows = rows.filter((r) => r.status === 'error');

  return {
    format: 'csv',
    headers: headers.filter(Boolean),
    rows,
    validRows,
    errorRows,
    missingSkuCount: rows.filter((r) => r.isMissingSku).length,
    duplicateSkuCount: rows.filter((r) => r.isDuplicateInFile).length,
  };
}
