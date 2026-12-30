import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAppConfig } from "../../app/src/config.js";

export const config = loadAppConfig();
export { loadAppConfig };

const here = path.dirname(fileURLToPath(import.meta.url));

export function statePath(name: string): string {
  return path.join(here, `.last-${name}.json`);
}

export function saveState(name: string, value: unknown): void {
  fs.writeFileSync(statePath(name), `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function loadState<T>(name: string): T | undefined {
  const filePath = statePath(name);
  if (!fs.existsSync(filePath)) return undefined;
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}
