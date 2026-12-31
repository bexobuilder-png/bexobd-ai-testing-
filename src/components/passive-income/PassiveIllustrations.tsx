import React from 'react';

/**
 * Hero illustration: Bexo BD coin jar, stacked Taka coins, and rising blue bar chart with orange growth arrow.
 */
export function PassiveHeroIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 160"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pi_jar_glass" x1="88" y1="32" x2="152" y2="140" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="0.5" stopColor="#E0F2FE" stopOpacity="0.72" />
          <stop offset="1" stopColor="#BAE6FD" stopOpacity="0.85" />
        </linearGradient>
        <linearGradient id="pi_coin_gold" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#FDE047" />
          <stop offset="0.5" stopColor="#F59E0B" />
          <stop offset="1" stopColor="#D97706" />
        </linearGradient>
        <linearGradient id="pi_bar_blue" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#3B82F6" />
          <stop offset="1" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id="pi_arrow_orange" x1="148" y1="90" x2="225" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FB923C" />
          <stop offset="1" stopColor="#EA580C" />
        </linearGradient>
      </defs>

      {/* Soft ground shadow */}
      <ellipse cx="128" cy="144" rx="95" ry="9" fill="#93C5FD" fillOpacity="0.32" />

      {/* Sparkle accents */}
      <path d="M58 46L66 52M52 60L62 62M61 74L68 70" stroke="#F59E0B" strokeWidth="3.2" strokeLinecap="round" />

      {/* Rising blue bar chart on the right */}
      <rect x="164" y="96" width="16" height="44" rx="4" fill="url(#pi_bar_blue)" />
      <rect x="184" y="76" width="16" height="64" rx="4" fill="url(#pi_bar_blue)" />
      <rect x="204" y="52" width="16" height="88" rx="4" fill="url(#pi_bar_blue)" />

      {/* Glass jar */}
      <rect x="94" y="24" width="52" height="12" rx="4" fill="#1E3A8A" />
      <rect x="99" y="34" width="42" height="6" rx="2" fill="#3B82F6" fillOpacity="0.4" />
      <rect x="84" y="38" width="72" height="102" rx="18" fill="url(#pi_jar_glass)" stroke="#93C5FD" strokeWidth="2.5" />

      {/* Coins inside jar */}
      <ellipse cx="105" cy="126" rx="14" ry="6" fill="#D97706" />
      <ellipse cx="105" cy="123" rx="14" ry="6" fill="#FBBF24" />
      <ellipse cx="133" cy="127" rx="14" ry="6" fill="#D97706" />
      <ellipse cx="133" cy="124" rx="14" ry="6" fill="#FBBF24" />
      <ellipse cx="118" cy="116" rx="16" ry="7" fill="#D97706" />
      <ellipse cx="118" cy="112" rx="16" ry="7" fill="#FCD34D" />
      <ellipse cx="106" cy="100" rx="14" ry="6" fill="#F59E0B" />
      <ellipse cx="106" cy="96" rx="14" ry="6" fill="#FDE047" />
      <ellipse cx="132" cy="101" rx="14" ry="6" fill="#F59E0B" />
      <ellipse cx="132" cy="97" rx="14" ry="6" fill="#FDE047" />
      <ellipse cx="120" cy="84" rx="15" ry="6.5" fill="#F59E0B" />
      <ellipse cx="120" cy="80" rx="15" ry="6.5" fill="#FDE047" />
      <circle cx="118" cy="63" r="11" fill="url(#pi_coin_gold)" stroke="#FEF08A" strokeWidth="1.5" />
      <text x="118" y="67.5" textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="900">৳</text>

      {/* Bexo BD white label on jar */}
      <rect x="92" y="88" width="56" height="24" rx="6" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1.5" />
      <text x="120" y="104" textAnchor="middle" fontSize="11.5" fontWeight="900" fontFamily="sans-serif">
        <tspan fill="#E51B23">Bexo </tspan>
        <tspan fill="#104B98">BD</tspan>
      </text>

      {/* Stacked coins to the left of jar */}
      {[134, 127, 120, 113, 106].map((y, idx) => (
        <g key={`c1-${idx}`}>
          <ellipse cx="64" cy={y + 3} rx="14" ry="5" fill="#B45309" />
          <ellipse cx="64" cy={y} rx="14" ry="5" fill={idx === 4 ? '#FDE047' : '#FBBF24'} />
        </g>
      ))}
      {[136, 129, 122].map((y, idx) => (
        <g key={`c2-${idx}`}>
          <ellipse cx="38" cy={y + 3} rx="13" ry="4.8" fill="#B45309" />
          <ellipse cx="38" cy={y} rx="13" ry="4.8" fill={idx === 2 ? '#FDE047' : '#F59E0B'} />
        </g>
      ))}

      {/* Sweeping orange arrow over bars */}
      <path
        d="M150 96C174 84 196 63 216 32"
        stroke="url(#pi_arrow_orange)"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <path d="M202 31L221 25L220 45Z" fill="#EA580C" />
    </svg>
  );
}

