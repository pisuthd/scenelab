export default function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="logo">
      <defs>
        <linearGradient id="scenelab-sreel" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#ec4899" />
          <stop offset="1" stopColor="#fb923c" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill="url(#scenelab-sreel)" />
      <path
        d="M12 12h24v8H12zM12 20h8v4h-8zM12 24h24v4H12zM28 28h8v4h-8zM12 32h24v4H12z"
        fill="#fff"
      />
    </svg>
  );
}

export function Brand({ name = "SceneLab" }: { name?: string }) {
  return (
    <span className="brand">
      <Logo size={28} />
      <span className="brand-name">{name}</span>
    </span>
  );
}
