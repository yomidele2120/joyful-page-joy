// A small Santa hat and a few twinkling lights for the logo. Drawn here as plain shapes, so there is no image to load.
export function SantaHat({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 70 56" className={className}>
      <path d="M11 42 C10 21 26 7 44 8 C54 9 60 15 62 24 C56 21 51 24 50 31 C49 37 52 42 52 42 Z" fill="#d62828" />
      <path d="M11 42 C10 21 26 7 44 8 C40 14 30 24 28 42 Z" fill="#b01c1c" opacity=".55" />
      <circle cx="63" cy="24" r="6.5" fill="#fff" />
      <rect x="4" y="38" width="52" height="13" rx="6.5" fill="#fff" />
      <rect x="4" y="38" width="52" height="13" rx="6.5" fill="none" stroke="#d9dde3" strokeWidth="1" />
    </svg>
  );
}
