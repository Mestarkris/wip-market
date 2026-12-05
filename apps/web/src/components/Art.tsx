/**
 * Authored illustrations. Each category has a small night-stadium scene on a slate plate: one object from that
 * part of the news, lit from the top left, with the signal green or the win gold as its only bright color.
 * They stand in for story photos that are missing, and fill the empty slip and the win card.
 */
import { useId } from "react";

type P = { className?: string };
const C = { plate: "#15242f", plate2: "#1e3140", plate3: "#284052", line: "#33506a", ink: "#eef4f8", ink2: "#a6b9c7", green: "#2fe07a", gold: "#f5c451", coral: "#ff6166" };

function Plate({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <>
      <defs>
        <radialGradient id={`${id}-l`} cx="0.28" cy="0.2" r="0.9">
          <stop offset="0" stopColor={C.plate3} /><stop offset="0.6" stopColor={C.plate} /><stop offset="1" stopColor="#0b151d" />
        </radialGradient>
        <pattern id={`${id}-g`} width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" fill="none" stroke={C.line} strokeOpacity="0.35" strokeWidth="0.5" /></pattern>
      </defs>
      <rect width="320" height="180" fill={`url(#${id}-l)`} />
      <rect width="320" height="180" fill={`url(#${id}-g)`} />
      <ellipse cx="160" cy="150" rx="96" ry="10" fill="#050b10" opacity="0.55" />
      {children}
    </>
  );
}

const Politics = () => (
  <g>
    {/* lectern with two microphones */}
    <path d="M120 150 L130 92 H190 L200 150 Z" fill={C.plate2} stroke={C.line} />
    <path d="M124 92 H196 V82 H124 Z" fill={C.plate3} />
    <rect x="148" y="108" width="24" height="16" rx="3" fill={C.green} opacity="0.9" />
    <path d="M150 82 L142 52" stroke={C.ink2} strokeWidth="3" strokeLinecap="round" />
    <path d="M170 82 L178 52" stroke={C.ink2} strokeWidth="3" strokeLinecap="round" />
    <rect x="134" y="40" width="14" height="18" rx="7" fill={C.ink} transform="rotate(-16 141 49)" />
    <rect x="172" y="40" width="14" height="18" rx="7" fill={C.ink} transform="rotate(16 179 49)" />
    {/* ballot slip */}
    <g transform="rotate(-10 236 104)">
      <rect x="214" y="78" width="46" height="58" rx="4" fill={C.ink} />
      <path d="M222 92h22M222 104h30M222 116h18" stroke={C.plate3} strokeWidth="3" strokeLinecap="round" />
      <path d="M244 112l5 6 9-12" stroke={C.green} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </g>
);

const Crypto = () => (
  <g>
    {[0, 1, 2, 3].map((i) => (
      <g key={i} transform={`translate(0 ${-i * 12})`}>
        <ellipse cx="150" cy="136" rx="44" ry="13" fill={C.plate3} />
        <rect x="106" y="124" width="88" height="12" fill={C.plate3} />
        <ellipse cx="150" cy="124" rx="44" ry="13" fill={i === 3 ? C.gold : C.plate2} stroke={i === 3 ? "#ffe08a" : C.line} />
      </g>
    ))}
    <ellipse cx="150" cy="88" rx="28" ry="7.5" fill="none" stroke="#b88a1c" strokeWidth="2.5" />
    <path d="M140 88 h20" stroke="#b88a1c" strokeWidth="3" strokeLinecap="round" />
    {/* the price ticks up beside the stack */}
    <path d="M208 120 L228 100 L240 108 L264 74" stroke={C.green} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M252 74 H264 V86" stroke={C.green} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </g>
);

