import * as fs from "node:fs";
import * as path from "node:path";
import { MiB } from "virtax";
import { parseClusterToml } from "../../app/src/cluster.js";
import * as p from "../../app/src/primitives.js";
import { config } from "./config.js";

export interface SandboxRow {
  userId: string;
  machineId: string;
  name: string;
  network?: string;
  portId?: string;
  endpoint?: string;
  refsDiskId?: string;
  skillsDiskId?: string;
  skillsTemplate?: string;
  phase: string;
  createdAt: string;
  updatedAt: string;
}

const dataDir = process.env.SCENELAB_SERVER_DATA_DIR ?? path.resolve(process.cwd(), "data");
const dataFile = path.join(dataDir, "sandboxes.json");
const refsFile = path.join(dataDir, "refs-disks.json");

function loadRows(): Record<string, SandboxRow> {
  try {
    return JSON.parse(fs.readFileSync(dataFile, "utf8")) as Record<string, SandboxRow>;
  } catch {
    return {};
  }
}

function saveRows(rows: Record<string, SandboxRow>): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(dataFile, `${JSON.stringify(rows, null, 2)}\n`, "utf8");
}

function loadRefs(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(refsFile, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

function saveRefs(refs: Record<string, string>): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(refsFile, `${JSON.stringify(refs, null, 2)}\n`, "utf8");
}

/** The per-user media disk that holds generated refs and takes across sandbox reboots. */
async function ensureRefsDisk(userId: string): Promise<string | undefined> {
  const wanted = loadRefs()[userId];
  const disks = await p.listDisks(config);
  const safe = userId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 12) || "user";
  const name = `refs-${safe}`;
  const existing = disks.find((disk) => disk.id === wanted || disk.name === name);
  if (existing) {
    const refs = loadRefs();
    refs[userId] = existing.id;
    saveRefs(refs);
    return existing.id;
  }
  const sizeGiB = Number(process.env.SCENELAB_REFS_DISK_GIB ?? 1);
  const created = await p.createDisk(config, name, sizeGiB);
  const refs = loadRefs();
  refs[userId] = created.id;
  saveRefs(refs);
  return created.id;
}

interface TemplateRecord extends Record<string, unknown> {
  id: string;
  skillsDisk?: string;
}

function templateRegistry(): TemplateRecord[] {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, "templates.json"), "utf8")) as TemplateRecord[];
  } catch {
    return [];
  }
}

function saveRow(row: SandboxRow): void {
  const rows = loadRows();
  rows[row.userId] = row;
  saveRows(rows);
}

/**
 * Hot-plug the template's skill disk into the running sandbox: copy the pack disk
 * (copy-on-write), unplug the previous template, plug the new one. No restart.
 */
async function syncSkillPack(row: SandboxRow, templateId: string | undefined): Promise<string | undefined> {
  const entry = templateId ? templateRegistry().find((record) => record.id === templateId) : undefined;
  const wanted = entry?.skillsDisk ? String(entry.skillsDisk) : undefined;
  if (row.skillsTemplate === templateId && row.skillsDiskId === wanted) return row.skillsDiskId;

  if (row.skillsDiskId) {
    const previous = row.skillsTemplate;
    const previousDisk = row.skillsDiskId;
    await p.unplugDisk(config, row.machineId, "skills").catch(() => undefined);
    await p.removeDisk(config, previousDisk).catch(() => undefined);
    if (previous) {
      await p.execMachine(config, row.machineId, ["rm", "-rf", `/srv/computer/skills/${previous}`]).catch(() => undefined);
    }
    row.skillsDiskId = undefined;
    row.skillsTemplate = undefined;
  }
  if (!wanted || !templateId) {
    saveRow(row);
    return undefined;
  }
  const copyId = await p.copyDiskRetry(config, wanted, `skills-${templateId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20)}-${row.userId.slice(0, 10)}`);
  await p.execMachine(config, row.machineId, ["mkdir", "-p", `/srv/computer/skills/${templateId}`]).catch(() => undefined);
  await p.plugDisk(config, row.machineId, { name: "skills", disk: copyId, mountAt: `/srv/computer/skills/${templateId}` });
  row.skillsDiskId = copyId;
  row.skillsTemplate = templateId;
  saveRow(row);
  return copyId;
}