/**
 * Illustration for "প্যাসিভ ইনকাম কি?": Laptop showing growth chart + coin stacks + potted plant.
 */
export function WhatIsPassiveIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 180 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="92" cy="116" rx="74" ry="7" fill="#DBEAFE" />

      {/* Potted plant on left */}
      <path d="M24 94H44L41 112H27L24 94Z" fill="#CBD5E1" stroke="#94A3B8" strokeWidth="1.5" />
      <path d="M34 94V72" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M34 84C24 82 20 74 23 68C29 69 34 75 34 84Z" fill="#22C55E" />
      <path d="M34 78C43 76 47 68 44 62C38 64 34 70 34 78Z" fill="#16A34A" />

      {/* Laptop screen */}
      <rect x="48" y="34" width="90" height="62" rx="7" fill="#1E293B" />
      <rect x="53" y="39" width="80" height="52" rx="4" fill="#EFF6FF" />

      {/* Bar chart inside laptop */}
      <rect x="61" y="72" width="10" height="14" rx="2" fill="#60A5FA" />
      <rect x="75" y="64" width="10" height="22" rx="2" fill="#3B82F6" />
      <rect x="89" y="56" width="10" height="30" rx="2" fill="#2563EB" />
      <rect x="103" y="48" width="10" height="38" rx="2" fill="#1D4ED8" />

      {/* Growth arrow inside laptop */}
      <path d="M58 68L78 58L94 52L120 34" stroke="#F97316" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M111 33L124 31L121 43Z" fill="#EA580C" />

      {/* Laptop base */}
      <path d="M38 96H148L142 106H44L38 96Z" fill="#94A3B8" />
      <rect x="80" y="96" width="26" height="3" rx="1.5" fill="#E2E8F0" />

      {/* Coin stacks on right */}
      {[108, 102, 96, 90, 84, 78].map((y, idx) => (
        <g key={`lc1-${idx}`}>
          <ellipse cx="144" cy={y + 2.5} rx="12" ry="4.5" fill="#B45309" />
          <ellipse cx="144" cy={y} rx="12" ry="4.5" fill={idx === 5 ? '#FDE047' : '#FBBF24'} />
        </g>
      ))}
      {[110, 104, 98, 92].map((y, idx) => (
        <g key={`lc2-${idx}`}>
          <ellipse cx="122" cy={y + 2.5} rx="11" ry="4.2" fill="#B45309" />
          <ellipse cx="122" cy={y} rx="11" ry="4.2" fill={idx === 3 ? '#FDE047' : '#F59E0B'} />
        </g>
      ))}
    </svg>
  );
}

/**
 * Illustration for "কিভাবে প্যাসিভ ইনকাম করবেন?": Smartphone with wallet, coin, checkmark & orange ribbon.
 */
