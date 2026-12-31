import { supabase } from './supabase';
import { dedupeInFlight } from './queryClient';
import { BANGLADESH_DISTRICTS } from '../data/bangladeshGeoData';
import { fetchCloudflarePublicSettings } from './cloudflareCatalogClient';
import {
  getVersionedCachedDataset,
  setLocalVersionedEntry,
  bumpRemoteCacheVersion,
} from './versionedCache';

let sessionDeliveryCache: DeliveryChargeSettings | null = null;

export type DeliveryZoneType = 'dhaka_city' | 'sub_dhaka' | 'outside_dhaka';

export interface DeliveryChargeSettings {
  dhaka_city_charge: number;
  sub_dhaka_charge: number;
  outside_dhaka_charge: number;
  /** Optional custom fixed charge per District name (e.g. { "Gazipur": 100 }) */
  district_overrides: Record<string, number>;
  /** Optional custom fixed charge per Thana key "DistrictName::ThanaName" (e.g. { "Dhaka::Savar": 100 }) */
  thana_overrides: Record<string, number>;
  /** Optional zone assignment override per Thana key "DistrictName::ThanaName" */
  thana_zones: Record<string, DeliveryZoneType>;
  updated_at?: string;
}

export const INITIAL_DELIVERY_CHARGE_SETTINGS: DeliveryChargeSettings = {
  dhaka_city_charge: 70,
  sub_dhaka_charge: 100,
  outside_dhaka_charge: 130,
  district_overrides: {},
  thana_overrides: {},
  thana_zones: {},
  updated_at: new Date().toISOString()
};

const DELIVERY_SETTINGS_DB_ID = 'delivery_charge_settings';

function notifyDeliverySettingsUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_delivery_settings_updated'));
    window.dispatchEvent(new CustomEvent('bexo_site_settings_updated'));
  }
}

function normalizeSettings(raw: any): DeliveryChargeSettings {
  const dhakaCity = Number(raw?.dhaka_city_charge);
  const subDhaka = Number(raw?.sub_dhaka_charge);
  const outsideDhaka = Number(raw?.outside_dhaka_charge);

  const districtOverrides: Record<string, number> = {};
  if (raw?.district_overrides && typeof raw.district_overrides === 'object') {
    Object.entries(raw.district_overrides).forEach(([k, v]) => {
      const num = Number(v);
      if (!Number.isNaN(num) && num >= 0) {
        districtOverrides[k] = num;
      }
    });
  }

  const thanaOverrides: Record<string, number> = {};
  if (raw?.thana_overrides && typeof raw.thana_overrides === 'object') {
    Object.entries(raw.thana_overrides).forEach(([k, v]) => {
      const num = Number(v);
      if (!Number.isNaN(num) && num >= 0) {
        thanaOverrides[k] = num;
      }
    });
  }

  const thanaZones: Record<string, DeliveryZoneType> = {};
  if (raw?.thana_zones && typeof raw.thana_zones === 'object') {
    Object.entries(raw.thana_zones).forEach(([k, v]) => {
      if (v === 'dhaka_city' || v === 'sub_dhaka' || v === 'outside_dhaka') {
        thanaZones[k] = v;
      }
    });
  }

  return {
    dhaka_city_charge: !Number.isNaN(dhakaCity) && dhakaCity >= 0 ? dhakaCity : INITIAL_DELIVERY_CHARGE_SETTINGS.dhaka_city_charge,
    sub_dhaka_charge: !Number.isNaN(subDhaka) && subDhaka >= 0 ? subDhaka : INITIAL_DELIVERY_CHARGE_SETTINGS.sub_dhaka_charge,
    outside_dhaka_charge: !Number.isNaN(outsideDhaka) && outsideDhaka >= 0 ? outsideDhaka : INITIAL_DELIVERY_CHARGE_SETTINGS.outside_dhaka_charge,
    district_overrides: districtOverrides,
    thana_overrides: thanaOverrides,
    thana_zones: thanaZones,
    updated_at: raw?.updated_at || new Date().toISOString()
  };
}

/**
 * Fetch delivery charge settings via versioned cache (0 queries if cache_versions.delivery matches).
 */
