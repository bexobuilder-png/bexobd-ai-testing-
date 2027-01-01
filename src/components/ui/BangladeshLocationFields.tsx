import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MapPin, Building2, Search, ChevronDown, Check, X, Compass } from 'lucide-react';
import {
  BANGLADESH_DIVISIONS,
  findDistrictByName,
  getGroupedDistrictsByDivision,
  getThanasForDistrict,
  searchDistricts,
  searchThanasForDistrict,
  type DistrictGeo,
  type ThanaGeo,
} from '../../data/bangladeshGeoData';
import { GlassButton } from '@/components/liquid-glass';

interface BangladeshLocationFieldsProps {
  district: string;
  thana: string;
  onDistrictChange: (districtName: string) => void;
  onThanaChange: (thanaName: string) => void;
  language?: 'bn' | 'en';
  districtError?: string;
  thanaError?: string;
  required?: boolean;
  showDivisionField?: boolean;
  compact?: boolean;
}

export function BangladeshLocationFields({
  district,
  thana,
  onDistrictChange,
  onThanaChange,
  language = 'bn',
  districtError,
  thanaError,
  required = true,
  showDivisionField = true,
  compact = false,
}: BangladeshLocationFieldsProps) {
  const isBn = language === 'bn';

  const matchedDistrict = useMemo(() => findDistrictByName(district), [district]);
  const [selectedDivision, setSelectedDivision] = useState<string>(
    () => matchedDistrict?.division || ''
  );

  // Keep division synced when district is prefilled or changed externally
  useEffect(() => {
    if (matchedDistrict && matchedDistrict.division !== selectedDivision) {
      setSelectedDivision(matchedDistrict.division);
    }
  }, [matchedDistrict]);

  // District picker dropdown state
  const [districtOpen, setDistrictOpen] = useState(false);
  const [districtQuery, setDistrictQuery] = useState('');
  const districtWrapRef = useRef<HTMLDivElement>(null);
  const districtSearchRef = useRef<HTMLInputElement>(null);

  // Thana picker dropdown state
  const [thanaOpen, setThanaOpen] = useState(false);
  const [thanaQuery, setThanaQuery] = useState('');
  const thanaWrapRef = useRef<HTMLDivElement>(null);
  const thanaSearchRef = useRef<HTMLInputElement>(null);

  // Close popovers on outside click / Escape
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (districtWrapRef.current && !districtWrapRef.current.contains(e.target as Node)) {
        setDistrictOpen(false);
      }
      if (thanaWrapRef.current && !thanaWrapRef.current.contains(e.target as Node)) {
        setThanaOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDistrictOpen(false);
        setThanaOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (districtOpen) {
      setTimeout(() => districtSearchRef.current?.focus(), 30);
    } else {
      setDistrictQuery('');
    }
  }, [districtOpen]);

  useEffect(() => {
    if (thanaOpen) {
      setTimeout(() => thanaSearchRef.current?.focus(), 30);
    } else {
      setThanaQuery('');
    }
  }, [thanaOpen]);

  // Grouped or filtered districts
  const groupedDistricts = useMemo(() => {
    const q = districtQuery.trim();
    if (q) {
      // Search across selected division first, fallback to all divisions if user types a district directly
      const inSelected = selectedDivision ? searchDistricts(q, selectedDivision) : [];
      const list = inSelected.length > 0 ? inSelected : searchDistricts(q);
      const map = new Map<string, DistrictGeo[]>();
      list.forEach((d) => {
        const arr = map.get(d.division) || [];
        arr.push(d);
        map.set(d.division, arr);
      });
      return BANGLADESH_DIVISIONS.filter((div) => map.has(div.name)).map((div) => ({
        division: div,
        districts: map.get(div.name)!,
      }));
    }

    const allGroups = getGroupedDistrictsByDivision();
    if (selectedDivision) {
      return allGroups.filter((g) => g.division.name === selectedDivision);
    }
    return allGroups;
  }, [districtQuery, selectedDivision]);

  // Thana options grouped into City Areas vs Upazila/Thana
  const allDistrictThanas = useMemo(() => getThanasForDistrict(district), [district]);
  const filteredThanas = useMemo(
    () => (thanaQuery.trim() ? searchThanasForDistrict(district, thanaQuery) : allDistrictThanas),
    [district, thanaQuery, allDistrictThanas]
  );

  const cityThanas = useMemo(() => filteredThanas.filter((t) => t.isCityArea), [filteredThanas]);
  const upazilaThanas = useMemo(() => filteredThanas.filter((t) => !t.isCityArea), [filteredThanas]);

  const matchedThana = useMemo(() => {
    const norm = thana.trim().toLowerCase();
    if (!norm) return undefined;
    return allDistrictThanas.find(
      (t) =>
        t.name.toLowerCase() === norm ||
        t.nameBn.toLowerCase() === norm ||
        t.aliases?.some((a) => a.toLowerCase() === norm)
    );
  }, [thana, allDistrictThanas]);

  const handleDivisionSelect = (divName: string) => {
    setSelectedDivision(divName);
    if (divName && matchedDistrict && matchedDistrict.division !== divName) {
      onDistrictChange('');
      onThanaChange('');
    }
  };

  const handleSelectDistrict = (d: DistrictGeo) => {
    setSelectedDivision(d.division);
    onDistrictChange(d.name);
    onThanaChange('');
    setDistrictOpen(false);
    setDistrictQuery('');
  };

  const handleSelectThana = (tName: string) => {
    onThanaChange(tName);
    setThanaOpen(false);
    setThanaQuery('');
  };

  const formatDistrictLabel = (d: DistrictGeo) =>
    isBn ? `${d.nameBn} (${d.name})` : `${d.name} (${d.nameBn})`;

  const formatThanaLabel = (t: ThanaGeo) =>
    isBn ? `${t.nameBn} (${t.name})` : `${t.name} (${t.nameBn})`;

  const labelClass = 'block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5';
  const triggerClass = (hasError: boolean, disabled = false) =>
    `w-full flex items-center justify-between gap-2 bg-white dark:bg-zinc-950 border ${
      hasError
        ? 'border-rose-400 dark:border-rose-600'
        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
    } rounded-[10px] px-3 py-2.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-[#c2410c]/15 focus:border-[#c2410c] ${
      disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
    }`;

  const renderThanaRow = (t: ThanaGeo) => {
    const isSelected =
      thana.trim().toLowerCase() === t.name.toLowerCase() ||
      thana.trim() === t.nameBn;
    return (
      <GlassButton
        key={`${t.name}-${t.nameBn}`}
        type="button"
        onClick={() => handleSelectThana(t.name)}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs rounded-[8px] transition-colors cursor-pointer ${
          isSelected
            ? 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-300 font-semibold'
            : 'text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80'
        }`}
       material="tinted" tint={0.5}>
        <div className="min-w-0">
          <div className="truncate">{formatThanaLabel(t)}</div>
          {t.aliases && t.aliases.length > 0 && (
            <div className="text-[10px] text-zinc-400 dark:text-zinc-500 truncate">
              {t.aliases.slice(0, 3).join(' · ')}
            </div>
          )}
        </div>
        {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[#c2410c]" strokeWidth={2} />}
      </GlassButton>
    );
  };

  return (
    <div className={compact ? 'space-y-3' : 'space-y-3.5'}>
      {/* 1. Division Selector */}
      {showDivisionField && (
        <div>
          <label className={labelClass}>
            {isBn ? 'বিভাগ (Division)' : 'Division'}
          </label>
          <div className="relative flex items-center">
            <Compass className="w-4 h-4 text-zinc-500 dark:text-zinc-400 absolute left-3 pointer-events-none" strokeWidth={1.5} />
            <select
              value={selectedDivision}
              onChange={(e) => handleDivisionSelect(e.target.value)}
              aria-label={isBn ? 'বিভাগ নির্বাচন করুন' : 'Select division'}
              className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-9 pr-8 py-2.5 text-zinc-900 dark:text-white font-medium text-xs sm:text-sm appearance-none cursor-pointer focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15 transition-colors"
            >
              <option value="" className="dark:bg-zinc-900">
                {isBn ? 'সকল বিভাগ (৮টি বিভাগ)' : 'All Divisions (8 Divisions)'}
              </option>
              {BANGLADESH_DIVISIONS.map((div) => (
                <option key={div.name} value={div.name} className="dark:bg-zinc-900">
                  {isBn ? `${div.nameBn} বিভাগ (${div.name})` : `${div.name} Division (${div.nameBn})`}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3 pointer-events-none" strokeWidth={1.5} />
          </div>
        </div>
      )}

      {/* 2. Searchable District / City Selector */}
      <div className={compact ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 sm:grid-cols-2 gap-3.5'}>
        <div ref={districtWrapRef} className="relative">
          <label className={labelClass}>
            {isBn ? 'জেলা / সিটি (District / City)' : 'District / City'}{' '}
            {required && <span className="text-red-500">*</span>}
          </label>
          <GlassButton
            type="button"
            onClick={() => setDistrictOpen((o) => !o)}
            className={triggerClass(Boolean(districtError))}
            aria-expanded={districtOpen}
            aria-haspopup="listbox"
           tint={0.5}>
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" strokeWidth={1.5} />
              {matchedDistrict ? (
                <span className="text-xs sm:text-sm font-medium text-zinc-900 dark:text-white truncate">
                  {formatDistrictLabel(matchedDistrict)}
                </span>
              ) : district ? (
                <span className="text-xs sm:text-sm font-medium text-zinc-900 dark:text-white truncate">
                  {district}
                </span>
              ) : (
                <span className="text-xs sm:text-sm text-zinc-400 dark:text-zinc-500 truncate">
                  {isBn ? 'জেলা বা শহর নির্বাচন করুন' : 'Select district or city'}
                </span>
              )}
            </div>
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
                districtOpen ? 'rotate-180' : ''
              }`}
              strokeWidth={1.5}
            />
          </GlassButton>

          {districtOpen && (
            <div className="absolute left-0 right-0 z-50 mt-1.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-lg overflow-hidden">
              <div className="p-2 border-b border-zinc-100 dark:border-zinc-800">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 pointer-events-none" strokeWidth={1.5} />
                  <input
                    ref={districtSearchRef}
                    type="text"
                    value={districtQuery}
                    onChange={(e) => setDistrictQuery(e.target.value)}
                    placeholder={isBn ? 'জেলা বা শহর খুঁজুন (যেমন: ঢাকা, Chattogram, বগুড়া)...' : 'Search district or city...'}
                    className="w-full pl-8 pr-7 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-[8px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c]"
                  />
                  {districtQuery && (
                    <GlassButton
                      type="button"
                      onClick={() => setDistrictQuery('')}
                      className="absolute right-2 text-zinc-400 hover:text-zinc-600 cursor-pointer"
                      aria-label="Clear search"
                     tint={0.5}>
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </GlassButton>
                  )}
                </div>
              </div>
              <div className="max-h-64 overflow-y-auto p-1.5 space-y-2">
                {groupedDistricts.length === 0 ? (
                  <p className="py-5 text-center text-xs text-zinc-400">
                    {isBn ? 'কোনো জেলা বা শহর পাওয়া যায়নি' : 'No district or city found'}
                  </p>
                ) : (
                  groupedDistricts.map(({ division, districts }) => (
                    <div key={division.name} className="space-y-0.5">
                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-900/70 rounded-[6px] sticky top-0">
                        {isBn ? `${division.nameBn} বিভাগ (${districts.length})` : `${division.name} Division (${districts.length})`}
                      </div>
                      {districts.map((d) => {
                        const isSelected = matchedDistrict?.name === d.name;
                        return (
                          <GlassButton
                            key={d.name}
                            type="button"
                            onClick={() => handleSelectDistrict(d)}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs rounded-[8px] transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-300 font-semibold'
                                : 'text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80'
                            }`}
                           material="tinted" tint={0.5}>
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="truncate">{formatDistrictLabel(d)}</span>
                              {d.isCityCorporation && (
                                <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/60 px-1.5 py-0.5 rounded shrink-0">
                                  {isBn ? 'সিটি' : 'City'}
                                </span>
                              )}
                            </div>
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[#c2410c]" strokeWidth={2} />}
                          </GlassButton>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {districtError && (
            <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {districtError}
            </p>
          )}
        </div>

        {/* 3. Searchable Thana / Upazila / City Area Selector */}
        <div ref={thanaWrapRef} className="relative">
          <label className={labelClass}>
            {isBn ? 'থানা / উপজেলা / এলাকা' : 'City Area / Thana / Upazila'}{' '}
            {required && <span className="text-red-500">*</span>}
          </label>
          <GlassButton
            type="button"
            disabled={!district}
            onClick={() => district && setThanaOpen((o) => !o)}
            className={triggerClass(Boolean(thanaError), !district)}
            aria-expanded={thanaOpen}
            aria-haspopup="listbox"
           tint={0.5}>
            <div className="flex items-center gap-2 min-w-0">
              <Building2 className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" strokeWidth={1.5} />
              {matchedThana ? (
                <span className="text-xs sm:text-sm font-medium text-zinc-900 dark:text-white truncate">
                  {formatThanaLabel(matchedThana)}
                </span>
              ) : thana ? (
                <span className="text-xs sm:text-sm font-medium text-zinc-900 dark:text-white truncate">
                  {thana}
                </span>
              ) : (
                <span className="text-xs sm:text-sm text-zinc-400 dark:text-zinc-500 truncate">
                  {district
                    ? isBn
                      ? 'থানা / উপজেলা / এলাকা নির্বাচন করুন'
                      : 'Select thana / upazila / area'
                    : isBn
                      ? 'আগে জেলা নির্বাচন করুন'
                      : 'Select district first'}
                </span>
              )}
            </div>
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
                thanaOpen ? 'rotate-180' : ''
              }`}
              strokeWidth={1.5}
            />
          </GlassButton>

          {thanaOpen && district && (
            <div className="absolute left-0 right-0 z-50 mt-1.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-lg overflow-hidden">
              <div className="p-2 border-b border-zinc-100 dark:border-zinc-800">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 pointer-events-none" strokeWidth={1.5} />
                  <input
                    ref={thanaSearchRef}
                    type="text"
                    value={thanaQuery}
                    onChange={(e) => setThanaQuery(e.target.value)}
                    placeholder={isBn ? 'থানা, উপজেলা বা এলাকা লিখুন...' : 'Search thana, upazila, or area...'}
                    className="w-full pl-8 pr-7 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-[8px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c]"
                  />
                  {thanaQuery && (
                    <GlassButton
                      type="button"
                      onClick={() => setThanaQuery('')}
                      className="absolute right-2 text-zinc-400 hover:text-zinc-600 cursor-pointer"
                      aria-label="Clear search"
                     tint={0.5}>
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </GlassButton>
                  )}
                </div>
              </div>
              <div className="max-h-64 overflow-y-auto p-1.5 space-y-2">
                {cityThanas.length > 0 && (
                  <div className="space-y-0.5">
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400 bg-sky-50/70 dark:bg-sky-950/40 rounded-[6px] sticky top-0">
                      {isBn ? `শহর / সিটি এলাকা (${cityThanas.length})` : `City / Sadar Areas (${cityThanas.length})`}
                    </div>
                    {cityThanas.map(renderThanaRow)}
                  </div>
                )}

                {upazilaThanas.length > 0 && (
                  <div className="space-y-0.5">
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-900/70 rounded-[6px] sticky top-0">
                      {isBn ? `উপজেলা / অন্যান্য থানা (${upazilaThanas.length})` : `Upazilas / Thanas (${upazilaThanas.length})`}
                    </div>
                    {upazilaThanas.map(renderThanaRow)}
                  </div>
                )}

                {thanaQuery.trim().length >= 2 && filteredThanas.length === 0 && (
                  <div className="p-2 text-center space-y-2">
                    <p className="text-xs text-zinc-400">
                      {isBn ? 'তালিকায় পাওয়া যায়নি' : 'Not found in list'}
                    </p>
                    <GlassButton
                      type="button"
                      onClick={() => handleSelectThana(thanaQuery.trim())}
                      className="w-full px-3 py-2 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-950/60 text-[#c2410c] dark:text-orange-300 border border-orange-200 dark:border-orange-900/60 rounded-[8px] text-xs font-semibold cursor-pointer"
                     material="tinted" tint={0.5}>
                      {isBn
                        ? `"${thanaQuery.trim()}" হিসেবে ব্যবহার করুন`
                        : `Use "${thanaQuery.trim()}"`}
                    </GlassButton>
                  </div>
                )}

                {thanaQuery.trim().length < 2 && filteredThanas.length === 0 && (
                  <p className="py-5 text-center text-xs text-zinc-400">
                    {isBn ? 'কোনো থানা বা এলাকা পাওয়া যায়নি' : 'No area found'}
                  </p>
                )}
              </div>
            </div>
          )}

          {thanaError && (
            <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {thanaError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