export function HowToStartIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 140"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="80" cy="128" rx="52" ry="6" fill="#DBEAFE" />

      {/* Soft leaves behind phone */}
      <path d="M38 110C22 92 22 65 36 52C44 68 44 92 38 110Z" fill="#DBEAFE" />
      <path d="M122 110C138 92 138 65 124 52C116 68 116 92 122 110Z" fill="#DBEAFE" />

      {/* Accent rays */}
      <path d="M128 36L137 32M131 48L141 47M127 59L136 63" stroke="#F59E0B" strokeWidth="2.8" strokeLinecap="round" />

      {/* Smartphone body */}
      <rect x="44" y="16" width="72" height="108" rx="13" fill="#1E293B" />
      <rect x="49" y="22" width="62" height="96" rx="9" fill="#F8FAFC" />
      <rect x="70" y="25" width="20" height="3" rx="1.5" fill="#CBD5E1" />

      {/* Gold coin peeking above wallet */}
      <circle cx="80" cy="44" r="11" fill="#FBBF24" stroke="#FDE047" strokeWidth="2" />
      <text x="80" y="48" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="900">৳</text>

      {/* Blue wallet inside screen */}
      <rect x="57" y="45" width="46" height="30" rx="6" fill="#2563EB" />
      <rect x="85" y="55" width="18" height="10" rx="3" fill="#1E40AF" />
      <circle cx="91" cy="60" r="2.2" fill="#FDE047" />

      {/* Green check circle */}
      <circle cx="80" cy="87" r="10" fill="#10B981" />
      <path d="M75.5 87L78.5 90L85 83.5" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

      {/* Orange ribbon banner */}
      <path d="M28 88C54 103 106 103 132 88L127 109C102 122 58 122 33 109L28 88Z" fill="#F97316" />
      <text x="80" y="106" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="800" fontFamily="sans-serif">
        Passive Income
      </text>
    </svg>
  );
}

/**
 * Illustration for "সেলার কোড কি এবং কিভাবে পাবেন?": Verified seller badge + 7 orders milestone.
 */
export function SellerCodeIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="80" cy="116" rx="58" ry="6" fill="#EDE9FE" />
      <rect x="26" y="24" width="108" height="76" rx="14" fill="#EEF2FF" stroke="#C7D2FE" strokeWidth="2" />
      <rect x="38" y="38" width="54" height="10" rx="5" fill="#2563EB" />
      <rect x="38" y="55" width="72" height="7" rx="3.5" fill="#93C5FD" />
      <rect x="38" y="68" width="44" height="18" rx="6" fill="#FFFFFF" stroke="#BFDBFE" strokeWidth="1.5" />
      <text x="60" y="80.5" textAnchor="middle" fill="#1E3A8A" fontSize="9.5" fontWeight="900" fontFamily="monospace">
        BEXO-7X
      </text>
      {/* Verified seal */}
      <circle cx="116" cy="74" r="20" fill="#10B981" />
      <circle cx="116" cy="74" r="15" fill="#059669" />
      <path d="M109.5 74L114 78.5L123 69.5" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {/* 7 milestone badge */}
      <circle cx="128" cy="28" r="15" fill="#F97316" stroke="#FFFFFF" strokeWidth="2.5" />
      <text x="128" y="33" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="900">৭</text>
    </svg>
  );
}

/**
 * Illustration for "সেলস কমিশন রেট": Commission tiers & Taka coin growth.
 */
export function CommissionRateIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="80" cy="116" rx="56" ry="6" fill="#DCFCE7" />
      <rect x="30" y="76" width="20" height="32" rx="5" fill="#93C5FD" />
      <rect x="56" y="60" width="20" height="48" rx="5" fill="#3B82F6" />
      <rect x="82" y="42" width="20" height="66" rx="5" fill="#1D4ED8" />
      <circle cx="118" cy="46" r="22" fill="#FBBF24" stroke="#FEF08A" strokeWidth="2.5" />
      <text x="118" y="53" textAnchor="middle" fill="#78350F" fontSize="20" fontWeight="900">৳১</text>
      <path d="M28 66L66 48L98 28" stroke="#10B981" strokeWidth="4" strokeLinecap="round" />
      <path d="M90 25L103 24L99 36Z" fill="#10B981" />
    </svg>
  );
}

