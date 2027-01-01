import { useState } from 'react';
import { GlassButton } from '@/components/liquid-glass';

export type TvStatusMode = '404' | 'offline';
export type TvCabinetTheme = 'classic' | 'orange' | 'navy' | 'crimson';
export type TvScreenMode = 'static' | 'smpte';

interface RetroTvStatusProps {
  mode: TvStatusMode;
  screenText?: string;
  backdropText?: string;
  defaultTheme?: TvCabinetTheme;
  defaultScreenMode?: TvScreenMode;
  showControls?: boolean;
  isBangla?: boolean;
}

const CABINET_THEMES: { id: TvCabinetTheme; labelEn: string; labelBn: string; swatchClass: string }[] = [
  { id: 'classic', labelEn: 'Amber', labelBn: 'অ্যাম্বার', swatchClass: 'bg-[#d36604]' },
  { id: 'orange', labelEn: 'Bexo Orange', labelBn: 'বেক্সো অরেঞ্জ', swatchClass: 'bg-[#f36b16]' },
  { id: 'navy', labelEn: 'Bexo Navy', labelBn: 'বেক্সো নেভি', swatchClass: 'bg-[#104b98]' },
  { id: 'crimson', labelEn: 'Bexo Red', labelBn: 'বেক্সো রেড', swatchClass: 'bg-[#e51b23]' },
];

const TV_THEME_STORAGE_KEY = 'bexo_tv_cabinet_theme';
const TV_SCREEN_STORAGE_KEY = 'bexo_tv_screen_mode';

function readStoredTheme(fallback: TvCabinetTheme): TvCabinetTheme {
  try {
    const val = localStorage.getItem(TV_THEME_STORAGE_KEY);
    if (val === 'classic' || val === 'orange' || val === 'navy' || val === 'crimson') {
      return val;
    }
  } catch {}
  return fallback;
}

function readStoredScreenMode(fallback: TvScreenMode): TvScreenMode {
  try {
    const val = localStorage.getItem(TV_SCREEN_STORAGE_KEY);
    if (val === 'static' || val === 'smpte') {
      return val;
    }
  } catch {}
  return fallback;
}

