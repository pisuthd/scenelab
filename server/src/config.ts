import * as fs from "node:fs";
import * as path from "node:path";
import { loadAppConfig } from "../../app/src/config.js";

// Load server/.env first (never overrides the real environment); gitignored.
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1];
    const value = match[2].trim().replace(/^["']|["']$/g, "");
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export const config = loadAppConfig();
export const host = process.env.HOST ?? "127.0.0.1";
export const port = Number(process.env.PORT ?? 8787);
export const token = process.env.SCENELAB_SERVER_TOKEN ?? "";
