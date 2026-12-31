import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import translationBn from '../locales/bn/translation.json';
import translationEn from '../locales/en/translation.json';

const STORAGE_KEY = 'bexo_language';

const savedLang = (() => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'en' || stored === 'bn') return stored;
  } catch {}
  return 'bn'; // default language Bengali
})();

i18n.use(initReactI18next).init({
  resources: {
    bn: { translation: translationBn },
    en: { translation: translationEn },
  },
  lng: savedLang,
  fallbackLng: 'bn',
  interpolation: {
    escapeValue: false,
  },
});

export const changeLanguage = (lang: 'bn' | 'en') => {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {}
  i18n.changeLanguage(lang);
};

export const getCurrentLanguage = (): 'bn' | 'en' => {
  return (i18n.language === 'en' ? 'en' : 'bn') as 'bn' | 'en';
};

export default i18n;