export async function getDeliveryChargeSettings(): Promise<DeliveryChargeSettings> {
  if (sessionDeliveryCache) {
    return sessionDeliveryCache;
  }

  return dedupeInFlight('delivery_charge_settings', async () => {
    try {
      const result = await getVersionedCachedDataset<DeliveryChargeSettings>(
        'delivery',
        async () => {
          let data: any = null;
          const cfPayload = await fetchCloudflarePublicSettings(false);
          const cfDeliveryRow = cfPayload?.settings?.[DELIVERY_SETTINGS_DB_ID];
          if (cfDeliveryRow && typeof cfDeliveryRow === 'object' && cfDeliveryRow.premium_group_url) {
            data = cfDeliveryRow;
          } else {
            const { data: sbData, error } = await supabase
              .from('video_settings')
              .select('id, premium_group_url, updated_at')
              .eq('id', DELIVERY_SETTINGS_DB_ID)
              .maybeSingle();

            if (error) {
              console.error('Error fetching delivery charge settings from database:', error);
            }
            data = sbData;
          }

          if (data && data.premium_group_url) {
            try {
              const parsed = JSON.parse(data.premium_group_url);
              const normalized = normalizeSettings({
                ...parsed,
                updated_at: data.updated_at || parsed.updated_at
              });
              // Migrate legacy untouched 120 outside_dhaka default to 130 unless unified settings explicitly set it
              try {
                const { getSiteSocialSettings } = await import('./siteSettingsService');
                const siteData = await getSiteSocialSettings();
                if (
                  (siteData.delivery_dhaka !== normalized.dhaka_city_charge ||
                    siteData.delivery_sub_dhaka !== normalized.sub_dhaka_charge ||
                    siteData.delivery_outside !== normalized.outside_dhaka_charge) &&
                  siteData.updated_at &&
                  normalized.updated_at &&
                  new Date(siteData.updated_at).getTime() >= new Date(normalized.updated_at).getTime()
                ) {
                  normalized.dhaka_city_charge = siteData.delivery_dhaka;
                  normalized.sub_dhaka_charge = siteData.delivery_sub_dhaka;
                  normalized.outside_dhaka_charge = siteData.delivery_outside;
                } else if (normalized.outside_dhaka_charge === 120 && siteData.delivery_outside === 130) {
                  normalized.outside_dhaka_charge = 130;
                }
              } catch {}
              return normalized;
            } catch (parseErr) {
              console.error('Failed to parse delivery_charge_settings JSON:', parseErr);
            }
          }

          return normalizeSettings(INITIAL_DELIVERY_CHARGE_SETTINGS);
        },
        {
          validate: (d) => Boolean(d && typeof d.dhaka_city_charge === 'number'),
        }
      );

      sessionDeliveryCache = result;
      return result;
    } catch (err) {
      console.warn('Error fetching delivery charges:', err);
      const fallback = normalizeSettings(INITIAL_DELIVERY_CHARGE_SETTINGS);
      sessionDeliveryCache = fallback;
      return fallback;
    }
  });
}

/**
 * Save delivery charge settings to Supabase database (Admin only) and bump cache version
 */
export async function saveDeliveryChargeSettings(
  newSettings: Partial<DeliveryChargeSettings>,
  options?: { skipSiteSettingsSync?: boolean }
): Promise<DeliveryChargeSettings> {
  let current = INITIAL_DELIVERY_CHARGE_SETTINGS;
  try {
    current = await getDeliveryChargeSettings();
  } catch {
    // fallback to initial structure when merging
  }

  const updated = normalizeSettings({
    ...current,
    ...newSettings,
    updated_at: new Date().toISOString()
  });

  sessionDeliveryCache = updated;
  setLocalVersionedEntry('delivery', updated);

  const payload = JSON.stringify(updated);

  const { error } = await supabase
    .from('video_settings')
    .upsert({
      id: DELIVERY_SETTINGS_DB_ID,
      youtube_url: 'delivery_charge_config',
      premium_group_url: payload,
      premium_price: updated.dhaka_city_charge,
      updated_at: updated.updated_at
    });

  if (error) {
    console.error('Failed to save delivery charge settings to Supabase:', error);
    throw error;
  }

  await bumpRemoteCacheVersion('delivery');

  if (!options?.skipSiteSettingsSync) {
    try {
      const { saveSiteSocialSettings } = await import('./siteSettingsService');
      await saveSiteSocialSettings(
        {
          delivery_dhaka: updated.dhaka_city_charge,
          delivery_sub_dhaka: updated.sub_dhaka_charge,
          delivery_outside: updated.outside_dhaka_charge,
        },
        { skipDeliverySync: true, skipPaymentSync: true }
      );
    } catch (syncErr) {
      console.warn('Non-blocking site settings sync note:', syncErr);
    }
  }

  notifyDeliverySettingsUpdate();
  return updated;
}

