import type { Element, Scene } from "./types.js";

/** Stable, readable token derived from an element name (happy-wan convention). */
export function slugToken(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || "element";
}

/** Allocate a token that is unique within a project, suffixing `_2`, `_3`, ... on clashes. */
export function uniqueToken(elements: Element[], name: string, taken?: string): string {
  const base = slugToken(name);
  const used = new Set(elements.map((element) => element.token));
  if (taken) used.add(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

export interface CastResolution {
  /** Ordered, de-duplicated reference images for the video request. */
  refs: string[];
  /** Token map: `token.look`, `token.ref`, `token.voice`, plus `style`. */
  map: Record<string, string>;
}

/**
 * Resolve an ordered cast list into reference tags and a token map.
 * Tag numbers follow the cast order: first entry is `@Image1`.
 */
export function castFor(scene: Scene, elements: Element[], style?: string): CastResolution {
  const refs: string[] = [];
  const map: Record<string, string> = {};
  if (style) map.style = style;

  scene.cast.forEach((elementId, index) => {
    const element = elements.find((candidate) => candidate.id === elementId);
    if (!element) return;
    for (const ref of element.refs) {
      if (!refs.includes(ref)) refs.push(ref);
    }
    const tag = `@Image${index + 1}`;
    const details = [element.look, element.voice ? `voice: ${element.voice}` : ""]
      .filter(Boolean)
      .join(", ");
    map[`${element.token}.look`] = `${element.name} from ${tag}${details ? `, ${details}` : ""}`;
    map[`${element.token}.ref`] = tag;
    if (element.voice) map[`${element.token}.voice`] = element.voice;
  });

  return { refs, map };
}

/** Replace `{{token}}` placeholders; unknown tokens are left untouched so typos stay visible. */
export function inject(template: string, map: Record<string, string>): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(map, key) ? map[key] : match,
  );
}

export interface BuiltPrompt {
  prompt: string;
  references: string[];
}

/** Build the final prompt for one scene: cast tokens resolved, reference list ordered. */
export function buildScenePrompt(
  scene: Scene,
  elements: Element[],
  style?: string,
): BuiltPrompt {
  const { refs, map } = castFor(scene, elements, style);
  return { prompt: inject(scene.prompt, map), references: refs };
}
