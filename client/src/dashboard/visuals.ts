export const ART_GRADIENTS = [
  "radial-gradient(circle at 25% 18%, rgba(255,255,255,.34), transparent 36%), linear-gradient(135deg,#d946ef 0%,#7e22ce 54%,#312e81 100%)",
  "radial-gradient(circle at 72% 18%, rgba(255,255,255,.3), transparent 36%), linear-gradient(135deg,#fcd34d 0%,#f97316 55%,#be123c 100%)",
  "radial-gradient(circle at 24% 24%, rgba(255,255,255,.28), transparent 38%), linear-gradient(135deg,#67e8f9 0%,#2563eb 55%,#0f172a 100%)",
  "radial-gradient(circle at 70% 20%, rgba(255,255,255,.26), transparent 38%), linear-gradient(135deg,#f9a8d4 0%,#f43f5e 54%,#6b21a8 100%)",
  "radial-gradient(circle at 30% 16%, rgba(255,255,255,.3), transparent 34%), linear-gradient(135deg,#fdba74 0%,#e11d48 55%,#312e81 100%)",
  "radial-gradient(circle at 68% 24%, rgba(255,255,255,.26), transparent 38%), linear-gradient(135deg,#7dd3fc 0%,#4f46e5 55%,#020617 100%)",
  "radial-gradient(circle at 28% 20%, rgba(255,255,255,.24), transparent 36%), linear-gradient(135deg,#e879f9 0%,#6b21a8 55%,#000 100%)",
  "radial-gradient(circle at 70% 18%, rgba(255,255,255,.26), transparent 38%), linear-gradient(135deg,#99f6e4 0%,#155e75 55%,#0f172a 100%)",
  "radial-gradient(circle at 26% 24%, rgba(255,255,255,.28), transparent 36%), linear-gradient(135deg,#fde68a 0%,#ea580c 55%,#1c1917 100%)",
  "radial-gradient(circle at 68% 22%, rgba(255,255,255,.26), transparent 38%), linear-gradient(135deg,#fbcfe8 0%,#be185d 55%,#3b0764 100%)",
];

export const TEMPLATE_GRADIENTS: Record<string, string> = {
  "micro-drama": ART_GRADIENTS[2],
  "product-promo-video": ART_GRADIENTS[1],
  "script-to-video": ART_GRADIENTS[7],
  "happywan-kpop": ART_GRADIENTS[0],
  "happywan-fashion-ad": ART_GRADIENTS[3],
  "blank-film": "radial-gradient(circle at 30% 18%, rgba(255,255,255,.24), transparent 36%), linear-gradient(135deg,#d6d3d1 0%,#78716c 55%,#1c1917 100%)",
};

export const TEMPLATE_IMAGES: Record<string, string> = {
  "micro-drama": "/images/micro-drama.jpg",
  "product-promo-video": "/images/product-promo.jpg",
  "happywan-kpop": "/images/kpop-choreographer.jpg",
  "script-to-video": "/images/poster-comeback.jpeg",
  "happywan-fashion-ad": "/images/poster-kpop.jpeg",
};

export function templateImage(templateId?: string | null): string | undefined {
  if (!templateId) return undefined;
  return TEMPLATE_IMAGES[templateId];
}

export const ELEMENT_GRADIENTS: Record<string, string> = {
  character: ART_GRADIENTS[3],
  location: ART_GRADIENTS[7],
  prop: ART_GRADIENTS[1],
};

function hashSeed(seed: string | number): number {
  const value = String(seed);
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  return hash;
}

export function artGradient(seed: string | number): string {
  return ART_GRADIENTS[hashSeed(seed) % ART_GRADIENTS.length];
}

export function cardGradient(seed: string | number): string {
  return artGradient(seed);
}

export function templateGradient(templateId?: string | null, seed?: string | number): string {
  const id = templateId ?? "";
  return TEMPLATE_GRADIENTS[id] ?? artGradient(seed ?? id ?? "scenelab");
}

export function projectGradient(templateId: string | undefined, seed: string | number): string {
  return templateId ? templateGradient(templateId, seed) : artGradient(seed);
}

export function sceneGradient(seed: string | number, order: number, templateId?: string): string {
  if (templateId && TEMPLATE_GRADIENTS[templateId] && order === 0) return TEMPLATE_GRADIENTS[templateId];
  return ART_GRADIENTS[(order + hashSeed(seed)) % ART_GRADIENTS.length];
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

export function elementGradient(type: string, seed: string | number): string {
  return ELEMENT_GRADIENTS[type] ?? artGradient(seed);
}
