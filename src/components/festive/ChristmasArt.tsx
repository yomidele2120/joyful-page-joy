// Small Christmas drawings for the greeting pop-up, all plain shapes (nothing to download).

export function ChristmasTree({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 64 84" className={className}>
      <defs>
        <linearGradient id="xt-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2fb36b" /><stop offset="1" stopColor="#0f5a3c" /></linearGradient>
        <linearGradient id="xt-star" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3b0" /><stop offset="1" stopColor="#f0a81c" /></linearGradient>
      </defs>
      <rect x="27" y="68" width="10" height="13" rx="2" fill="#7a4a24" />
      <path d="M32 18 L50 40 H14 Z" fill="url(#xt-g)" />
      <path d="M32 30 L55 56 H9 Z" fill="url(#xt-g)" />
      <path d="M32 42 L60 72 H4 Z" fill="url(#xt-g)" />
      <path d="M17 46 Q32 40 47 46 M12 60 Q32 53 52 60" stroke="#f6c445" strokeWidth="2" strokeLinecap="round" fill="none" strokeDasharray="1 4" />
      <circle cx="26" cy="38" r="3.2" fill="#ef3b3b" /><circle cx="39" cy="50" r="3.2" fill="#f6c445" /><circle cx="22" cy="62" r="3.2" fill="#5aa9ff" /><circle cx="43" cy="66" r="3.2" fill="#ef3b3b" /><circle cx="33" cy="56" r="2.6" fill="#fff" />
      <path d="M32 2 L35.4 11 L45 11.4 L37.6 17.4 L40.2 26.6 L32 21.4 L23.8 26.6 L26.4 17.4 L19 11.4 L28.6 11 Z" fill="url(#xt-star)" transform="translate(0 -1) scale(1)" />
    </svg>
  );
}

export function Gifts({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 76 70" className={className}>
      <defs>
        <linearGradient id="xg-r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff5a5a" /><stop offset="1" stopColor="#c21f2a" /></linearGradient>
        <linearGradient id="xg-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3fc47d" /><stop offset="1" stopColor="#12663f" /></linearGradient>
        <linearGradient id="xg-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3b0" /><stop offset="1" stopColor="#e9a317" /></linearGradient>
      </defs>
      {/* big red box */}
      <rect x="6" y="30" width="38" height="36" rx="3" fill="url(#xg-r)" />
      <rect x="3" y="24" width="44" height="11" rx="3" fill="#e0353f" />
      <rect x="21" y="24" width="8" height="42" fill="url(#xg-gold)" /><rect x="3" y="27.5" width="44" height="4" fill="url(#xg-gold)" />
      <path d="M25 24 C14 6 4 16 25 24 C46 16 36 6 25 24 Z" fill="url(#xg-gold)" />
      {/* small green box */}
      <rect x="46" y="44" width="26" height="22" rx="3" fill="url(#xg-g)" />
      <rect x="44" y="39" width="30" height="8" rx="2.5" fill="#1d8a55" />
      <rect x="56" y="39" width="6" height="27" fill="url(#xg-gold)" />
      <path d="M59 39 C52 28 46 35 59 39 C72 35 66 28 59 39 Z" fill="url(#xg-gold)" />
    </svg>
  );
}

/** A shiny ball hanging on a thread. `len` is the thread length in px. */
export function Bauble({ color, len = 22, size = 18, className = '' }: { color: 'red' | 'gold' | 'green' | 'blue'; len?: number; size?: number; className?: string }) {
  const c = { red: ['#ff7a7a', '#c21f2a'], gold: ['#fff3b0', '#e0961a'], green: ['#6fe0a3', '#14774a'], blue: ['#a5d1ff', '#2a6fc4'] }[color];
  const id = `xb-${color}`;
  return (
    <svg aria-hidden="true" width={size} height={len + size} viewBox={`0 0 ${size} ${len + size}`} className={className}>
      <defs><radialGradient id={id} cx="35%" cy="30%" r="75%"><stop offset="0" stopColor={c[0]} /><stop offset="1" stopColor={c[1]} /></radialGradient></defs>
      <line x1={size / 2} y1="0" x2={size / 2} y2={len} stroke="#f6c445" strokeWidth="1" />
      <rect x={size / 2 - 2.5} y={len - 1} width="5" height="3.5" rx="1" fill="#f6c445" />
      <circle cx={size / 2} cy={len + size / 2 + 1} r={size / 2 - 1} fill={`url(#${id})`} />
      <circle cx={size / 2 - 2.4} cy={len + size / 2 - 2} r={size / 9} fill="#fff" opacity=".85" />
    </svg>
  );
}

/** A four-point sparkle. */
export function Sparkle({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className} style={style}>
      <path d="M12 0 C13 8 16 11 24 12 C16 13 13 16 12 24 C11 16 8 13 0 12 C8 11 11 8 12 0 Z" fill="#fff3b0" />
    </svg>
  );
}
