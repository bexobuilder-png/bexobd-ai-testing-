import dotenv from 'dotenv';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

const DEFAULT_SUPABASE_URL = 'https://tblehqhuofxfaqxdfivh.supabase.co';
const supabaseUrl =
  process.env.VITE_SUPABASE_URL && !process.env.VITE_SUPABASE_URL.includes('placeholder')
    ? process.env.VITE_SUPABASE_URL
    : DEFAULT_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function isAlreadyOwnStorage(url?: string | null): boolean {
  return Boolean(url && url.includes('supabase.co/storage/v1/object/public/'));
}

function normalizeCandidateUrls(rawUrl: string): string[] {
  const clean = rawUrl.trim();
  const candidates: string[] = [];
  if ((clean.includes('shopbasebd.com') || clean.includes('bexobd.com')) && clean.includes('_S_')) {
    candidates.push(clean.replace('_S_', '_L_').replace(/\.(jpg|png)$/i, '.jpeg'));
  }
  candidates.push(clean);
  return Array.from(new Set(candidates));
}

async function downloadBuffer(rawUrl: string): Promise<Buffer | null> {
  for (const url of normalizeCandidateUrls(rawUrl)) {
    try {
      const resp = await fetch(url, {
        signal: AbortSignal.timeout(12000),
        headers: { 'User-Agent': 'BexoBD-ImageMigrator/1.0' },
      });
      if (!resp.ok) continue;
      const arr = await resp.arrayBuffer();
      if (arr.byteLength > 64) {
        return Buffer.from(arr);
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function runMigration() {
  if (!serviceRoleKey) {
    console.error(
      '[migrate-product-images] SUPABASE_SERVICE_ROLE_KEY is required in environment to upload into Supabase Storage and update product rows.'
    );
    process.exit(1);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const limitArg = parseInt(process.argv[2] || '1000', 10) || 1000;
  const pageSize = 500;
  const allRows: any[] = [];

  for (let offset = 0; offset < limitArg; offset += pageSize) {
    const batchLimit = Math.min(pageSize, limitArg - offset);
    const { data, error } = await supabaseAdmin
      .from('products')
      .select('id, name, image_url, gallery')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .range(offset, offset + batchLimit - 1);

    if (error) {
      throw new Error(`Failed loading products: ${error.message}`);
    }
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < batchLimit) break;
  }

  let migratedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const row of allRows) {
    const rawGallery: string[] = Array.isArray(row.gallery)
      ? row.gallery
      : typeof row.gallery === 'string' && row.gallery.trim()
      ? (() => {
          try {
            const parsed = JSON.parse(row.gallery);
            return Array.isArray(parsed) ? parsed : [row.gallery];
          } catch {
            return [row.gallery];
          }
        })()
      : [];

    const uniqueRaw = Array.from(
      new Set([row.image_url, ...rawGallery].filter((u): u is string => typeof u === 'string' && u.trim().length > 0))
    );

    if (uniqueRaw.length === 0 || uniqueRaw.every((u) => isAlreadyOwnStorage(u))) {
      skippedCount++;
      continue;
    }

    const uploadedGallery: string[] = [];
    let ogBufferCreated = false;

    for (let idx = 0; idx < uniqueRaw.length; idx++) {
      const sourceUrl = uniqueRaw[idx];
      if (isAlreadyOwnStorage(sourceUrl)) {
        uploadedGallery.push(sourceUrl);
        continue;
      }

      const buf = await downloadBuffer(sourceUrl);
      if (!buf) {
        uploadedGallery.push(sourceUrl);
        continue;
      }

      try {
        const webpBuf = await sharp(buf, { limitInputPixels: 25_000_000 })
          .rotate()
          .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 86 })
          .toBuffer();

        const storagePath = `catalog/${row.id}/${idx}.webp`;
        const { error: upErr } = await supabaseAdmin.storage
          .from('products')
          .upload(storagePath, webpBuf, { contentType: 'image/webp', upsert: true });

        if (!upErr) {
          const { data: pubData } = supabaseAdmin.storage.from('products').getPublicUrl(storagePath);
          uploadedGallery.push(pubData.publicUrl);
        } else {
          uploadedGallery.push(sourceUrl);
        }

        if (!ogBufferCreated) {
          const ogJpgBuf = await sharp(buf, { limitInputPixels: 25_000_000 })
            .rotate()
            .resize(1200, 630, {
              fit: 'contain',
              background: { r: 255, g: 255, b: 255, alpha: 1 },
            })
            .jpeg({ quality: 88, mozjpeg: true })
            .toBuffer();

          await supabaseAdmin.storage
            .from('products')
            .upload(`og/${row.id}.jpg`, ogJpgBuf, { contentType: 'image/jpeg', upsert: true });
          ogBufferCreated = true;
        }
      } catch {
        uploadedGallery.push(sourceUrl);
      }
    }

    const nextPrimary = uploadedGallery[0] || row.image_url;
    if (nextPrimary && isAlreadyOwnStorage(nextPrimary)) {
      const { error: updateErr } = await supabaseAdmin
        .from('products')
        .update({
          image_url: nextPrimary,
          gallery: uploadedGallery,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id);

      if (!updateErr) {
        migratedCount++;
      } else {
        failedCount++;
      }
    } else {
      failedCount++;
    }
  }

  console.log(
    `[migrate-product-images] Complete. Migrated: ${migratedCount}, Already Hosted: ${skippedCount}, Failed: ${failedCount}`
  );
}

runMigration().catch((err) => {
  console.error('[migrate-product-images] Error:', err);
  process.exit(1);
});
