import { supabase } from './supabase';
import { dedupeInFlight } from './queryClient';
import {
  getBatchedLearningVideoRows,
  upsertVideoSettingInBatchCache,
  removeVideoSettingFromBatchCache,
} from './videoSettingsBatchService';

export interface LearningVideo {
  id: string;
  title: string;
  youtube_url: string;
  video_url?: string;
  created_at: string;
}

let cachedVideos: LearningVideo[] | null = null;

export async function getLearningVideos(forceRefresh = false): Promise<LearningVideo[]> {
  if (cachedVideos && !forceRefresh) {
    return cachedVideos;
  }

  return dedupeInFlight(`learning_videos_list_${forceRefresh ? 'force' : 'normal'}`, async () => {
    const rows = await getBatchedLearningVideoRows(forceRefresh);
    const result = rows.map(item => ({
      id: item.id,
      title: item.premium_group_url || '',
      youtube_url: item.youtube_url || '',
      created_at: item.updated_at
    }));

    cachedVideos = result;
    return result;
  });
}

export async function addLearningVideo(title: string, youtube_url: string): Promise<LearningVideo> {
  const id = `lv_${Date.now()}`;
  cachedVideos = null;

  const { data, error } = await supabase
    .from('video_settings')
    .insert({
      id,
      youtube_url,
      premium_group_url: title,
      premium_price: 0
    })
    .select('id, youtube_url, premium_group_url, updated_at')
    .single();

  if (error) {
    console.error('Error adding learning video:', error);
    throw new Error('ভিডিও যুক্ত করতে সমস্যা হয়েছে।');
  }

  await upsertVideoSettingInBatchCache({
    id: data.id,
    youtube_url: data.youtube_url || '',
    premium_group_url: data.premium_group_url || '',
    premium_price: 0,
    updated_at: data.updated_at || new Date().toISOString(),
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('bexo_learning_videos_updated'));
  }

  return {
    id: data.id,
    title: data.premium_group_url || '',
    youtube_url: data.youtube_url || '',
    created_at: data.updated_at
  };
}

export async function deleteLearningVideo(id: string): Promise<void> {
  cachedVideos = null;

  const { error } = await supabase
    .from('video_settings')
    .delete()
    .eq('id', id);

  if (error) {
    console.error('Error deleting learning video:', error);
    throw new Error('ভিডিও মুছতে সমস্যা হয়েছে।');
  }

  await removeVideoSettingFromBatchCache(id);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('bexo_learning_videos_updated'));
  }
}