/**
 * Illustration for "বেক্সো বিডির নীতি ও শর্তাবলী": Trust shield & verified policy checklist.
 */
export function PolicyShieldIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="80" cy="116" rx="54" ry="6" fill="#FFE4E6" />
      <path
        d="M80 18L124 34V64C124 89 105 106 80 114C55 106 36 89 36 64V34L80 18Z"
        fill="#2563EB"
      />
      <path
        d="M80 26L116 39V64C116 84 100 98 80 105C60 98 44 84 44 64V39L80 26Z"
        fill="#EFF6FF"
      />
      <circle cx="80" cy="64" r="18" fill="#10B981" />
      <path d="M72 64L77.5 69.5L89 58" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Illustration for Passive Income Dashboard header: Orange Taka money bag, gold coins, and rising blue bar chart.
 */
export function PassiveDashboardBannerIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 210 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pid_bag" x1="65" y1="22" x2="115" y2="108" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FF9E00" />
          <stop offset="0.55" stopColor="#F97316" />
          <stop offset="1" stopColor="#EA580C" />
        </linearGradient>
        <linearGradient id="pid_bar" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#3B82F6" />
          <stop offset="1" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>

      <ellipse cx="105" cy="108" rx="92" ry="7" fill="#93C5FD" fillOpacity="0.32" />

      {/* Left stacked gold coins */}
      {[101, 95, 89, 83, 77].map((y, idx) => (
        <g key={`dl-${idx}`}>
          <ellipse cx="32" cy={y + 2.5} rx="13" ry="4.5" fill="#B45309" />
          <ellipse cx="32" cy={y} rx="13" ry="4.5" fill={idx === 4 ? '#FDE047' : '#FBBF24'} />
        </g>
      ))}
      {[102, 96, 90].map((y, idx) => (
        <g key={`dl2-${idx}`}>
          <ellipse cx="52" cy={y + 2.2} rx="11" ry="4" fill="#B45309" />
          <ellipse cx="52" cy={y} rx="11" ry="4" fill={idx === 2 ? '#FDE047' : '#F59E0B'} />
        </g>
      ))}

      {/* Orange Taka Money Bag */}
      <path d="M77 20C74 14 82 10 89 14C94 10 104 12 101 20L96 31H82L77 20Z" fill="#EA580C" />
      <rect x="78" y="29" width="22" height="5.5" rx="2.75" fill="#B45309" />
      <path
        d="M78 34C61 45 55 68 58 88C61 102 74 107 89 107C104 107 117 102 120 88C123 68 117 45 100 34H78Z"
        fill="url(#pid_bag)"
      />
      <circle cx="89" cy="71" r="15" fill="#FFF7ED" fillOpacity="0.22" />
      <text x="89" y="78" textAnchor="middle" fill="#FFFFFF" fontSize="22" fontWeight="900">৳</text>

      {/* Front right coin stack */}
      {[102, 96, 90, 84].map((y, idx) => (
        <g key={`dr-${idx}`}>
          <ellipse cx="122" cy={y + 2.2} rx="11" ry="4" fill="#B45309" />
          <ellipse cx="122" cy={y} rx="11" ry="4" fill={idx === 3 ? '#FDE047' : '#FBBF24'} />
        </g>
      ))}

      {/* Rising blue bar chart */}
      <rect x="142" y="74" width="14" height="32" rx="3.5" fill="url(#pid_bar)" />
      <rect x="160" y="56" width="14" height="50" rx="3.5" fill="url(#pid_bar)" />
      <rect x="178" y="36" width="14" height="70" rx="3.5" fill="url(#pid_bar)" />

      {/* Sweeping orange upward arrow */}
      <path d="M128 76C152 65 171 45 190 19" stroke="#EA580C" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M177 18L194 13L193 31Z" fill="#EA580C" />
    </svg>
  );
}