/**
 * Resolve the effective delivery zone for a specific District and Thana
 */
export function resolveThanaDeliveryZone(
  districtName: string,
  thanaName: string,
  settings: DeliveryChargeSettings
): DeliveryZoneType {
  const dist = BANGLADESH_DISTRICTS.find(
    d => d.name === districtName || d.nameBn === districtName
  );
  const canonicalDistrict = dist ? dist.name : districtName;
  const th = dist?.thanas.find(
    t => t.name === thanaName || t.nameBn === thanaName
  );
  const canonicalThana = th ? th.name : thanaName;
  const key = `${canonicalDistrict}::${canonicalThana}`;

  if (settings.thana_zones && settings.thana_zones[key]) {
    return settings.thana_zones[key];
  }

  if (th?.isDhakaCity) {
    return 'dhaka_city';
  }
  if (th?.isSubDhaka || dist?.isSubDhaka) {
    return 'sub_dhaka';
  }
  return 'outside_dhaka';
}

/**
 * Calculate the exact fixed delivery charge based on selected District, Thana, and Database Settings
 */
export function calculateDeliveryCharge(
  districtName: string,
  thanaName: string,
  settings: DeliveryChargeSettings
): number {
  if (!districtName) {
    return 0;
  }

  const dist = BANGLADESH_DISTRICTS.find(
    d => d.name === districtName || d.nameBn === districtName
  );
  const canonicalDistrict = dist ? dist.name : districtName;

  if (thanaName) {
    const th = dist?.thanas.find(
      t => t.name === thanaName || t.nameBn === thanaName
    );
    const canonicalThana = th ? th.name : thanaName;
    const key = `${canonicalDistrict}::${canonicalThana}`;

    // 1. Check exact Thana custom charge override
    if (
      settings.thana_overrides &&
      typeof settings.thana_overrides[key] === 'number' &&
      !Number.isNaN(settings.thana_overrides[key])
    ) {
      return Number(settings.thana_overrides[key]);
    }

    // 2. Check Thana zone override
    if (settings.thana_zones && settings.thana_zones[key]) {
      const overrideZone = settings.thana_zones[key];
      if (overrideZone === 'dhaka_city') return Number(settings.dhaka_city_charge);
      if (overrideZone === 'sub_dhaka') return Number(settings.sub_dhaka_charge);
      return Number(settings.outside_dhaka_charge);
    }

    // 3. Check District-wide custom charge override
    if (
      settings.district_overrides &&
      typeof settings.district_overrides[canonicalDistrict] === 'number' &&
      !Number.isNaN(settings.district_overrides[canonicalDistrict])
    ) {
      return Number(settings.district_overrides[canonicalDistrict]);
    }

    // 4. Resolve by default Thana/District zone
    const zone = resolveThanaDeliveryZone(canonicalDistrict, canonicalThana, settings);
    if (zone === 'dhaka_city') return Number(settings.dhaka_city_charge);
    if (zone === 'sub_dhaka') return Number(settings.sub_dhaka_charge);
    return Number(settings.outside_dhaka_charge);
  }

  // If only District is selected so far (Thana not selected yet)
  if (
    settings.district_overrides &&
    typeof settings.district_overrides[canonicalDistrict] === 'number' &&
    !Number.isNaN(settings.district_overrides[canonicalDistrict])
  ) {
    return Number(settings.district_overrides[canonicalDistrict]);
  }

  if (canonicalDistrict === 'Dhaka') {
    return Number(settings.dhaka_city_charge);
  }
  if (dist?.isSubDhaka) {
    return Number(settings.sub_dhaka_charge);
  }
  return Number(settings.outside_dhaka_charge);
}
