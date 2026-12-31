import { SellerProfileData } from '../types';

export function toBengaliNumber(val: string | number): string {
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(val).replace(/\d/g, (d) => bnDigits[parseInt(d, 10)] || d);
}

export function formatProfileDate(dateStr?: string | null): string {
  if (!dateStr) return '০১ জানুয়ারি ২০২৬';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

export function formatEnglishDate(dateStr?: string | null): string {
  if (!dateStr) return '01 Jan 2026';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

export function calculateProfileCompletion(
  profile: Partial<SellerProfileData> | null,
  lang: string = 'bn'
): {
  percentage: number;
  completedCount: number;
  totalCount: number;
  missingFields: string[];
} {
  const isBn = lang === 'bn';

  if (!profile) {
    return {
      percentage: 0,
      completedCount: 0,
      totalCount: 6,
      missingFields: isBn
        ? ['ব্যক্তিগত তথ্য', 'ঠিকানা', 'শপের তথ্য']
        : ['Personal Info', 'Address', 'Business Name'],
    };
  }

  const checks = [
    {
      key: 'personal_name',
      label: isBn ? 'পূর্ণ নাম' : 'Full Name',
      valid: Boolean(profile.personal_name?.trim()),
    },
    {
      key: 'email',
      label: isBn ? 'ইমেইল অ্যাড্রেস' : 'Email Address',
      valid: Boolean(profile.email?.trim()),
    },
    {
      key: 'mobile_number',
      label: isBn ? 'মোবাইল নম্বর' : 'Mobile Number',
      valid: Boolean(profile.mobile_number?.trim()),
    },
    {
      key: 'business_name',
      label: isBn ? 'শপের নাম' : 'Shop Name',
      valid: Boolean(profile.business_name?.trim()),
    },
    {
      key: 'district',
      label: isBn ? 'জেলা' : 'District',
      valid: Boolean(profile.district?.trim()),
    },
    {
      key: 'address',
      label: isBn ? 'সম্পূর্ণ ঠিকানা' : 'Full Address',
      valid: Boolean(profile.address?.trim()),
    },
  ];

  const totalCount = checks.length;
  const completedCount = checks.filter((c) => c.valid).length;
  const percentage = Math.round((completedCount / totalCount) * 100);
  const missingFields = checks.filter((c) => !c.valid).map((c) => c.label);

  return {
    percentage,
    completedCount,
    totalCount,
    missingFields,
  };
}

export function maskPhoneNumber(phone?: string | null): string {
  if (!phone) return '—';
  const clean = phone.trim();
  if (clean.length < 8) return clean;
  return clean.slice(0, 3) + '••••' + clean.slice(-4);
}

export function maskEmail(email?: string | null): string {
  if (!email) return '—';
  const parts = email.split('@');
  if (parts.length !== 2) return email;
  const name = parts[0];
  const domain = parts[1];
  const maskedName = name.length <= 2 ? name + '***' : name[0] + '***' + name[name.length - 1];
  return `${maskedName}@${domain}`;
}