/** Make sure a project's template skill pack is plugged into its user's sandbox. */
export async function syncProjectSkills(project: { id: string; userId: string; templateId?: string }): Promise<string | undefined> {
  const row = loadRows()[project.userId];
  if (!row?.machineId) return undefined;
  return syncSkillPack(row, project.templateId);
}

function ingressHost(): string | undefined {
  if (process.env.SCENELAB_INGRESS_PUBLIC_IP) return process.env.SCENELAB_INGRESS_PUBLIC_IP;
  const tomlPath = path.join(config.clusterDir, "cluster.toml");
  if (!fs.existsSync(tomlPath)) return undefined;
  const ingress = parseClusterToml(fs.readFileSync(tomlPath, "utf8")).find((node) => node.role === "ingress");
  return ingress?.ssh.replace(/^[^@]+@/, "");
}

async function ensureNetwork(): Promise<string | undefined> {
  const wanted = process.env.SCENELAB_SANDBOX_NETWORK;
  if (wanted) return wanted;
  const networks = await p.listNetworks(config);
  const found = networks.find((network) => network.name === "sandboxes");
  if (found) return found.id;
  const created = await p.createNetwork(config, "sandboxes");
  return created.id;
}

async function configure(endpoint: string, userId: string): Promise<void> {
  const response = await fetch(`${endpoint}/configure`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      userId,
      name: `agent-${userId}`,
      apiUrl: process.env.PROVIDER_BASE_URL,
      model: process.env.PROVIDER_MODEL,
    }),
  });
  if (!response.ok) {
    throw new Error(`configure ${endpoint} failed ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
}

function requireImage(): string {
  const image = process.env.SCENELAB_SANDBOX_IMAGE;
  if (!image) throw new Error("SCENELAB_SANDBOX_IMAGE is not set");
  return image;
}

function readTokenFile(): string | undefined {
  const file = path.join(config.clusterDir, "ghcr-token.txt");
  try {
    return fs.readFileSync(file, "utf8").trim() || undefined;
  } catch {
    return undefined;
  }
}

interface TemplateRow {
  image: string;
  diskId: string;
  createdAt: string;
}

function templateFile(): string {
  return path.join(dataDir, "sandbox-template.json");
}

function readTemplate(): TemplateRow | undefined {
  try {
    return JSON.parse(fs.readFileSync(templateFile(), "utf8")) as TemplateRow;
  } catch {
    return undefined;
  }
}

function saveTemplate(row: TemplateRow): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(templateFile(), `${JSON.stringify(row, null, 2)}\n`, "utf8");
}

async function ensureTemplate(image: string): Promise<string> {
  const existing = readTemplate();
  if (existing && existing.image === image) return existing.diskId;
  const disk = await p.diskFromImage(config, image, "sandbox-template", registryCredentials(image));
  const row: TemplateRow = { image, diskId: disk.id, createdAt: new Date().toISOString() };
  saveTemplate(row);
  return disk.id;
}

function registryCredentials(image: string): { username: string; password: string } | undefined {
  if (!image.startsWith("ghcr.io/")) return undefined;
  const password = process.env.SCENELAB_GHCR_TOKEN ?? readTokenFile();
  if (!password) return undefined;
  return { username: process.env.SCENELAB_GHCR_USERNAME ?? "pisuthd", password };
}

export async function bootSandbox(userId: string): Promise<SandboxRow> {
  const rows = loadRows();
  const existing = rows[userId];
  if (existing) {
    const machine = await p.getMachine(config, existing.machineId).catch(() => undefined);
    if (machine) {
      const row = { ...existing, phase: machine.phase, updatedAt: new Date().toISOString() };
      rows[userId] = row;
      saveRows(rows);
      return row;
    }
  }

  const image = requireImage();
  const safe = userId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 12) || "user";
  const network = await ensureNetwork();
  const templateId = await ensureTemplate(image);
  const clone = await p.copyDisk(config, templateId, `sandbox-${safe}-boot`);
  const refsDiskId = await ensureRefsDisk(userId).catch((error) => {
    console.warn(`refs disk for ${userId} unavailable: ${String(error)}`);
    return undefined;
  });
  const env: Record<string, string> = {
    PORT: "8080",
    WORKSPACE_DIR: "/srv/computer/workspace",
    AGENT_USER_ID: userId,
    AGENT_NAME: `agent-${safe}`,
  };
  if (process.env.PROVIDER_BASE_URL) env.PROVIDER_BASE_URL = process.env.PROVIDER_BASE_URL;
  if (process.env.PROVIDER_MODEL) env.PROVIDER_MODEL = process.env.PROVIDER_MODEL;
  const secretEnv: Record<string, string> = {};
  const store = process.env.SCENELAB_SECRET_STORE;
  if (store) {
    const available = await p.listSecrets(config, store);
    for (const name of ["MODEL_API_KEY", "PROVIDER_API_KEY", "ELEVENLABS_API_KEY", "META_API_KEY"]) {
      if (available.includes(name)) secretEnv[name] = `${store}/${name}`;
    }
  }
  const machine = await p.createMachine(config, {
    name: `sandbox-${safe}`,
    fromDisk: clone.id,
    cpus: 1,
    memory: MiB(512),
    network,
    env,
    secretEnv,
    disks: refsDiskId ? [{ name: "refs", disk: refsDiskId, mountAt: "/srv/computer/workspace" }] : undefined,
  });

  if (refsDiskId) {
    // The media disk is formatted root-owned; the sandbox runs as node (uid 1000).
    await p
      .execMachine(config, machine.id, ["chown", "-R", "1000:1000", "/srv/computer/workspace"])
      .then(() => undefined)
      .catch((error) => console.warn(`chown refs disk failed: ${String(error)}`));
  }

  const port = await p.allocatePort(
    config,
    process.env.SCENELAB_SANDBOX_RANGE ?? "ports",
    { machine: machine.id, net: "eth0", port: 8080 },
    `sandbox-${safe}`,
  );
  const host = ingressHost();
  if (!host) throw new Error("no ingress host: set SCENELAB_INGRESS_PUBLIC_IP or run from cluster.toml");
  const endpoint = `http://${host}:${port.port}`;
  await configure(endpoint, userId);

  const row: SandboxRow = {
    userId,
    machineId: machine.id,
    name: machine.name ?? `sandbox-${safe}`,
    network,
    portId: port.id,
    endpoint,
    refsDiskId,
    phase: "running",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  rows[userId] = row;
  saveRows(rows);
  return row;
}

export async function statusSandbox(userId: string): Promise<SandboxRow | undefined> {
  const row = loadRows()[userId];
  if (!row) return undefined;
  const machine = await p.getMachine(config, row.machineId).catch(() => undefined);
  return machine ? { ...row, phase: machine.phase } : row;
}

export async function listSandboxes(): Promise<SandboxRow[]> {
  return Object.values(loadRows());
}

async function storePhase(row: SandboxRow, phase: string): Promise<SandboxRow> {
  const rows = loadRows();
  const updated = { ...row, phase, updatedAt: new Date().toISOString() };
  rows[row.userId] = updated;
  saveRows(rows);
  return updated;
}

export async function suspendSandbox(userId: string): Promise<SandboxRow> {
  const row = loadRows()[userId];
  if (!row) throw new Error("no sandbox for user");
  await p.hibernateMachine(config, row.machineId);
  return storePhase(row, "hibernated");
}

export async function resumeSandbox(userId: string): Promise<SandboxRow> {
  const row = loadRows()[userId];
  if (!row) throw new Error("no sandbox for user");
  await p.wakeMachine(config, row.machineId);
  return storePhase(row, "running");
}

export async function terminateSandbox(userId: string): Promise<{ ok: true; userId: string }> {
  const rows = loadRows();
  const row = rows[userId];
  if (!row) return { ok: true, userId };
  await p.stopMachine(config, row.machineId).catch(() => undefined);
  await p.removeMachine(config, row.machineId, "boot").catch(() => undefined);
  if (row.portId) await p.releasePort(config, row.portId).catch(() => undefined);
  delete rows[userId];
  saveRows(rows);
  return { ok: true, userId };
}

export async function requireEndpoint(userId: string): Promise<string> {
  const row = loadRows()[userId];
  if (!row?.endpoint) throw new Error("no sandbox for user");
  return row.endpoint;
}

export async function chat(userId: string, text: string): Promise<{ runId: string; conversationId: string }> {
  const endpoint = await requireEndpoint(userId);
  const response = await fetch(`${endpoint}/task`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error(`task failed ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return (await response.json()) as { runId: string; conversationId: string };
}