export default function RetroTvStatus({
  mode,
  screenText,
  backdropText,
  defaultTheme = 'classic',
  defaultScreenMode = 'static',
  showControls = true,
  isBangla = true,
}: RetroTvStatusProps) {
  const [cabinetTheme, setCabinetTheme] = useState<TvCabinetTheme>(() =>
    readStoredTheme(defaultTheme)
  );
  const [screenMode, setScreenMode] = useState<TvScreenMode>(() =>
    readStoredScreenMode(defaultScreenMode)
  );

  const resolvedScreenText =
    screenText ?? (mode === 'offline' ? 'OFFLINE' : 'NOT FOUND');
  const resolvedBackdrop = (
    backdropText ?? (mode === 'offline' ? 'OFF' : '404')
  )
    .slice(0, 3)
    .padEnd(3, ' ')
    .split('');

  const handleSelectTheme = (theme: TvCabinetTheme) => {
    setCabinetTheme(theme);
    try {
      localStorage.setItem(TV_THEME_STORAGE_KEY, theme);
    } catch {}
  };

  const handleToggleScreenMode = () => {
    const next: TvScreenMode = screenMode === 'static' ? 'smpte' : 'static';
    setScreenMode(next);
    try {
      localStorage.setItem(TV_SCREEN_STORAGE_KEY, next);
    } catch {}
  };

  const handleCycleTheme = () => {
    const idx = CABINET_THEMES.findIndex((t) => t.id === cabinetTheme);
    const next = CABINET_THEMES[(idx + 1) % CABINET_THEMES.length].id;
    handleSelectTheme(next);
  };

  return (
    <div className="flex flex-col items-center">
      <div
        className="bexo-tv-wrapper"
        data-tv-theme={cabinetTheme}
        role="img"
        aria-label={
          mode === 'offline'
            ? 'Retro television displaying offline signal'
            : 'Retro television displaying 404 not found'
        }
      >
        <div className="bexo-tv-main">
          <div className="bexo-tv-antenna">
            <div className="bexo-tv-antenna-shadow" />
            <div className="bexo-tv-a1" />
            <div className="bexo-tv-a1d" />
            <div className="bexo-tv-a2" />
            <div className="bexo-tv-a2d" />
          </div>

          <div className="bexo-tv-cabinet">
            <div>
              <svg
                xmlSpace="preserve"
                viewBox="0 0 189.929 189.929"
                xmlns="http://www.w3.org/2000/svg"
                className="bexo-tv-curve-svg"
                aria-hidden="true"
              >
                <path d="M70.343,70.343c-30.554,30.553-44.806,72.7-39.102,115.635l-29.738,3.951C-5.442,137.659,11.917,86.34,49.129,49.13C86.34,11.918,137.664-5.445,189.928,1.502l-3.95,29.738C143.041,25.54,100.895,39.789,70.343,70.343z" />
              </svg>
            </div>

            <div className="bexo-tv-display-div">
              <div className="bexo-tv-screen-out">
                <div className="bexo-tv-screen-out1">
                  <div
                    className={`bexo-tv-screen ${
                      screenMode === 'smpte' ? 'bexo-tv-screen--smpte' : ''
                    }`}
                  >
                    <span className="bexo-tv-screen-label">{resolvedScreenText}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bexo-tv-lines" aria-hidden="true">
              <div className="bexo-tv-line1" />
              <div className="bexo-tv-line2" />
              <div className="bexo-tv-line3" />
            </div>

            <div className="bexo-tv-buttons-div">
              <GlassButton
                type="button"
                onClick={handleToggleScreenMode}
                className="bexo-tv-dial-1"
                title={
                  isBangla
                    ? 'স্ক্রিন সিগন্যাল পরিবর্তন করুন'
                    : 'Switch TV signal pattern'
                }
                aria-label={
                  isBangla
                    ? 'স্ক্রিন সিগন্যাল পরিবর্তন করুন'
                    : 'Switch TV signal pattern'
                }
               tint={0.5}>
                <span />
              </GlassButton>

              <GlassButton
                type="button"
                onClick={handleCycleTheme}
                className="bexo-tv-dial-2"
                title={
                  isBangla
                    ? 'টিভির রঙ পরিবর্তন করুন'
                    : 'Cycle TV cabinet theme'
                }
                aria-label={
                  isBangla
                    ? 'টিভির রঙ পরিবর্তন করুন'
                    : 'Cycle TV cabinet theme'
                }
               tint={0.5}/>

              <div className="bexo-tv-speakers" aria-hidden="true">
                <div className="bexo-tv-speakers-dots">
                  <div className="bexo-tv-speaker-dot" />
                  <div className="bexo-tv-speaker-dot" />
                  <div className="bexo-tv-speaker-dot" />
                </div>
                <div className="bexo-tv-speaker-slot" />
                <div className="bexo-tv-speaker-slot" />
              </div>
            </div>
          </div>

          <div className="bexo-tv-bottom" aria-hidden="true">
            <div className="bexo-tv-base1" />
            <div className="bexo-tv-base2" />
            <div className="bexo-tv-base3" />
          </div>
        </div>

        <div className="bexo-tv-backdrop" aria-hidden="true">
          {resolvedBackdrop.map((char, idx) => (
            <div key={idx} className="bexo-tv-backdrop-char">
              {char}
            </div>
          ))}
        </div>
      </div>

      {showControls && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3 text-xs text-zinc-600 dark:text-zinc-400">
          <div className="inline-flex items-center gap-1 p-1 rounded-[8px] bg-zinc-200/80 dark:bg-zinc-800/80">
            <GlassButton
              type="button"
              onClick={() => {
                setScreenMode('static');
                try {
                  localStorage.setItem(TV_SCREEN_STORAGE_KEY, 'static');
                } catch {}
              }}
              className={`px-2.5 py-1 rounded-[6px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                screenMode === 'static'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
             material="tinted" tint={0.5}>
              {isBangla ? 'স্ট্যাটিক' : 'Static'}
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => {
                setScreenMode('smpte');
                try {
                  localStorage.setItem(TV_SCREEN_STORAGE_KEY, 'smpte');
                } catch {}
              }}
              className={`px-2.5 py-1 rounded-[6px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                screenMode === 'smpte'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
             material="tinted" tint={0.5}>
              {isBangla ? 'কালার বার' : 'Color Bars'}
            </GlassButton>
          </div>

          <div
            className="inline-flex items-center gap-1.5"
            role="group"
            aria-label={isBangla ? 'টিভি থিম নির্বাচন' : 'Select TV theme'}
          >
            {CABINET_THEMES.map((item) => {
              const active = cabinetTheme === item.id;
              return (
                <GlassButton
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTheme(item.id)}
                  aria-label={isBangla ? item.labelBn : item.labelEn}
                  title={isBangla ? item.labelBn : item.labelEn}
                  className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                    item.swatchClass
                  } ${
                    active
                      ? 'border-zinc-900 dark:border-white scale-110'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                 tint={0.5}/>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
