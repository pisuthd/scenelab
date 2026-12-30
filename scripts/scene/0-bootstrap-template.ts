import * as fs from "node:fs";
import * as path from "node:path";
import { MiB } from "virtax";
import { loadAppConfig } from "../../app/src/config.js";
import * as p from "../../app/src/primitives.js";

const root = path.resolve(process.cwd(), "..");
const templatesRoot = path.join(root, "templates");

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function readToken(): string | undefined {
  const file = path.join(loadAppConfig().clusterDir, "ghcr-token.txt");
  try {
    return fs.readFileSync(file, "utf8").trim() || undefined;
  } catch {
    return process.env.SCENELAB_GHCR_TOKEN;
  }
}

function credentials(image: string): { username: string; password: string } | undefined {
  if (!image.startsWith("ghcr.io/")) return undefined;
  const password = readToken();
  if (!password) throw new Error("ghcr image needs SCENELAB_GHCR_TOKEN or cluster/ghcr-token.txt");
  return { username: process.env.SCENELAB_GHCR_USERNAME ?? "pisuthd", password };
}

async function writeFile(config: ReturnType<typeof loadAppConfig>, machine: string, remote: string, local: string): Promise<void> {
  const bytes = fs.readFileSync(local);
  const encoded = bytes.toString("base64");
  const chunkSize = 24_000;
  for (let offset = 0; offset < encoded.length; offset += chunkSize) {
    const chunk = encoded.slice(offset, offset + chunkSize);
    const redirect = offset === 0 ? ">" : ">>";
    const result = await p.execMachine(config, machine, ["sh", "-c", `printf '%s' '${chunk}' | base64 -d ${redirect} '${remote}'`]);
    if (result.code !== 0) throw new Error(`write ${remote} failed: ${result.errors || result.output}`);
  }
}

const templateId = arg("--template");
if (!templateId) throw new Error("pass --template <id>");

const manifestPath = path.join(templatesRoot, templateId, "manifest.json");
if (!fs.existsSync(manifestPath)) throw new Error(`no template ${templateId}`);
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { id: string; name: string };

const config = loadAppConfig();
const image = process.env.SCENELAB_SANDBOX_IMAGE ?? "ghcr.io/pisuthd/scenelab-sandbox:latest";
const machineName = `tpl-${manifest.id}`;
const workspace = "/srv/computer/workspace";

console.log(`preparing ${machineName} from ${image}`);
const machine = await p.createMachine(config, {
  name: machineName,
  image,
  cpus: 1,
  memory: MiB(512),
  credentials: credentials(image),
  env: { PORT: "8080", WORKSPACE_DIR: workspace },
});

const skillFiles = fs.readdirSync(path.join(templatesRoot, templateId, "skills"))
  .filter((entry) => entry.endsWith(".md"));
for (const file of skillFiles) {
  const remote = `${workspace}/skills/${manifest.name}/${file}`;
  await p.execMachine(config, machine.id, ["mkdir", "-p", `${workspace}/skills/${manifest.name}`]);
  await writeFile(config, machine.id, remote, path.join(templatesRoot, templateId, "skills", file));
}
await p.execMachine(config, machine.id, ["chown", "-R", "node:node", workspace]);

console.log(`capturing point tpl-${manifest.id}`);
const point = await p.capturePoint(config, machine.id, `tpl-${manifest.id}`);

const dataDir = process.env.SCENELAB_SERVER_DATA_DIR ?? path.resolve(root, "server", "data");
fs.mkdirSync(dataDir, { recursive: true });
const registryFile = path.join(dataDir, "templates.json");
let registry: Array<Record<string, unknown>> = [];
try {
  registry = JSON.parse(fs.readFileSync(registryFile, "utf8")) as Array<Record<string, unknown>>;
} catch {
  registry = [];
}
registry = registry.filter((row) => row.id !== manifest.id);
registry.push({
  ...manifest,
  skills: skillFiles.map((file) => file.replace(/\.md$/, "")),
  image,
  machineId: machine.id,
  point: point.id,
  createdAt: new Date().toISOString(),
});
fs.writeFileSync(registryFile, `${JSON.stringify(registry, null, 2)}\n`);

await p.stopMachine(config, machine.id);
console.log(JSON.stringify({ template: manifest.id, machine: machine.id, point: point.id, files: skillFiles.length }, null, 2));
