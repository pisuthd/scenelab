export interface ImageModelOption {
  id: string;
  name: string;
  price: string;
  enabled: boolean;
}

export const IMAGE_MODELS: ImageModelOption[] = [
  { id: "muse-image-2", name: "Muse Image 2", price: "$0.01", enabled: true },
  { id: "flux-3.1", name: "FLUX-3.1", price: "$0.015", enabled: false },
  { id: "nano-banana-3", name: "Nano Banana 3", price: "$0.0336", enabled: false },
  { id: "seedream-5.5", name: "Seedream 5.5", price: "$0.035", enabled: false },
];

export const DEFAULT_IMAGE_MODEL = "muse-image-2";
