export interface Poster {
  title: string;
  gradient: string;
  image?: string;
}

export const POSTERS: Poster[] = [
  {
    title: "K-pop teaser",
    gradient: "linear-gradient(135deg,#d946ef,#7e22ce,#312e81)",
    image: "/images/poster-kpop.jpeg",
  },
  {
    title: "Product ad",
    gradient: "linear-gradient(135deg,#fcd34d,#f97316,#be123c)",
    image: "/images/poster-product.jpeg",
  },
  {
    title: "Micro-drama",
    gradient: "linear-gradient(135deg,#67e8f9,#2563eb,#0f172a)",
    image: "/images/poster-drama.jpeg",
  },
  {
    title: "Comeback film",
    gradient: "linear-gradient(135deg,#f9a8d4,#f43f5e,#6b21a8)",
    image: "/images/poster-comeback.jpeg",
  },
  {
    title: "Food ad",
    gradient: "linear-gradient(135deg,#fcd34d,#b45309,#0f766e)",
    image: "/images/poster-food.jpeg",
  },
  {
    title: "Travel teaser",
    gradient: "linear-gradient(135deg,#67e8f9,#0e7490,#1e293b)",
    image: "/images/poster-travel.jpeg",
  },
  {
    title: "Tech launch",
    gradient: "linear-gradient(135deg,#818cf8,#4338ca,#0f172a)",
    image: "/images/poster-tech.jpeg",
  },
];

export const FILLER_GRADIENTS = [
  "linear-gradient(135deg,#1e1b4b,#6d28d9,#0f172a)",
  "linear-gradient(135deg,#7f1d1d,#f97316,#431407)",
  "linear-gradient(135deg,#082f49,#2563eb,#164e63)",
  "linear-gradient(135deg,#4a044e,#db2777,#1e1b4b)",
  "linear-gradient(135deg,#422006,#d97706,#064e3b)",
  "linear-gradient(135deg,#083344,#0891b2,#1e293b)",
  "linear-gradient(135deg,#1e1b4b,#4f46e5,#0c4a6e)",
];

export const TEMPLATES = [
  {
    label: "🎤 K-pop",
    skill: "K-Pop Choreographer",
    detail: "Music + dancer references become synchronized routines, formations and dance videos.",
  },
  {
    label: "🛍️ Product ads",
    skill: "Product Promo Video",
    detail: "Product shots and selling points become scenarios, keyframes and a brand end card.",
  },
  {
    label: "🎭 Micro-drama",
    skill: "Script-to-Video",
    detail: "Upload a script; the agent boards it, casts it, shoots it and edits the short.",
  },
];

export const STEPS = [
  {
    title: "Tell it your story.",
    body: 'Type or say "a 15s micro-drama about two sisters and a secret letter."',
  },
  {
    title: "Watch it come to life.",
    body: "Scenes, characters and shots are generated with top AI models.",
  },
  {
    title: "Export or share.",
    body: "Anyone can fork it into their own studio and make it theirs.",
  },
];

export interface TemplateCard {
  name: string;
  body: string;
  gradient: string;
  image?: string;
}

export const TEMPLATE_CARDS: TemplateCard[] = [
  {
    name: "K-pop Choreographer",
    body: "Bring a track and your dancer looks, and get a routine synced to the beat.",
    gradient: "linear-gradient(135deg,#d946ef,#7e22ce,#312e81)",
    image: "/images/kpop-choreographer.jpg",
  },
  {
    name: "Product Promo",
    body: "Bring product photos and key selling points, and get a ready-to-post commercial.",
    gradient: "linear-gradient(135deg,#fcd34d,#f97316,#be123c)",
    image: "/images/product-promo.jpg",
  },
  {
    name: "Micro-drama",
    body: "Turn a one-line idea into a short drama with a hook, a twist and a cliffhanger.",
    gradient: "linear-gradient(135deg,#67e8f9,#2563eb,#0f172a)",
    image: "/images/micro-drama.jpg",
  },
];

