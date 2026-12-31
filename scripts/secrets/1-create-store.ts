import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAppConfig } from "../../app/src/config.js";
import * as p from "../../app/src/primitives.js";

const SECRET_NAMES = ["MODEL_API_KEY", "PROVIDER_API_KEY", "ELEVENLABS_API_KEY", "META_API_KEY"];
const ENV_FILES = [
  "C:/projects/narok-ai/computer/.env",
  "C:/projects/narok-ai/backend-cdk/.env",
  "C:/projects/happy-wan/scripts/.env",
];

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function loadEnv(file: string): void {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1];
    const value = match[2].trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}

const name = arg("--name") ?? "scenelab";
for (const file of ENV_FILES) loadEnv(file);

const secrets: Record<string, string> = {};
for (const key of SECRET_NAMES) {
  const value = process.env[key];
  if (value) secrets[key] = value;
}
if (Object.keys(secrets).length === 0) throw new Error(`no provider keys found (looked for ${SECRET_NAMES.join(", ")})`);

const config = loadAppConfig();
const stores = await p.listSecretStores(config);
const existing = stores.find((store) => store.name === name);
const store = existing ?? (await p.createSecretStore(config, name, secrets));
for (const [key, value] of Object.entries(secrets)) {
  if (existing) await p.setSecret(config, store.id, key, value);
  console.log(`set ${store.id}/${key}`);
}

const here = path.dirname(fileURLToPath(import.meta.url));
fs.writeFileSync(path.join(here, ".last-store.json"), `${JSON.stringify({ id: store.id, name }, null, 2)}\n`);
console.log(`\nSecret store: ${store.id} (${name})`);
console.log("Point the server at it with SCENELAB_SECRET_STORE=" + store.id);
