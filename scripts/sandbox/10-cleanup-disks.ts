import * as fs from "node:fs";
import * as path from "node:path";
import { loadAppConfig } from "../../app/src/config.js";
import * as p from "../../app/src/primitives.js";

const dataDir = process.env.SCENELAB_SERVER_DATA_DIR ?? path.resolve(process.cwd(), "..", "server", "data");

function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

const config = loadAppConfig();
const keep = new Set<string>();

const template = readJson<{ diskId?: string }>(path.join(dataDir, "sandbox-template.json"));
if (template?.diskId) keep.add(template.diskId);

const refs = readJson<Record<string, string>>(path.join(dataDir, "refs-disks.json")) ?? {};
for (const id of Object.values(refs)) keep.add(id);

const templates = readJson<Array<Record<string, unknown>>>(path.join(dataDir, "templates.json")) ?? [];
for (const row of templates) if (typeof row.skillsDisk === "string") keep.add(row.skillsDisk);

const sandboxes = readJson<Record<string, { skillsDiskId?: string }>>(path.join(dataDir, "sandboxes.json")) ?? {};
for (const row of Object.values(sandboxes)) if (row.skillsDiskId) keep.add(row.skillsDiskId);

const machines = await p.listMachines(config);
for (const machine of machines) {
  const full = await p.getMachine(config, machine.id).catch(() => undefined);
  for (const device of full?.devices ?? []) {
    if (device.kind === "block") keep.add(device.disk);
  }
}

const disks = await p.listDisks(config);
let removed = 0;
for (const disk of disks) {
  if (keep.has(disk.id)) continue;
  if (!/^(sandbox-template|sandbox-.*-boot|refs-|skills-|restore-)/.test(disk.name ?? "")) continue;
  const ok = await p.removeDisk(config, disk.id).then(() => true).catch(() => false);
  if (ok) removed += 1;
  console.log(`${ok ? "removed" : "failed"} ${disk.name} (${disk.id})`);
}
console.log(`kept ${keep.size}, removed ${removed} leaked disks`);