export const DIFFERENTIATORS = [
  {
    label: "01 / Consistency",
    title: "Consistent characters.",
    body: "Your cast keeps the same face, wardrobe and props across scenes, takes and re-cuts.",
  },
  {
    label: "02 / Remix",
    title: "One-click remix.",
    body: "Fork a whole project into a new version without rebuilding the timeline.",
  },
  {
    label: "03 / Privacy",
    title: "A private studio that remembers.",
    body: "Each project gets its own private studio computer that keeps your footage, approvals and context.",
  },
];

export interface ModelGroup {
  kind: string;
  models: { name: string; price: string }[];
}

export const MODEL_GROUPS: ModelGroup[] = [
  {
    kind: "Image",
    models: [
      { name: "Nano Banana 3", price: "$0.0336" },
      { name: "Seedream 5.5", price: "$0.035" },
      { name: "Muse Image 2", price: "$0.01" },
      { name: "FLUX-3.1", price: "$0.015" },
    ],
  },
  {
    kind: "Video",
    models: [
      { name: "Seedance 2.6 Flash", price: "$0.16/s" },
      { name: "HappyWan", price: "$0.10/s" },
      { name: "Muse Video 2", price: "$0.08/s" },
      { name: "MAGI-2", price: "$0.08/s" },
    ],
  },
];

export interface CommunityFrame {
  handle: string;
  aspect: string;
  gradient: string;
}

export const COMMUNITY_FRAMES: CommunityFrame[] = [
  { handle: "@mika.cuts", aspect: "3 / 4", gradient: "linear-gradient(135deg,#fdba74,#e11d48,#312e81)" },
  { handle: "@studio.nine", aspect: "16 / 9", gradient: "linear-gradient(135deg,#7dd3fc,#4f46e5,#020617)" },
  { handle: "@adlab", aspect: "1 / 1", gradient: "linear-gradient(135deg,#e879f9,#6b21a8,#000)" },
  { handle: "@lumen.frames", aspect: "3 / 4", gradient: "linear-gradient(135deg,#fde68a,#ea580c,#1c1917)" },
  { handle: "@nova.reels", aspect: "4 / 3", gradient: "linear-gradient(135deg,#99f6e4,#155e75,#0f172a)" },
  { handle: "@parallax.studio", aspect: "1 / 1", gradient: "linear-gradient(135deg,#fbcfe8,#be185d,#3b0764)" },
];

export const FAQS = [
  { question: "Who owns my videos?", answer: "You do. Full commercial rights and no royalties on every export." },
  {
    question: "Is my footage private?",
    answer: "Yes. Every creator gets their own private Virtax microVM, and your footage and projects are never shared with other users.",
  },
  {
    question: "How fast does the agent start?",
    answer:
      "Reopening a warm studio takes under a second. Virtax keeps the microVM ready with your files and skills, so the agent is ready immediately. A cold start takes a few seconds.",
  },
  {
    question: "What does Virtax do for speed?",
    answer:
      "Each studio is a Virtax microVM with copy-on-write disks. Template skills hot-plug in under a second, with no rebuild or container pull on every start.",
  },
  {
    question: "Which models are supported?",
    answer:
      "Images: Nano Banana 3, Seedream 5.5, Muse Image 2, FLUX-3.1. Video: Seedance 2.6 Flash, HappyWan, Muse Video 2, MAGI-2. You choose which model fits each scene.",
  },
  {
    question: "Do I choose the model?",
    answer:
      "Yes. SceneLab provides the top image and video models, and you choose the one that fits each scene. The agent does not pick for you.",
  },
  {
    question: "What does a video cost?",
    answer:
      "Generation is charged per image and video second. Your final cost depends on the models and length you choose.",
  },
  {
    question: "What happens if I leave?",
    answer:
      "Idle studios cold-stop, and your media stays on your private disk. Open the studio again and it restarts where you left off.",
  },
];
