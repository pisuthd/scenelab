export const CARD_GRADIENTS = [
  "radial-gradient(circle at 25% 18%, rgba(255,255,255,.34), transparent 34%), linear-gradient(135deg,#fb7185 0%,#f97316 56%,#7c2d12 100%)",
  "radial-gradient(circle at 72% 18%, rgba(255,255,255,.28), transparent 36%), linear-gradient(135deg,#f472b6 0%,#db2777 54%,#831843 100%)",
  "radial-gradient(circle at 24% 24%, rgba(255,255,255,.3), transparent 36%), linear-gradient(135deg,#fbbf24 0%,#f97316 55%,#9a3412 100%)",
  "radial-gradient(circle at 70% 20%, rgba(255,255,255,.24), transparent 38%), linear-gradient(135deg,#fda4af 0%,#e11d48 54%,#4c0519 100%)",
  "radial-gradient(circle at 30% 16%, rgba(255,255,255,.26), transparent 34%), linear-gradient(135deg,#fcd34d 0%,#fb7185 55%,#9f1239 100%)",
  "radial-gradient(circle at 68% 24%, rgba(255,255,255,.24), transparent 38%), linear-gradient(135deg,#f59e0b 0%,#be123c 55%,#450a0a 100%)",
];

export function cardGradient(seed: string | number): string {
  const value = String(seed);
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  return CARD_GRADIENTS[hash % CARD_GRADIENTS.length];
}

export function projectTitle(brief: string): string {
  const first = brief.split(/[\n.!?]/)[0]?.trim() ?? "";
  const clean = first.replace(/^(micro-?drama|ad|product ad|script|music video|lookbook)\s*\d*s?\s*:?\s*/i, "").trim();
  const value = clean || first || "Untitled film";
  return value.length > 64 ? `${value.slice(0, 61).trim()}...` : value;
}

const TEMPLATE_ORDER = [
  "micro-drama",
  "product-promo-video",
  "script-to-video",
  "happywan-kpop",
  "happywan-fashion-ad",
  "blank-film",
];

export function sortTemplates<T extends { id: string }>(templates: T[]): T[] {
  return [...templates].sort((a, b) => {
    const ai = TEMPLATE_ORDER.indexOf(a.id);
    const bi = TEMPLATE_ORDER.indexOf(b.id);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
}

export function updatedLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "recently";
  const diff = Date.now() - date.getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
