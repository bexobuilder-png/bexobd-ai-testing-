import { memo, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

function HeroFlowVisualInner() {
  const [isPaused, setIsPaused] = useState(false);

  return (
    <div className={`w-full max-w-[660px] mx-auto lg:bg-white lg:dark:bg-zinc-900 lg:border lg:border-zinc-200 lg:dark:border-zinc-800 lg:rounded-2xl p-0 lg:p-4 lg:shadow-sm transition-colors ${isPaused ? 'paused' : ''}`}>
      <div className="hero-flow-root">
        {/* Header bar of visual card - Hidden on mobile for seamless hero look */}
        <div className="hidden lg:flex items-center justify-between gap-3 mb-2 px-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
            <span>ড্রপশিপিং কীভাবে কাজ করে</span>
          </div>

          <GlassButton
            type="button"
            onClick={() => setIsPaused(!isPaused)}
            className="w-9 h-9 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 flex items-center justify-center hover:border-[#c2410c] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] cursor-pointer"
            aria-pressed={isPaused}
            aria-label={isPaused ? 'অ্যানিমেশন চালান' : 'অ্যানিমেশন থামান'}
           material="tinted" tint={0.5}>
            {isPaused ? <Play className="w-4 h-4 ml-0.5 stroke-[1.5]" /> : <Pause className="w-4 h-4 stroke-[1.5]" />}
          </GlassButton>
        </div>

        {/* Dynamic SVG Flow Scene */}
        <svg
          className="w-full h-auto block rounded-2xl"
          viewBox="0 0 670 480"
          role="img"
          aria-label="ড্রপশিপিংয়ের ধাপ: কাস্টমার BUY চাপ দিয়ে অর্ডার করে, ড্রপশিপার অর্ডারটি BexoBD গুদামে পাঠায়, গুদাম পার্সেল প্যাক করে ট্রাকে দেয়, ট্রাক কাস্টমারকে পার্সেল পৌঁছে দিয়ে ক্যাশ অন ডেলিভারিতে টাকা নেয়, টাকা গুদামে ফিরে যায় এবং গুদাম ড্রপশিপারকে লাভ পাঠায়।"
        >
          <defs>
            <linearGradient id="bgScene" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#FFFBF7" />
              <stop offset="1" stopColor="#FFF1E6" />
            </linearGradient>
            <linearGradient id="gSkin" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#F8D2AE" />
              <stop offset="1" stopColor="#E6A982" />
            </linearGradient>
            <linearGradient id="gShirt" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#1E56A0" />
              <stop offset="1" stopColor="#10366E" />
            </linearGradient>
            <linearGradient id="gShirtD" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#174584" />
              <stop offset="1" stopColor="#0D2C59" />
            </linearGradient>
            <linearGradient id="gPants" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#D5B085" />
              <stop offset="1" stopColor="#A8825A" />
            </linearGradient>
            <linearGradient id="gRed" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#F66463" />
              <stop offset="1" stopColor="#C92B31" />
            </linearGradient>
            <linearGradient id="gWhite" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#E6EBF2" />
            </linearGradient>
            <linearGradient id="gCab" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#F65B7E" />
              <stop offset="1" stopColor="#BE2149" />
            </linearGradient>
            <linearGradient id="gBlue" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#5E9BFB" />
              <stop offset="1" stopColor="#2757D6" />
            </linearGradient>
            <linearGradient id="gBoxF" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#EBB86E" />
              <stop offset="1" stopColor="#D19748" />
            </linearGradient>
            <linearGradient id="gBoxS" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#C98E44" />
              <stop offset="1" stopColor="#AA7131" />
            </linearGradient>
            <linearGradient id="gBoxT" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#FAE0AE" />
              <stop offset="1" stopColor="#EFC98A" />
            </linearGradient>
            <linearGradient id="gWall" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#EDCFA4" />
              <stop offset="1" stopColor="#D3A773" />
            </linearGradient>
            <linearGradient id="gRoof" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#7A899F" />
              <stop offset="1" stopColor="#4C596D" />
            </linearGradient>
            <linearGradient id="gScreen" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#E6ECF4" />
            </linearGradient>
            <linearGradient id="gGold" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#FFE585" />
              <stop offset="1" stopColor="#F3A41A" />
            </linearGradient>
            <linearGradient id="gOrange" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFC04D" />
              <stop offset="1" stopColor="#F49A1B" />
            </linearGradient>
            <radialGradient id="gShadow">
              <stop offset="0" stopColor="#0B1B3A" stopOpacity="0.24" />
              <stop offset="1" stopColor="#0B1B3A" stopOpacity="0" />
            </radialGradient>

            <marker id="arr" viewBox="0 0 12 12" refX="9" refY="6" markerWidth="15" markerHeight="15" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M1 1 L11 6 L1 11 L4 6 Z" className="arr-ink" />
            </marker>
            <marker id="arrG" viewBox="0 0 12 12" refX="9" refY="6" markerWidth="15" markerHeight="15" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M1 1 L11 6 L1 11 L4 6 Z" className="arr-green" />
            </marker>

            <g id="coinShape">
              <circle r="15" fill="url(#gGold)" stroke="#0B1B3A" strokeWidth="2" />
              <circle r="10.5" fill="none" stroke="#B9770E" strokeWidth="1" opacity="0.55" />
              <text className="coin-t" y="6.5">৳</text>
            </g>
            <g id="cube">
              <polygon points="-40,-10 0,10 0,50 -40,30" fill="url(#gBoxF)" />
              <polygon points="0,10 40,-10 40,30 0,50" fill="url(#gBoxS)" />
              <polygon points="-40,-10 0,-30 40,-10 0,10" fill="url(#gBoxT)" />
              <polygon points="-25,-17.5 -15,-22.5 25,-2.5 15,2.5" fill="#F8E7C2" opacity="0.9" />
              <path d="M10 24 L30 14 V26 L10 36 Z" fill="#fff" opacity="0.85" />
              <path d="M15 27 l5 -2.5 M15 31 l5 -2.5" stroke="#7A5321" strokeWidth="1.6" strokeLinecap="round" />
            </g>
            <g id="hand">
              <path d="M-9 50 L17 50 L21 74 L-14 74 Z" fill="#0B1B3A" />
              <rect x="-9" y="48" width="26" height="6" rx="2" fill="#fff" />
              <rect x="-15" y="22" width="32" height="32" rx="12" fill="url(#gSkin)" />
              <rect x="-6" y="0" width="12" height="34" rx="6" fill="url(#gSkin)" />
              <ellipse cx="-15" cy="38" rx="6" ry="10" fill="url(#gSkin)" transform="rotate(20 -15 38)" />
              <circle cx="8" cy="27" r="6" fill="#EDB78F" />
              <circle cx="13" cy="34" r="6" fill="#E9AE85" />
              <path d="M4 30 q6 -3 12 0" stroke="#D1946B" strokeWidth="1.5" fill="none" strokeLinecap="round" />
            </g>
          </defs>

          <rect width="670" height="480" rx="20" fill="url(#bgScene)" />

          {/* Highlight halos */}
          <ellipse className="halo a halo-c" cx="84" cy="205" rx="70" ry="128" />
          <circle className="halo a halo-s" cx="310" cy="172" r="98" />
          <ellipse className="halo a halo-w" cx="548" cy="172" rx="114" ry="84" />

          {/* Routes */}
          <path className="route" d="M146 185 H244" markerEnd="url(#arr)" />
          <path className="route" d="M374 185 H436" markerEnd="url(#arr)" />
          <path className="route route-g" d="M466 150 H376" markerEnd="url(#arrG)" />
          <path className="route" d="M556 415 H624 V246 H600" markerStart="url(#arr)" markerEnd="url(#arr)" />
          <path className="route" d="M292 415 H172" markerEnd="url(#arr)" />
          <path className="route" d="M52 405 H30 V322" markerEnd="url(#arr)" />

          {/* Customer */}
          <g transform="translate(84 296) scale(0.88)">
            <ellipse cx="0" cy="2" rx="50" ry="10" fill="url(#gShadow)" />
            <path d="M-27 -100 H-2 L-4 -8 H-29 Z" fill="url(#gPants)" />
            <path d="M2 -100 H27 L29 -8 H4 Z" fill="url(#gPants)" />
            <ellipse cx="-18" cy="-3" rx="18" ry="7.5" fill="#8A5A3C" />
            <ellipse cx="20" cy="-3" rx="18" ry="7.5" fill="#8A5A3C" />
            <rect x="-29" y="-104" width="58" height="8" rx="3" fill="#6B4A32" />
            <path d="M-35 -172 Q-35 -184 -22 -186 H22 Q35 -184 35 -172 V-100 H-35 Z" fill="url(#gShirt)" />
            <path d="M-11 -186 H11 V-100 H-11 Z" fill="#fff" />
            <path d="M-35 -172 Q-50 -170 -50 -156 V-112 Q-50 -103 -41 -103 Q-32 -103 -32 -112 V-150 Z" fill="url(#gShirtD)" />
            <circle cx="-41" cy="-98" r="8.5" fill="url(#gSkin)" />
            <path d="M33 -176 Q48 -174 52 -158 L53 -132 Q53 -122 44 -122 Q35 -122 35 -132 Z" fill="url(#gShirtD)" />
            <g transform="rotate(14 50 -134)">
              <rect x="42" y="-152" width="17" height="32" rx="3.5" fill="#1A2233" />
              <rect x="44.5" y="-149" width="12" height="25" rx="2" fill="#93C5FD" />
            </g>
            <circle cx="46" cy="-122" r="8" fill="url(#gSkin)" />
            <rect x="-7" y="-198" width="14" height="16" fill="url(#gSkin)" />
            <ellipse cx="0" cy="-212" rx="18" ry="21" fill="url(#gSkin)" />
            <path d="M-20 -214 Q-22 -240 0 -240 Q23 -240 20 -212 Q14 -225 0 -225 Q-12 -225 -20 -214Z" fill="#2B2330" />
            <path d="M-18 -210 Q-17 -191 0 -190 Q17 -191 18 -210 Q11 -200 0 -200 Q-11 -200 -18 -210Z" fill="#2B2330" />
            <circle cx="-6.5" cy="-214" r="1.7" fill="#2B2330" />
            <circle cx="6.5" cy="-214" r="1.7" fill="#2B2330" />
          </g>

          {/* Delivered parcel at customer */}
          <g transform="translate(102 402)">
            <ellipse cx="0" cy="48" rx="62" ry="10" fill="url(#gShadow)" />
            <g className="a deliv"><use href="#cube" /></g>
          </g>
          <g transform="translate(148 364)">
            <g className="a deliv">
              <circle r="12" fill="#104B98" stroke="#fff" strokeWidth="2.5" />
              <path className="tick" d="M-5.5 0.5 l3.8 3.8 L6 -4" />
            </g>
          </g>

          {/* Dropshipper store */}
          <ellipse cx="310" cy="244" rx="86" ry="8" fill="url(#gShadow)" />
          <rect x="296" y="222" width="28" height="16" fill="#2A3344" />
          <rect x="274" y="234" width="72" height="9" rx="4.5" fill="#1F2736" />
          <rect x="252" y="110" width="116" height="116" rx="13" fill="#2A3344" />
          <rect x="260" y="140" width="100" height="78" rx="5" fill="url(#gScreen)" />
          <rect x="260" y="140" width="100" height="12" fill="#0B1B3A" opacity="0.07" />
          
          {/* Products on screen */}
          <g transform="translate(280 176)" fill="url(#gWhite)" stroke="#5A6780" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
            <path d="M-12 -14 L-4 -17 Q0 -10 4 -17 L12 -14 L9 -5 L6 -7 V14 H-6 V-7 L-9 -5 Z" />
          </g>
          <g transform="translate(312 177)" fill="url(#gWhite)" stroke="#5A6780" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
            <path d="M-10 -4 H10 L12 15 H-12 Z" />
            <path d="M-5 -4 V-9 Q0 -16 5 -9 V-4" fill="none" />
          </g>
          <g transform="translate(343 178)" fill="url(#gWhite)" stroke="#5A6780" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
            <path d="M-15 9 H15 Q17 9 17 6 Q17 0 9 -2 L3 -9 Q-1 -11 -5 -7 L-8 -3 Q-14 0 -16 5 Z" />
            <path d="M-14 5 H16" fill="none" />
            <path d="M-2 -1 l6 4" fill="none" stroke="#E5484D" />
          </g>
          
          {/* Selected product */}
          <g transform="translate(343 178)">
            <g className="a pick">
              <rect x="-24" y="-20" width="48" height="40" rx="8" fill="none" stroke="#EA580C" strokeWidth="3" />
              <circle cx="22" cy="-18" r="8.5" fill="#EA580C" stroke="#fff" strokeWidth="2" />
              <path className="tick" strokeWidth="2" d="M18.5 -18 l2.8 2.8 L26 -21.5" />
            </g>
          </g>
          
          {/* Awning */}
          <g>
            <path d="M244 104 H266 V132 A11 11 0 0 1 244 132 Z" fill="url(#gRed)" />
            <path d="M266 104 H288 V132 A11 11 0 0 1 266 132 Z" fill="url(#gWhite)" />
            <path d="M288 104 H310 V132 A11 11 0 0 1 288 132 Z" fill="url(#gRed)" />
            <path d="M310 104 H332 V132 A11 11 0 0 1 310 132 Z" fill="url(#gWhite)" />
            <path d="M332 104 H354 V132 A11 11 0 0 1 332 132 Z" fill="url(#gRed)" />
            <path d="M354 104 H376 V132 A11 11 0 0 1 354 132 Z" fill="url(#gWhite)" />
            <rect x="241" y="92" width="138" height="14" rx="7" fill="#B02529" />
            <rect x="244" y="94" width="132" height="4" rx="2" fill="#fff" opacity="0.25" />
          </g>

          {/* BexoBD warehouse */}
          <ellipse cx="545" cy="228" rx="118" ry="9" fill="url(#gShadow)" />
          <rect x="474" y="140" width="124" height="82" fill="url(#gWall)" />
          <rect x="590" y="140" width="8" height="82" fill="#B98A57" opacity="0.5" />
          <polygon points="464,142 498,110 584,110 608,142" fill="url(#gRoof)" />
          <polygon points="498,110 584,110 590,116 494,116" fill="#fff" opacity="0.16" />
          <rect x="464" y="138" width="144" height="8" rx="3" fill="#39465A" />
          <rect x="494" y="150" width="84" height="20" rx="3" fill="#2D384A" />
          <text className="sign-t" x="536" y="164">WAREHOUSE</text>
          <rect x="486" y="178" width="46" height="44" rx="2" fill="#2B3445" />
          <rect x="540" y="178" width="48" height="44" rx="2" fill="#2B3445" />
          <rect x="486" y="178" width="46" height="9" fill="#9AA6BA" />
          <rect x="540" y="178" width="48" height="9" fill="#9AA6BA" />
          <g fill="#5C6B85">
            <rect x="488" y="200" width="42" height="2" />
            <rect x="542" y="200" width="44" height="2" />
            <rect x="488" y="212" width="42" height="2" />
            <rect x="542" y="212" width="44" height="2" />
          </g>
          <g>
            <rect x="491" y="190" width="9" height="9" fill="#6FA6F5" />
            <rect x="503" y="191" width="9" height="8" fill="#E7C27F" />
            <rect x="516" y="190" width="9" height="9" fill="#fff" />
            <rect x="492" y="203" width="10" height="9" fill="#E7C27F" />
            <rect x="506" y="203" width="9" height="9" fill="#6FA6F5" />
            <rect x="519" y="204" width="9" height="8" fill="#fff" />
            <rect x="545" y="190" width="9" height="9" fill="#E7C27F" />
            <rect x="558" y="191" width="9" height="8" fill="#6FA6F5" />
            <rect x="571" y="190" width="9" height="9" fill="#fff" />
            <rect x="546" y="203" width="10" height="9" fill="#fff" />
            <rect x="560" y="203" width="9" height="9" fill="#E7C27F" />
            <rect x="573" y="204" width="10" height="8" fill="#6FA6F5" />
          </g>
          
          {/* Crates beside warehouse */}
          <g>
            <rect x="446" y="202" width="26" height="20" rx="2" fill="url(#gBoxF)" />
            <rect x="446" y="202" width="26" height="5" fill="#F3D299" />
            <rect x="456" y="202" width="6" height="20" fill="#F8E7C2" opacity="0.7" />
            <rect x="446" y="183" width="26" height="19" rx="2" fill="url(#gBoxF)" />
            <rect x="446" y="183" width="26" height="5" fill="#F3D299" />
            <rect x="456" y="183" width="6" height="19" fill="#F8E7C2" opacity="0.7" />
            <rect x="452" y="166" width="20" height="17" rx="2" fill="url(#gBoxS)" />
          </g>
          
          {/* Forklift */}
          <g>
            <rect x="603" y="164" width="5" height="60" rx="2" fill="#2A3344" />
            <rect x="590" y="214" width="16" height="4" rx="1.5" fill="#2A3344" />
            <rect x="589" y="196" width="17" height="17" rx="2" fill="url(#gBoxF)" />
            <rect x="589" y="196" width="17" height="4" fill="#F3D299" />
            <path d="M617 198 V176 H638 V198" fill="none" stroke="#2A3344" strokeWidth="3" strokeLinecap="round" />
            <rect x="610" y="196" width="30" height="20" rx="6" fill="#F4A621" />
            <rect x="630" y="188" width="12" height="10" rx="3" fill="#D98A0B" />
            <rect x="614" y="186" width="12" height="10" rx="3" fill="#3A4558" />
            <circle cx="620" cy="221" r="8.5" fill="#1F2736" />
            <circle cx="620" cy="221" r="3.2" fill="#9AA6BA" />
            <circle cx="637" cy="221" r="8.5" fill="#1F2736" />
            <circle cx="637" cy="221" r="3.2" fill="#9AA6BA" />
          </g>

          {/* Truck */}
          <g className="a truck">
            <ellipse cx="428" cy="451" rx="156" ry="9" fill="url(#gShadow)" />
            <path d="M520 428 H566 L590 449 H548 Z" fill="#AEB8C8" />
            <path d="M526 434 H568 M532 441 H574" stroke="#8B96A9" strokeWidth="1.6" />
            <rect x="372" y="334" width="172" height="94" rx="9" fill="url(#gBlue)" />
            <rect x="372" y="334" width="172" height="13" rx="6.5" fill="#fff" opacity="0.2" />
            <text className="logo-t" x="441" y="393">BexoBD</text>
            <rect x="514" y="341" width="30" height="85" rx="3" fill="#173380" />
            <rect x="518" y="398" width="22" height="26" rx="2" fill="#E2AC62" />
            <rect x="520" y="372" width="18" height="24" rx="2" fill="#D49848" />
            <rect x="542" y="339" width="7" height="88" rx="3" fill="#4A82EE" />
            <path d="M298 428 V386 Q298 374 308 369 L332 354 Q337 351 344 351 H374 V428 Z" fill="url(#gCab)" />
            <path d="M312 386 V378 L333 364 H358 V386 Z" fill="#CDE8FF" />
            <path d="M312 386 V378 L333 364 H341 L321 386 Z" fill="#fff" opacity="0.4" />
            <rect x="360" y="393" width="10" height="4" rx="2" fill="#8F1A3A" />
            <rect x="291" y="414" width="13" height="14" rx="3" fill="#283245" />
            <circle cx="302" cy="402" r="4.8" fill="#FFE27A" />
            <circle cx="336" cy="431" r="23" fill="#141B2B" />
            <circle cx="476" cy="431" r="23" fill="#141B2B" />
            <g transform="translate(336 432)">
              <g className="a wheel">
                <circle r="17" fill="#1F2736" />
                <circle r="9.5" fill="#CBD3DF" />
                <circle r="3.6" fill="#1F2736" />
                <path d="M0 -9.5 V9.5 M-9.5 0 H9.5" stroke="#8D97A8" strokeWidth="2.4" />
              </g>
            </g>
            <g transform="translate(476 432)">
              <g className="a wheel">
                <circle r="17" fill="#1F2736" />
                <circle r="9.5" fill="#CBD3DF" />
                <circle r="3.6" fill="#1F2736" />
                <path d="M0 -9.5 V9.5 M-9.5 0 H9.5" stroke="#8D97A8" strokeWidth="2.4" />
              </g>
            </g>
            
            {/* Cash riding in truck */}
            <g transform="translate(528 400)">
              <g className="a coin-ride">
                <use href="#coinShape" />
                <g transform="translate(0 -33)">
                  <rect className="chip-d" x="-54" y="-14" width="108" height="28" rx="14" />
                  <text className="chip-t" y="5.5">ক্যাশ ৳৬৫০</text>
                </g>
              </g>
            </g>
          </g>

          {/* Store hand */}
          <g transform="translate(350 184)">
            <g className="a hand-store"><use href="#hand" transform="rotate(-18)" /></g>
          </g>

          {/* Dynamic items */}
          <g transform="translate(150 185)">
            <g className="a coin1">
              <use href="#coinShape" />
              <g transform="translate(0 -33)">
                <rect className="chip-d" x="-62" y="-14" width="124" height="28" rx="14" />
                <text className="chip-t" y="5.5">অর্ডার ৳৬৫০</text>
              </g>
            </g>
          </g>
          <g transform="translate(380 185)">
            <g className="a coin2">
              <use href="#coinShape" />
              <g transform="translate(0 -33)">
                <rect className="chip-d" x="-50" y="-14" width="100" height="28" rx="14" />
                <text className="chip-t" y="5.5">কেনা ৳৪০০</text>
              </g>
            </g>
          </g>
          <g transform="translate(598 246)">
            <g className="a parcel"><use href="#cube" transform="scale(0.42)" /></g>
          </g>
          <g transform="translate(126 205)">
            <g className="a coin3">
              <use href="#coinShape" />
              <g transform="translate(0 -33)">
                <rect className="chip-d" x="-54" y="-14" width="108" height="28" rx="14" />
                <text className="chip-t" y="5.5">ক্যাশ ৳৬৫০</text>
              </g>
            </g>
          </g>
          <g transform="translate(556 415)">
            <g className="a coin-up"><use href="#coinShape" /></g>
          </g>
          <g transform="translate(466 150)">
            <g className="a coin5">
              <use href="#coinShape" />
              <g transform="translate(0 -33)">
                <rect className="chip-gr" x="-50" y="-14" width="100" height="28" rx="14" />
                <text className="chip-t" y="5.5">লাভ ৳২৫০</text>
              </g>
            </g>
          </g>
          <g transform="translate(310 74)">
            <g className="a profit-chip">
              <rect className="chip-gr" x="-52" y="-14" width="104" height="28" rx="14" />
              <text className="chip-t" y="5.5">লাভ ৳২৫০</text>
            </g>
          </g>

          {/* Name pills */}
          <g transform="translate(76 40)"><rect className="pill" x="-50" y="-16" width="100" height="32" rx="10" /><text className="pill-t" y="6">কাস্টমার</text></g>
          <g transform="translate(310 40)"><rect className="pill" x="-82" y="-16" width="164" height="32" rx="10" /><text className="pill-t" y="6">ড্রপশিপার (আপনি)</text></g>
          <g transform="translate(536 40)"><rect className="pill" x="-50" y="-16" width="100" height="32" rx="10" /><text className="pill-en" y="5.5">BexoBD</text></g>

          {/* BUY button */}
          <g transform="translate(175 76)">
            <g className="a buy-bubble">
              <rect x="-45" y="-24" width="90" height="48" rx="12" fill="#fff" stroke="#0B1B3A" strokeWidth="2.5" />
              <g className="a buy-pill">
                <rect x="-35" y="-15" width="70" height="30" rx="15" fill="url(#gOrange)" />
                <text className="buy-t" y="6.5">BUY</text>
              </g>
            </g>
            <g className="a burst" fill="none" stroke="#0B1B3A" strokeWidth="2.5" strokeLinecap="round">
              <path d="M-60 -16 l-8 -6 M-62 0 h-10 M-60 16 l-8 6 M60 -16 l8 -6 M62 0 h10 M60 16 l8 6" />
            </g>
          </g>
          <g transform="translate(186 104)">
            <g className="a hand-buy"><use href="#hand" /></g>
          </g>

          <text className="fine" x="658" y="470">* মূল্য উদাহরণ</text>
        </svg>

        {/* Captions Stage */}
        <div className="relative min-h-[58px] sm:min-h-[52px] mt-3 px-1" aria-hidden="true">
          <div className="cap a cap-1 absolute inset-0 flex items-start gap-2.5">
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 font-semibold text-xs tabular-nums">ধাপ ১</span>
            <p className="m-0 font-medium text-sm sm:text-base text-zinc-900 dark:text-zinc-100 leading-snug">কাস্টমার BUY চাপ দিয়ে অর্ডার করে</p>
          </div>
          <div className="cap a cap-2 absolute inset-0 flex items-start gap-2.5">
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 font-semibold text-xs tabular-nums">ধাপ ২</span>
            <p className="m-0 font-medium text-sm sm:text-base text-zinc-900 dark:text-zinc-100 leading-snug">আপনি অর্ডারটি BexoBD গুদামে পাঠান</p>
          </div>
          <div className="cap a cap-3 absolute inset-0 flex items-start gap-2.5">
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 font-semibold text-xs tabular-nums">ধাপ ৩</span>
            <p className="m-0 font-medium text-sm sm:text-base text-zinc-900 dark:text-zinc-100 leading-snug">গুদাম প্যাক করে ট্রাকে কাস্টমারের কাছে পাঠায়</p>
          </div>
          <div className="cap a cap-4 absolute inset-0 flex items-start gap-2.5">
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 font-semibold text-xs tabular-nums">ধাপ ৪</span>
            <p className="m-0 font-medium text-sm sm:text-base text-zinc-900 dark:text-zinc-100 leading-snug">কাস্টমার ক্যাশ দেয়, ট্রাক টাকা গুদামে ফেরত নেয়</p>
          </div>
          <div className="cap a cap-5 absolute inset-0 flex items-start gap-2.5">
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-[#c2410c] dark:text-orange-400 font-semibold text-xs tabular-nums">ধাপ ৫</span>
            <p className="m-0 font-medium text-sm sm:text-base text-zinc-900 dark:text-zinc-100 leading-snug">গুদাম আপনার লাভ পাঠায়</p>
          </div>
        </div>

        {/* Step Progress Segments */}
        <div className="flex gap-1.5 mt-2 px-1" aria-hidden="true">
          <span className="seg seg-1 flex-1 h-1.5 rounded-sm bg-orange-100 dark:bg-zinc-800 overflow-hidden"><i className="a block h-full bg-[#c2410c] dark:bg-orange-500 origin-left transform scale-x-0" /></span>
          <span className="seg seg-2 flex-1 h-1.5 rounded-sm bg-orange-100 dark:bg-zinc-800 overflow-hidden"><i className="a block h-full bg-[#c2410c] dark:bg-orange-500 origin-left transform scale-x-0" /></span>
          <span className="seg seg-3 flex-1 h-1.5 rounded-sm bg-orange-100 dark:bg-zinc-800 overflow-hidden"><i className="a block h-full bg-[#c2410c] dark:bg-orange-500 origin-left transform scale-x-0" /></span>
          <span className="seg seg-4 flex-1 h-1.5 rounded-sm bg-orange-100 dark:bg-zinc-800 overflow-hidden"><i className="a block h-full bg-[#c2410c] dark:bg-orange-500 origin-left transform scale-x-0" /></span>
          <span className="seg seg-5 flex-1 h-1.5 rounded-sm bg-orange-100 dark:bg-zinc-800 overflow-hidden"><i className="a block h-full bg-[#c2410c] dark:bg-orange-500 origin-left transform scale-x-0" /></span>
        </div>
      </div>
    </div>
  );
}

const HeroFlowVisual = memo(HeroFlowVisualInner);
export default HeroFlowVisual;
