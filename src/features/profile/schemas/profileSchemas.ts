import { z } from 'zod';

const bdPhoneRegex = /^(?:\+?88)?01[3-9]\d{8}$/;

export const personalSchema = z.object({
  personal_name: z
    .string()
    .min(2, { message: 'নাম ন্যূনতম ২ অক্ষরের হতে হবে (Full name is required)' })
    .max(80, { message: 'নাম সর্বোচ্চ ৮০ অক্ষরের মধ্যে হতে হবে' }),
  email: z
    .string()
    .min(1, { message: 'ইমেইল অ্যাড্রেস প্রদান করুন' })
    .email({ message: 'একটি সঠিক ইমেইল ঠিকানা দিন (Valid email is required)' }),
  mobile_number: z
    .string()
    .min(1, { message: 'মোবাইল নম্বর প্রদান করুন' })
    .refine((val) => bdPhoneRegex.test(val.replace(/\s+/g, '')), {
      message: 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)',
    }),
  whatsapp_number: z
    .string()
    .optional()
    .refine((val) => !val || bdPhoneRegex.test(val.replace(/\s+/g, '')), {
      message: 'সঠিক হোয়াটসঅ্যাপ নম্বর দিন অথবা খালি রাখুন',
    }),
  avatar_url: z.string().optional(),
});

export const businessSchema = z.object({
  business_name: z
    .string()
    .min(2, { message: 'শপ বা ব্র্যান্ডের নাম দিন (Shop/Business name is required)' })
    .max(100, { message: 'নাম সর্বোচ্চ ১০০ অক্ষরের মধ্যে হতে হবে' }),
  facebook_page: z
    .string()
    .max(100, { message: 'ফেসবুক পেজের নাম সর্বোচ্চ ১০০ অক্ষরের হতে হবে' })
    .optional()
    .or(z.literal('')),
  facebook_url: z
    .string()
    .optional()
    .refine((val) => !val || /^https?:\/\/.+/i.test(val.trim()), {
      message: 'সঠিক URL লিংক দিন (যেমন: https://facebook.com/yourpage)',
    })
    .or(z.literal('')),
  business_description: z
    .string()
    .max(500, { message: 'বিবরণ সর্বোচ্চ ৫০০ অক্ষরের হতে পারবে' })
    .optional()
    .or(z.literal('')),
});

export const addressSchema = z.object({
  district: z
    .string()
    .min(1, { message: 'জেলা নির্বাচন করুন (Please select a district)' }),
  thana: z
    .string()
    .min(1, { message: 'থানা বা উপজেলা নির্বাচন করুন (Please select a thana/upazila)' }),
  union_area: z
    .string()
    .max(120, { message: 'এলাকা বা ইউনিয়ন সর্বোচ্চ ১২০ অক্ষর হতে পারবে' })
    .optional()
    .or(z.literal('')),
  address: z
    .string()
    .min(5, { message: 'সম্পূর্ণ ঠিকানা বিস্তারিত লিখুন (Detailed address is required, min 5 characters)' })
    .max(300, { message: 'ঠিকানা সর্বোচ্চ ৩০০ অক্ষরের হতে পারবে' }),
});

export const changePasswordSchema = z
  .object({
    current_password: z
      .string()
      .min(1, { message: 'বর্তমান পাসওয়ার্ড প্রদান করুন (Current password is required)' }),
    new_password: z
      .string()
      .min(6, { message: 'নতুন পাসওয়ার্ড ন্যূনতম ৬ অক্ষরের হতে হবে (Min 6 characters)' })
      .max(64, { message: 'পাসওয়ার্ড সর্বোচ্চ ৬৪ অক্ষরের হতে হবে' }),
    confirm_password: z
      .string()
      .min(1, { message: 'পাসওয়ার্ড নিশ্চিতকরণ প্রদান করুন' }),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: 'নতুন পাসওয়ার্ড এবং নিশ্চিতকরণ পাসওয়ার্ড মিলছে না (Passwords do not match)',
    path: ['confirm_password'],
  })
  .refine((data) => data.current_password !== data.new_password, {
    message: 'বর্তমান পাসওয়ার্ড এবং নতুন পাসওয়ার্ড একই হতে পারবে না',
    path: ['new_password'],
  });

export const changeMobileSchema = z.object({
  mobile_number: z
    .string()
    .min(1, { message: 'নতুন মোবাইল নম্বর প্রদান করুন' })
    .refine((val) => bdPhoneRegex.test(val.replace(/\s+/g, '')), {
      message: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 01XXXXXXXXX)',
    }),
});

export const changeEmailSchema = z.object({
  email: z
    .string()
    .min(1, { message: 'নতুন ইমেইল অ্যাড্রেস দিন' })
    .email({ message: 'সঠিক ইমেইল অ্যাড্রেস লিখুন' }),
});