const Economy = () => (
  <g>
    {[[96, 40], [124, 58], [152, 50], [180, 76], [208, 92]].map(([x, h], i) => (
      <g key={x}>
        <rect x={x} y={140 - h} width="20" height={h} rx="3" fill={i === 4 ? C.green : C.plate3} />
        <rect x={x} y={140 - h} width="20" height="4" rx="2" fill={i === 4 ? "#7cf0ac" : C.line} />
      </g>
    ))}
    <path d="M90 140 H240" stroke={C.ink2} strokeWidth="2" strokeLinecap="round" />
    {/* a banknote leaning on the chart */}
    <g transform="rotate(-14 86 96)">
      <rect x="52" y="80" width="64" height="34" rx="4" fill={C.ink} />
      <circle cx="84" cy="97" r="9" fill="none" stroke={C.plate3} strokeWidth="3" />
      <path d="M60 88h8M100 106h8" stroke={C.plate3} strokeWidth="3" strokeLinecap="round" />
    </g>
  </g>
);

const Tech = () => (
  <g>
    <rect x="118" y="56" width="84" height="84" rx="12" fill={C.plate2} stroke={C.line} />
    <rect x="138" y="76" width="44" height="44" rx="6" fill={C.plate3} />
    <rect x="150" y="88" width="20" height="20" rx="3" fill={C.green} />
    {[0, 1, 2, 3].map((i) => (
      <g key={i} stroke={C.ink2} strokeWidth="3" strokeLinecap="round">
        <path d={`M${132 + i * 19} 56 V44`} /><path d={`M${132 + i * 19} 140 V152`} />
        <path d={`M118 ${70 + i * 19} H106`} /><path d={`M202 ${70 + i * 19} H214`} />
      </g>
    ))}
    <path d="M214 70 H240 V44" stroke={C.green} strokeWidth="2" fill="none" strokeLinecap="round" />
    <circle cx="240" cy="40" r="5" fill={C.green} />
  </g>
);

const Business = () => (
  <g>
    {/* two towers and a briefcase */}
    <rect x="104" y="44" width="44" height="100" rx="3" fill={C.plate2} stroke={C.line} />
    <rect x="152" y="68" width="36" height="76" rx="3" fill={C.plate3} />
    {[0, 1, 2, 3, 4, 5].map((r) => [0, 1, 2].map((c) => (
      <rect key={`${r}${c}`} x={112 + c * 12} y={54 + r * 14} width="6" height="8" rx="1" fill={r === 1 && c === 2 ? C.gold : C.line} />
    )))}
    <g transform="translate(196 104)">
      <rect x="0" y="8" width="56" height="38" rx="6" fill={C.ink} />
      <path d="M18 8 V2 H38 V8" stroke={C.ink} strokeWidth="4" fill="none" />
      <rect x="0" y="22" width="56" height="4" fill={C.plate3} />
      <rect x="24" y="19" width="8" height="10" rx="2" fill={C.green} />
    </g>
  </g>
);

const Entertainment = () => (
  <g>
    {/* clapperboard and a star */}
    <g transform="translate(108 70)">
      <rect x="0" y="18" width="96" height="62" rx="6" fill={C.plate2} stroke={C.line} />
      <g transform="rotate(-14 0 18)">
        <rect x="0" y="0" width="96" height="18" rx="3" fill={C.ink} />
        {[0, 1, 2, 3].map((i) => <path key={i} d={`M${12 + i * 22} 0 l12 18 h-10 l-12 -18 Z`} fill={C.plate} />)}
      </g>
      <path d="M14 40 H70 M14 54 H54 M14 68 H62" stroke={C.line} strokeWidth="4" strokeLinecap="round" />
    </g>
    <path d="M238 52 l7 15 16 2 -12 11 3 16 -14 -8 -14 8 3 -16 -12 -11 16 -2 Z" fill={C.gold} />
  </g>
);

const Sports = () => (
  <g>
    {/* goal, pitch line, ball */}
    <path d="M72 140 H248" stroke={C.green} strokeOpacity="0.5" strokeWidth="2" />
    <path d="M96 140 V64 H224 V140" fill="none" stroke={C.ink} strokeWidth="5" strokeLinejoin="round" />
    <g stroke={C.ink2} strokeOpacity="0.35" strokeWidth="1.5">
      {[0, 1, 2, 3, 4, 5, 6].map((i) => <path key={`v${i}`} d={`M${112 + i * 16} 66 V138`} />)}
      {[0, 1, 2, 3].map((i) => <path key={`h${i}`} d={`M98 ${80 + i * 16} H222`} />)}
    </g>
    <g transform="translate(176 118)">
      <circle r="20" fill={C.ink} />
      <path d="M0 -8 l8 6 -3 9 h-10 l-3 -9 Z" fill={C.plate} />
      <path d="M0 -8 V-20 M8 -2 L19 -6 M5 7 L12 16 M-5 7 L-12 16 M-8 -2 L-19 -6" stroke={C.plate} strokeWidth="2" />
    </g>
    <path d="M118 120 q24 -30 46 -8" stroke={C.green} strokeWidth="3" fill="none" strokeDasharray="4 6" strokeLinecap="round" />
  </g>
);

