// Father Christmas, drawn as plain shapes (no image to load). Used by the greeting pop-up.
export function SantaFace({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 -24 240 264" className={className}>
      <defs>
        <linearGradient id="sf-hat" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ef3b3b" /><stop offset="1" stopColor="#b3181f" /></linearGradient>
        <linearGradient id="sf-skin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6cfa9" /><stop offset="1" stopColor="#eab58a" /></linearGradient>
      </defs>
      {/* beard */}
      <path d="M44 112 C34 178 70 226 120 230 C170 226 206 178 196 112 C176 150 64 150 44 112 Z" fill="#fff" stroke="#dfe4ec" strokeWidth="2" />
      <path d="M78 176 C86 190 98 196 110 194 M130 194 C142 196 154 190 162 176 M98 208 C108 214 132 214 142 208" stroke="#dfe4ec" strokeWidth="3" strokeLinecap="round" fill="none" />
      {/* face */}
      <ellipse cx="120" cy="106" rx="52" ry="46" fill="url(#sf-skin)" />
      <circle cx="86" cy="118" r="10" fill="#e9857c" opacity=".55" />
      <circle cx="154" cy="118" r="10" fill="#e9857c" opacity=".55" />
      {/* eyes and brows */}
      <ellipse cx="99" cy="102" rx="4.5" ry="5.5" fill="#1d2a3a" /><ellipse cx="141" cy="102" rx="4.5" ry="5.5" fill="#1d2a3a" />
      <circle cx="100.6" cy="100" r="1.6" fill="#fff" /><circle cx="142.6" cy="100" r="1.6" fill="#fff" />
      <path d="M84 91 Q98 82 112 90 M128 90 Q142 82 156 91" stroke="#fff" strokeWidth="8" strokeLinecap="round" fill="none" />
      <path d="M84 91 Q98 82 112 90 M128 90 Q142 82 156 91" stroke="#dfe4ec" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      {/* nose */}
      <ellipse cx="120" cy="117" rx="10" ry="8" fill="#e7a08a" />
      {/* moustache and smile */}
      <path d="M120 126 C104 108 66 116 68 140 C70 158 104 154 120 140 C136 154 170 158 172 140 C174 116 136 108 120 126 Z" fill="#fff" stroke="#dfe4ec" strokeWidth="2" />
      <path d="M106 150 Q120 162 134 150" stroke="#b5483f" strokeWidth="4" strokeLinecap="round" fill="none" />
      {/* hat (lifted so the white band sits above the eyebrows) */}
      <g transform="translate(0,-24)">
      <path d="M60 88 C56 40 98 12 142 16 C176 20 198 40 210 74 C194 64 180 70 176 84 L176 90 Z" fill="url(#sf-hat)" />
      <path d="M60 88 C56 40 98 12 142 16 C118 30 100 54 98 90 Z" fill="#8f1218" opacity=".35" />
      <circle cx="210" cy="74" r="14" fill="#fff" stroke="#dfe4ec" strokeWidth="2" />
      <rect x="50" y="78" width="140" height="28" rx="14" fill="#fff" stroke="#dfe4ec" strokeWidth="2" />
      </g>
    </svg>
  );
}
