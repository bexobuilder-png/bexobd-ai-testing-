/**
 * Local BexoBD support FAQ & safe fallback answers.
 * Used when GEMINI_API_KEY is missing, rate-limited, or times out so guests and
 * logged-in users always get a fast, accurate answer instead of infinite loading.
 *
 * Guest privacy rule: NEVER reveal wholesale/reseller purchase prices, cost prices,
 * wallet balances, or personal order/account records.
 */

export interface FaqMatchResult {
  text: string;
  escalate: boolean;
  topic: string;
}

function hasBengaliChars(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text);
}

function isAccountSpecificQuery(lower: string): boolean {
  return /(amar order|my order|order status|order number|track my|amar balance|my balance|wallet|account suspend|refund|claim|dispute|password|otp|login problem|wholesale price|reseller price|cost price|কিনা দাম|পাইকারি|রিসেলার প্রাইস|আমার অর্ডার|আমার ব্যালেন্স|রিফান্ড|অভিযোগ|অ্যাকাউন্ট)/.test(
    lower
  );
}

export function matchBexobdFaq(rawText: string, isGuest: boolean): FaqMatchResult | null {
  const clean = String(rawText || '').trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  const isBn = hasBengaliChars(clean);

  // 1. Account-specific / human-agent / private pricing queries -> safe privacy + escalate
  if (/(human|agent|admin|real person|call me|কথা বলতে চাই|এজেন্ট|অ্যাডমিন|সাপোর্ট টিম)/.test(lower)) {
    return {
      topic: 'agent_request',
      escalate: true,
      text: isBn
        ? 'আপনার অনুরোধটি আমাদের সাপোর্ট টিমের কাছে পাঠানো হয়েছে। একজন সাপোর্ট এজেন্ট শিগগিরই উত্তর দেবেন। জরুরি প্রয়োজনে Contact পেজ থেকে যোগাযোগ করতে পারেন।'
        : 'আপনার অনুরোধটি আমাদের সাপোর্ট টিমের কাছে পাঠানো হয়েছে (Our support team will reply shortly).',
    };
  }

  if (/(wholesale|reseller price|cost price|buying price|supplier price|কিনা দাম|পাইকারি দাম|পাইকারি মূল্য|রিসেলার প্রাইস)/.test(lower)) {
    return {
      topic: 'private_pricing',
      escalate: false,
      text: isGuest
        ? 'নিরাপত্তার কারণে গেস্ট চ্যাটে রিসেলার বা পাইকারি মূল্য দেখানো হয় না। অনুগ্রহ করে আপনার BexoBD অ্যাকাউন্টে লগইন করে প্রোডাক্ট পেজ দেখুন।'
        : 'পাইকারি বা ক্রয়মূল্য এই চ্যাটে শেয়ার করা হয় না। অনুগ্রহ করে আপনার ড্যাশবোর্ডের প্রোডাক্ট পেজ দেখুন অথবা নির্দিষ্ট পণ্যের কোড দিয়ে সাপোর্ট টিমে যোগাযোগ করুন।',
    };
  }

  // 2. Delivery charges & dispatch cutoff (matches Dhaka / Sub-Dhaka / Outside / delivery / ডেলিভারি)
  if (
    /(delivery|shipping|courier|charge|dhaka|sub.?dhaka|outside|koto|ডেলিভারি|কুরিয়ার|চার্জ|ঢাকা|সাব.?ঢাকা|বাইরে|পাঠান|সময়|সময়)/.test(
      lower
    )
  ) {
    return {
      topic: 'delivery_charge',
      escalate: false,
      text: isBn
        ? 'BexoBD ডেলিভারি চার্জ:\n• ঢাকা সিটি: ৭০ টাকা\n• সাব-ঢাকা: ১০০ টাকা\n• ঢাকার বাইরে: ১৩০ টাকা\n\nদুপুর ৩:০০ টার আগে কনফার্ম হওয়া অর্ডার একই দিনে কুরিয়ারে বুক করা হয়। ডেলিভারি সময় সাধারণত ঢাকায় ১-২ দিন ও ঢাকার বাইরে ২-৪ কার্যদিবস।'
        : 'BexoBD ডেলিভারি চার্জ (Delivery Charges):\n• Dhaka City: 70 BDT (৭০ টাকা)\n• Sub-Dhaka: 100 BDT (১০০ টাকা)\n• Outside Dhaka: 130 BDT (১৩০ টাকা)\n\nOrders confirmed before 3:00 PM are dispatched the same day (1-2 days in Dhaka, 2-4 working days outside Dhaka).',
    };
  }

  // 3. Cash on Delivery (COD)
  if (/(cod|cash on delivery|advance|ক্যাশ অন|অ্যাডভান্স|অগ্রিম|পেমেন্ট মাধ্যম)/.test(lower)) {
    return {
      topic: 'cod',
      escalate: false,
      text: isBn
        ? 'হ্যাঁ, BexoBD-তে সারা বাংলাদেশে ক্যাশ অন ডেলিভারি (COD) সুবিধা রয়েছে। কাস্টমার পণ্য হাতে পেয়ে টাকা পরিশোধ করতে পারবেন। অর্ডার কনফার্মের সময় কুরিয়ার নীতিমালা অনুযায়ী প্রযোজ্য চার্জ প্রদর্শিত হয়।'
        : 'Yes, Cash on Delivery (COD) is available nationwide across Bangladesh. Customers pay upon receiving the parcel (delivery charge: Dhaka 70 BDT, Sub-Dhaka 100 BDT, Outside Dhaka 130 BDT).',
    };
  }

  // 4. Registration / Reselling onboarding
  if (
    /(register|registration|sign ?up|create account|resell|reseller|join|start|বিনা পুঁজি|রেজিস্ট্রেশন|অ্যাকাউন্ট খুল|রিসেলিং|শুরু করব|নতুন অ্যাকাউন্ট)/.test(
      lower
    )
  ) {
    return {
      topic: 'registration',
      escalate: false,
      text: isBn
        ? 'BexoBD-তে বিনা পুঁজিতে রিসেলিং শুরু করার নিয়ম:\n১. ওয়েবসাইটের Register পেজ থেকে ফ্রি অ্যাকাউন্ট খুলুন।\n২. পছন্দের প্রোডাক্ট বেছে নিয়ে নিজের মার্জিন যোগ করে ফেসবুক/হোয়াটসঅ্যাপে শেয়ার করুন।\n৩. অর্ডার এলে ড্যাশবোর্ডে কাস্টমারের নাম, ঠিকানা ও ফোন নম্বর দিয়ে অর্ডার সাবমিট করুন।\n৪. ডেলিভারি সম্পন্ন হলে আপনার প্রফিট ওয়ালেটে যুক্ত হবে।'
        : 'How to start reselling with BexoBD (zero investment):\n1. Create a free account from the Register page.\n2. Pick products, add your profit margin, and share with customers.\n3. Submit customer orders from your dashboard.\n4. Once delivered, your profit is credited to your wallet for withdrawal.',
    };
  }

  // 5. Profit withdrawal / payout
  if (/(withdraw|payout|bkash|nagad|bank|profit|wallet|balance|উইথড্র|টাকা তুল|পেমেন্ট|প্রফিট|বিকাশ|নগদ|ব্যাংক|ওয়ালেট)/.test(lower)) {
    const guestNote = isGuest
      ? '\n\nআপনার ব্যক্তিগত ব্যালেন্স বা উইথড্র স্ট্যাটাস দেখতে অনুগ্রহ করে BexoBD অ্যাকাউন্টে লগইন করুন।'
      : '';
    return {
      topic: 'withdraw',
      escalate: false,
      text: isBn
        ? `BexoBD-তে অর্ডার সফলভাবে ডেলিভারি হলে প্রফিট আপনার ওয়ালেটে যুক্ত হয়। আপনি bKash, Nagad বা ব্যাংক ট্রান্সফারের মাধ্যমে ড্যাশবোর্ডের Withdraw অপশন থেকে টাকা উত্তোলন করতে পারবেন।${guestNote}`
        : `Once an order is successfully delivered, your profit is added to your BexoBD wallet. You can withdraw via bKash, Nagad, or bank transfer from the Dashboard Withdraw section.${
            isGuest ? ' Please log in to check your personal balance or withdrawal status.' : ''
          }`,
    };
  }

  // 6. Return & exchange policy
  if (/(return|exchange|damage|broken|wrong product|রিটার্ন|এক্সচেঞ্জ|ভাঙা|নষ্ট|ভুল পণ্য|পরিবর্তন)/.test(lower)) {
    return {
      topic: 'return_exchange',
      escalate: false,
      text: isBn
        ? 'রিটার্ন ও এক্সচেঞ্জ নীতিমালা:\n• ডেলিভারি ম্যানের সামনেই পণ্য চেক করে নেওয়ার পরামর্শ দেওয়া হয়।\n• ভাঙা, নষ্ট বা ভুল পণ্য পেলে আনবক্সিং ভিডিও/ছবিসহ দ্রুত সাপোর্ট টিমে অর্ডার নম্বর দিয়ে জানান।\n• ব্যবহার করা বা ক্ষতিগ্রস্ত পণ্যের ক্ষেত্রে রিটার্ন প্রযোজ্য নয়।'
        : 'Return & Exchange Policy:\n• Please inspect parcels in front of the delivery rider.\n• For damaged, defective, or wrong items, contact support promptly with the order number and unboxing video/photo.\n• Used or tampered items are not eligible for return.',
    };
  }

  // 7. Order placement & tracking
  if (/(order|track|status|অর্ডার|ট্র্যাক|স্ট্যাটাস)/.test(lower)) {
    if (isGuest && isAccountSpecificQuery(lower)) {
      return {
        topic: 'guest_order_privacy',
        escalate: false,
        text: 'নিরাপত্তার কারণে গেস্ট চ্যাটে ব্যক্তিগত অর্ডার বা অ্যাকাউন্ট তথ্য দেখানো হয় না। আপনার অর্ডার ট্র্যাক করতে অনুগ্রহ করে BexoBD অ্যাকাউন্টে লগইন করে Orders পেজে যান।',
      };
    }
    return {
      topic: 'order_process',
      escalate: false,
      text: isBn
        ? 'অর্ডার করার নিয়ম: লগইন করে প্রোডাক্ট নির্বাচন করুন, কাস্টমারের নাম, ঠিকানা, ফোন নম্বর ও বিক্রয়মূল্য দিয়ে অর্ডার কনফার্ম করুন। অর্ডার ট্র্যাক করতে ড্যাশবোর্ডের Orders সেকশন দেখুন।'
        : 'To place an order, log in to your dashboard, select a product, and submit customer details and selling price. Track existing orders from the Orders section after logging in.',
    };
  }

  // 8. Greetings
  if (/^(hi|hello|hey|salam|assalam|assalamu|হ্যালো|হাই|সালাম|আসসালামু)/i.test(clean) && clean.length <= 40) {
    return {
      topic: 'greeting',
      escalate: false,
      text: isBn
        ? 'আসসালামু আলাইকুম! BexoBD সাপোর্ট অ্যাসিস্ট্যান্টে স্বাগতম। ডেলিভারি চার্জ, ক্যাশ অন ডেলিভারি (COD), রেজিস্ট্রেশন, উইথড্র বা রিটার্ন নীতিমালা সম্পর্কে জানতে প্রশ্ন লিখুন।'
        : 'আসসালামু আলাইকুম! Welcome to BexoBD Support. Ask me about delivery charges (Dhaka 70 / Sub-Dhaka 100 / Outside 130 BDT), COD, registration, withdrawals, or return policy.',
    };
  }

  return null;
}