const News = () => (
  <g>
    {/* a folded front page */}
    <g transform="rotate(-6 160 96)">
      <rect x="96" y="44" width="128" height="100" rx="4" fill={C.ink} />
      <rect x="108" y="56" width="104" height="12" rx="2" fill={C.plate} />
      <rect x="108" y="76" width="48" height="36" rx="2" fill={C.plate3} />
      <path d="M164 80h48M164 92h40M164 104h48M108 124h104M108 132h80" stroke={C.ink2} strokeWidth="4" strokeLinecap="round" />
    </g>
    <circle cx="232" cy="52" r="7" fill={C.green} />
  </g>
);

const SCENES: Record<string, () => React.JSX.Element> = {
  politics: Politics, crypto: Crypto, economy: Economy, tech: Tech, business: Business, entertainment: Entertainment, sports: Sports,
};

/** A plate for a story with no photo: the category's scene, or a front page for anything else. */
export function CategoryArt({ category, className = "" }: P & { category: string }) {
  const id = useId().replace(/:/g, "");
  const Scene = SCENES[category] ?? News;
  return (
    <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden role="presentation">
      <Plate id={id}><Scene /></Plate>
    </svg>
  );
}

/** The empty slip: a blank ticket waiting for its first pick. */
export function TicketArt({ className = "" }: P) {
  return (
    <svg viewBox="0 0 200 120" className={className} aria-hidden>
      <ellipse cx="100" cy="108" rx="64" ry="6" fill="#050b10" opacity="0.5" />
      <g transform="rotate(-6 100 60)">
        <path d="M44 22 H156 a6 6 0 0 1 6 6 V48 a8 8 0 0 0 0 16 V92 a6 6 0 0 1 -6 6 H44 a6 6 0 0 1 -6 -6 V64 a8 8 0 0 0 0 -16 V28 a6 6 0 0 1 6 -6 Z" fill={C.plate2} stroke={C.line} />
        <path d="M54 56 H146" stroke={C.line} strokeWidth="2" strokeDasharray="4 5" />
        <rect x="54" y="32" width="56" height="8" rx="4" fill={C.plate3} />
        <rect x="118" y="30" width="28" height="12" rx="4" fill={C.green} />
        <rect x="54" y="70" width="40" height="8" rx="4" fill={C.plate3} />
        <rect x="54" y="82" width="28" height="6" rx="3" fill={C.plate3} opacity="0.6" />
        <text x="146" y="86" textAnchor="end" fontFamily="Barlow Condensed, sans-serif" fontWeight="700" fontSize="20" fill={C.gold}>$?</text>
      </g>
    </svg>
  );
}

/** The win card: a stack of gold coins with one mid-flip. */
export function CoinsArt({ className = "" }: P) {
  return (
    <svg viewBox="0 0 96 72" className={className} aria-hidden>
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(0 ${-i * 8})`}>
          <ellipse cx="38" cy="58" rx="24" ry="7" fill="#b88a1c" />
          <rect x="14" y="51" width="48" height="7" fill="#b88a1c" />
          <ellipse cx="38" cy="51" rx="24" ry="7" fill={C.gold} />
        </g>
      ))}
      <g className="coin-flip" transform="translate(72 18)">
        <ellipse rx="10" ry="14" fill={C.gold} stroke="#ffe08a" strokeWidth="1.5" />
        <path d="M-3 -5 h6 M-3 5 h6 M0 -8 V8" stroke="#b88a1c" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
}
