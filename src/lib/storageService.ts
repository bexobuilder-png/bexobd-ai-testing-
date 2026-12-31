import { supabase, isSupabaseConfigured } from './supabase';

export const BUCKET_NAME = 'site-assets';

/**
 * Upload an image Blob/File to Supabase Storage in the public bucket 'site-assets'.
 * Returns the public URL of the uploaded image.
 * If storage upload is unavailable or fails, falls back gracefully.
 */
export async function uploadToSiteAssets(
  fileOrBlob: File | Blob,
  folder: 'sliders' | 'products' | 'categories' | 'popups' | 'support' = 'sliders',
  customFilename?: string
): Promise<{ url: string; error?: string }> {
  try {
    if (!isSupabaseConfigured()) {
      return { url: '', error: 'Supabase is not configured' };
    }

    const mime = fileOrBlob.type || 'image/webp';
    const ext =
      mime === 'application/pdf'
        ? 'pdf'
        : mime === 'image/webp'
        ? 'webp'
        : mime === 'image/png'
        ? 'png'
        : 'jpg';
    const filename = customFilename || `${folder}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;
    const filePath = `${folder}/${filename}`;

    const { error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(filePath, fileOrBlob, {
        contentType: mime,
        cacheControl: '31536000',
        upsert: true,
      });

    if (error) {
      console.warn(`[Storage] Upload to '${BUCKET_NAME}/${filePath}' failed:`, error.message);
      return { url: '', error: error.message };
    }

    // Get public URL
    const { data: publicUrlData } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(filePath);

    return { url: publicUrlData.publicUrl };
  } catch (err: any) {
    console.error('[Storage] Upload error:', err);
    return { url: '', error: err.message || 'Upload failed' };
  }
}
