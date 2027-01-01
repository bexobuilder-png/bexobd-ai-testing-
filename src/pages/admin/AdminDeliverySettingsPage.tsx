import React, { useState, useEffect, useMemo } from 'react';
import {
  Truck, MapPin, Save, RotateCcw, CheckCircle2, AlertCircle, Search, 
  Lock, Building2, Compass, Globe, SlidersHorizontal
} from 'lucide-react';
import { BANGLADESH_DISTRICTS } from '../../data/bangladeshGeoData';
import { toBengaliNumber } from '../../data/categoryCatalog';
import {
  getDeliveryChargeSettings,
  saveDeliveryChargeSettings,
  calculateDeliveryCharge,
  resolveThanaDeliveryZone,
  INITIAL_DELIVERY_CHARGE_SETTINGS,
  type DeliveryChargeSettings,
  type DeliveryZoneType
} from '../../lib/deliveryChargeService';
import { GlassButton } from '@/components/liquid-glass';

export default function AdminDeliverySettingsPage() {
  const [settings, setSettings] = useState<DeliveryChargeSettings>(INITIAL_DELIVERY_CHARGE_SETTINGS);
  const [initialSettings, setInitialSettings] = useState<DeliveryChargeSettings>(INITIAL_DELIVERY_CHARGE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // District & Thana Explorer states
  const [activeDistrict, setActiveDistrict] = useState<string>('Dhaka');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Live Preview Calculator states
  const [previewDistrict, setPreviewDistrict] = useState<string>('Dhaka');
  const [previewThana, setPreviewThana] = useState<string>('Mirpur');

  useEffect(() => {
    loadSettingsFromDb();
  }, []);

  const loadSettingsFromDb = async () => {
    try {
      setLoading(true);
      const data = await getDeliveryChargeSettings();
      setSettings(data);
      setInitialSettings(data);
    } catch (err: any) {
      console.error('Error loading delivery charge settings:', err);
      showToast('ডেটাবেজ থেকে ডেলিভারি চার্জ সেটিংস লোড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setLoading(false);
    }
  };

  const hasUnsavedChanges = useMemo(() => {
    return JSON.stringify(settings) !== JSON.stringify(initialSettings);
  }, [settings, initialSettings]);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleSaveSettings = async (e?: React.FormEvent, customSettings?: DeliveryChargeSettings) => {
    if (e) e.preventDefault();
    const targetSettings = customSettings || settings;
    try {
      setSaving(true);
      const saved = await saveDeliveryChargeSettings(targetSettings);
      setSettings(saved);
      setInitialSettings(saved);
      showToast('ডেলিভারি চার্জ সেটিংস সফলভাবে ডেটাবেজে সংরক্ষিত হয়েছে!');
    } catch (err: any) {
      console.error('Error saving delivery settings:', err);
      showToast(err.message || 'ডেটাবেজে ডেলিভারি চার্জ সেভ করতে ব্যর্থ হয়েছে', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDistrictOverrideChange = (districtName: string, val: string) => {
    const nextOverrides = { ...settings.district_overrides };
    if (val.trim() === '') {
      delete nextOverrides[districtName];
    } else {
      const num = Number(val);
      if (!Number.isNaN(num) && num >= 0) {
        nextOverrides[districtName] = num;
      }
    }
    setSettings({
      ...settings,
      district_overrides: nextOverrides
    });
  };

  const handleThanaZoneChange = (districtName: string, thanaName: string, zone: DeliveryZoneType) => {
    const key = `${districtName}::${thanaName}`;
    setSettings({
      ...settings,
      thana_zones: {
        ...settings.thana_zones,
        [key]: zone
      }
    });
  };

  const handleThanaOverrideChange = (districtName: string, thanaName: string, val: string) => {
    const key = `${districtName}::${thanaName}`;
    const nextOverrides = { ...settings.thana_overrides };
    if (val.trim() === '') {
      delete nextOverrides[key];
    } else {
      const num = Number(val);
      if (!Number.isNaN(num) && num >= 0) {
        nextOverrides[key] = num;
      }
    }
    setSettings({
      ...settings,
      thana_overrides: nextOverrides
    });
  };

  const handleResetAllCustomOverrides = async () => {
    const cleaned: DeliveryChargeSettings = {
      ...settings,
      district_overrides: {},
      thana_overrides: {},
      thana_zones: {}
    };
    setSettings(cleaned);
    await handleSaveSettings(undefined, cleaned);
  };

  const selectedDistrictObj = useMemo(
    () => BANGLADESH_DISTRICTS.find(d => d.name === activeDistrict) || BANGLADESH_DISTRICTS[0],
    [activeDistrict]
  );

  const filteredThanaRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return selectedDistrictObj.thanas.map(t => ({
        districtName: selectedDistrictObj.name,
        districtNameBn: selectedDistrictObj.nameBn,
        thanaName: t.name,
        thanaNameBn: t.nameBn
      }));
    }

    const results: {
      districtName: string;
      districtNameBn: string;
      thanaName: string;
      thanaNameBn: string;
    }[] = [];

    BANGLADESH_DISTRICTS.forEach(d => {
      d.thanas.forEach(t => {
        if (
          t.name.toLowerCase().includes(q) ||
          t.nameBn.includes(q) ||
          d.name.toLowerCase().includes(q) ||
          d.nameBn.includes(q)
        ) {
          results.push({
            districtName: d.name,
            districtNameBn: d.nameBn,
            thanaName: t.name,
            thanaNameBn: t.nameBn
          });
        }
      });
    });
    return results;
  }, [selectedDistrictObj, searchQuery]);

  const previewDistrictObj = useMemo(
    () => BANGLADESH_DISTRICTS.find(d => d.name === previewDistrict) || BANGLADESH_DISTRICTS[0],
    [previewDistrict]
  );

  const previewCalculatedCharge = useMemo(
    () => calculateDeliveryCharge(previewDistrict, previewThana, settings),
    [previewDistrict, previewThana, settings]
  );

  const customOverrideCount =
    Object.keys(settings.district_overrides || {}).length +
    Object.keys(settings.thana_overrides || {}).length +
    Object.keys(settings.thana_zones || {}).length;

  return (
    <div className="space-y-5 pb-24 text-xs">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-16 right-6 z-50 px-4 py-3 rounded-xl shadow-sm flex items-center gap-2 text-xs font-semibold border ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.5} />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={1.5} />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Truck className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">ডেলিভারি চার্জ কন্ট্রোল</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              জোন ও এলাকা অনুযায়ী অটোমেটিক ফিক্সড ডেলিভারি চার্জ ব্যবস্থাপনা
            </p>
          </div>
        </div>

        <GlassButton
          type="button"
          onClick={() => handleSaveSettings()}
          disabled={saving || loading}
          className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5 shrink-0"
         material="tinted" tint={0.5}>
          <Save className="w-4 h-4" strokeWidth={1.5} />
          <span>{saving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
        </GlassButton>
      </div>

      {loading ? (
        <div className="py-20 text-center text-zinc-400 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl">
          <div className="w-8 h-8 border-2 border-[#c2410c] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">ডেলিভারি সেটিংস লোড হচ্ছে...</p>
        </div>
      ) : (
        <form onSubmit={(e) => handleSaveSettings(e)} className="space-y-5">
          {/* SECTION 1: 3 MAIN ZONES */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
              <div>
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  <span>১. জোন ভিত্তিক রেগুলার ডেলিভারি চার্জ</span>
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  ডিফল্ট এলাকা ক্যাটাগরি অনুযায়ী ডেলিভারি ফিস
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold">
                <Lock className="w-3 h-3" strokeWidth={1.5} />
                <span>এডিট লকড</span>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-4 space-y-2">
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 block">ঢাকা সিটি</span>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">মিরপুর, ধানমন্ডি, গুলশান, উত্তরা ইত্যাদি</p>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">চার্জ (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={settings.dhaka_city_charge}
                    onChange={(e) => setSettings({ ...settings, dhaka_city_charge: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>

              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-4 space-y-2">
                <span className="text-xs font-bold text-amber-700 dark:text-amber-400 block">সাব ঢাকা</span>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">সাভার, গাজীপুর সদর, নারায়ণগঞ্জ সদর ইত্যাদি</p>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">চার্জ (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={settings.sub_dhaka_charge}
                    onChange={(e) => setSettings({ ...settings, sub_dhaka_charge: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>

              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-4 space-y-2">
                <span className="text-xs font-bold text-[#104b98] dark:text-blue-400 block">ঢাকার বাহিরে</span>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">চট্টগ্রাম, সিলেট, খুলনা সহ অন্যান্য জেলা</p>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">চার্জ (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={settings.outside_dhaka_charge}
                    onChange={(e) => setSettings({ ...settings, outside_dhaka_charge: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: LIVE PREVIEW */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
            <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-50 uppercase tracking-wider flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
              <span>লাইভ ডেলিভারি চার্জ টেস্ট (Preview)</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-zinc-50 dark:bg-zinc-900 p-3.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">জেলা</label>
                <select
                  value={previewDistrict}
                  onChange={(e) => {
                    const nextDist = e.target.value;
                    setPreviewDistrict(nextDist);
                    const found = BANGLADESH_DISTRICTS.find(d => d.name === nextDist);
                    setPreviewThana(found?.thanas?.[0]?.name || '');
                  }}
                  className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c]"
                >
                  {BANGLADESH_DISTRICTS.map(d => (
                    <option key={d.name} value={d.name}>{d.name} ({d.nameBn})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">থানা / এলাকা</label>
                <select
                  value={previewThana}
                  onChange={(e) => setPreviewThana(e.target.value)}
                  className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c]"
                >
                  {previewDistrictObj.thanas.map(t => (
                    <option key={t.name} value={t.name}>{t.nameBn} ({t.name})</option>
                  ))}
                </select>
              </div>

              <div className="h-9 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 rounded-[10px] px-4 flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">চার্জ:</span>
                <span className="text-base font-bold text-[#c2410c] dark:text-orange-400 font-mono tabular-nums">৳{toBengaliNumber(previewCalculatedCharge)}</span>
              </div>
            </div>
          </div>

          {/* SECTION 3: DISTRICT & THANA TABLE */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">২. জেলা ও থানা ভিত্তিক কাস্টম ওভাররাইড</h2>
              {customOverrideCount > 0 && (
                <GlassButton
                  type="button"
                  onClick={handleResetAllCustomOverrides}
                  className="h-8 px-3 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 rounded-[8px] text-xs font-semibold flex items-center gap-1 cursor-pointer tabular-nums"
                 size="sm" material="tinted" tint={0.5}>
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>রিসেট ({toBengaliNumber(customOverrideCount)})</span>
                </GlassButton>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">জেলা নির্বাচন করুন</label>
                <select
                  value={activeDistrict}
                  onChange={(e) => {
                    setActiveDistrict(e.target.value);
                    setSearchQuery('');
                  }}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer focus:outline-none focus:border-[#c2410c]"
                >
                  {BANGLADESH_DISTRICTS.map(d => (
                    <option key={d.name} value={d.name}>{d.name} ({d.nameBn})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">জেলার ফিক্সড কাস্টম চার্জ</label>
                <input
                  type="number"
                  min={0}
                  placeholder="ডিফল্ট জোন রেট"
                  value={settings.district_overrides?.[selectedDistrictObj.name] ?? ''}
                  onChange={(e) => handleDistrictOverrideChange(selectedDistrictObj.name, e.target.value)}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">থানা খুঁজুন</label>
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="থানার নাম..."
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-9 pr-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
              <table className="w-full text-left border-collapse min-w-[600px] text-xs">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase">
                    <th className="py-2.5 px-3">জেলা</th>
                    <th className="py-2.5 px-3">থানা / এলাকা</th>
                    <th className="py-2.5 px-3">জোন</th>
                    <th className="py-2.5 px-3">কাস্টম চার্জ</th>
                    <th className="py-2.5 px-3 text-right">কার্যকর ফিক্সড চার্জ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {filteredThanaRows.map(row => {
                    const key = `${row.districtName}::${row.thanaName}`;
                    const currentZone = resolveThanaDeliveryZone(row.districtName, row.thanaName, settings);
                    const customCharge = settings.thana_overrides?.[key];
                    const effectiveCharge = calculateDeliveryCharge(row.districtName, row.thanaName, settings);

                    return (
                      <tr key={key} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                        <td className="py-2.5 px-3 text-zinc-600 dark:text-zinc-400 font-medium">{row.districtNameBn}</td>
                        <td className="py-2.5 px-3 font-bold text-zinc-900 dark:text-zinc-50">{row.thanaNameBn}</td>
                        <td className="py-2.5 px-3">
                          <select
                            value={currentZone}
                            onChange={(e) => handleThanaZoneChange(row.districtName, row.thanaName, e.target.value as DeliveryZoneType)}
                            className="h-8 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c]"
                          >
                            <option value="dhaka_city">ঢাকা সিটি</option>
                            <option value="sub_dhaka">সাব ঢাকা</option>
                            <option value="outside_dhaka">ঢাকার বাহিরে</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            min={0}
                            placeholder="জোন রেট"
                            value={customCharge !== undefined ? customCharge : ''}
                            onChange={(e) => handleThanaOverrideChange(row.districtName, row.thanaName, e.target.value)}
                            className="w-24 h-8 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-2 text-xs font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#c2410c] dark:text-orange-400">
                          ৳{toBengaliNumber(effectiveCharge)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* STICKY BOTTOM SAVE BAR WITH UNSAVED CHANGES INDICATOR */}
          {hasUnsavedChanges && (
            <div className="fixed bottom-0 left-0 lg:left-72 right-0 z-40 bg-zinc-900 dark:bg-zinc-950 text-white px-5 py-3.5 shadow-sm flex items-center justify-between border-t border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
                <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span>আপনার কিছু পরিবর্তন অসংরক্ষিত রয়েছে!</span>
              </div>
              <div className="flex items-center gap-2.5">
                <GlassButton
                  type="button"
                  onClick={loadSettingsFromDb}
                  className="h-9 px-4 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  রিসেট
                </GlassButton>
                <GlassButton
                  type="submit"
                  disabled={saving}
                  className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                 material="tinted" tint={0.5}>
                  {saving ? 'সংরক্ষণ হচ্ছে...' : 'পরিবর্তন সেভ করুন'}
                </GlassButton>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
