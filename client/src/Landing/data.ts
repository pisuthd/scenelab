export interface Poster {
  title: string;
  gradient: string;
}

export const POSTERS: Poster[] = [
  { title: "K-pop teaser", gradient: "linear-gradient(135deg,#d946ef,#7e22ce,#312e81)" },
  { title: "Product ad", gradient: "linear-gradient(135deg,#fcd34d,#f97316,#be123c)" },
  { title: "Micro-drama", gradient: "linear-gradient(135deg,#67e8f9,#2563eb,#0f172a)" },
  { title: "Comeback film", gradient: "linear-gradient(135deg,#f9a8d4,#f43f5e,#6b21a8)" },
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

export const TEMPLATE_CARDS = [
  ["Script-to-Video", "Upload a script; get a board, cast, shots and edit."],
  ["Product Promo", "Product images and selling points become a commercial."],
  ["HappyWan Fashion Ad", "Product, brand assets and script become a fashion TVC."],
  ["K-Pop Choreographer", "Music and dancer refs become choreography videos."],
  ["Blank Film", "An empty story with the core workflow."],
] as const;

export const STEPS = [
  { title: "Plan by chatting", body: "Describe the idea and the agent drafts the scenes.", mock: "chat" },
  { title: "Approve the storyboard", body: "See every scene before spending on takes.", mock: "thumbs" },
  { title: "Cut in the sandbox", body: "Pick your keepers and assemble the video.", mock: "timeline" },
] as const;

export const MODELS = [
  {
    kind: "video",
    name: "Muse Video 2",
    body: "Generates takes from approved prompts.",
    note: "Cheapest defaults: 4 s clips at 720p, sequential.",
  },
  {
    kind: "image",
    name: "Muse Image 2",
    body: "Creates cast, location and prop references.",
    note: "Shared across every scene that needs them.",
  },
] as const;

export const COMMUNITY_GRADIENTS = [
  "#d946ef,#7e22ce,#312e81",
  "#fcd34d,#f97316,#be123c",
  "#67e8f9,#2563eb,#0f172a",
  "#f9a8d4,#f43f5e,#6b21a8",
  "#f0abfc,#7e22ce,#000",
];