export function buildProviderUnavailableFallback(rawText: string, isGuest: boolean): FaqMatchResult {
  const isBn = hasBengaliChars(rawText);
  const loginHint = isGuest
    ? isBn
      ? ' ব্যক্তিগত অর্ডার বা ব্যালেন্সের জন্য অনুগ্রহ করে লগইন করুন।'
      : ' For personal orders or wallet details, please log in.'
    : '';
  return {
    topic: 'provider_fallback',
    escalate: true,
    text: isBn
      ? `দুঃখিত, এই মুহূর্তে আমাদের AI উত্তর সার্ভারে সাময়িক সমস্যা হচ্ছে। আপনার প্রশ্নটি আমাদের সাপোর্ট টিমের কাছে পৌঁছেছে — শিগগিরই একজন এজেন্ট উত্তর দেবেন।${loginHint}\n\nদ্রুত তথ্য: ডেলিভারি চার্জ ঢাকা ৭০ টাকা, সাব-ঢাকা ১০০ টাকা, ঢাকার বাইরে ১৩০ টাকা।`
      : `Sorry, our automated AI service is temporarily unavailable right now. Your question has been queued for a BexoBD support agent who will reply shortly.${loginHint}\n\nQuick info: Delivery charge is Dhaka 70 BDT, Sub-Dhaka 100 BDT, Outside Dhaka 130 BDT.`,
  };
}
