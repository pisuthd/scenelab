import { timingSafeEqual } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import * as p from "../../app/src/primitives.js";
import { config } from "./config.js";
import { HttpError } from "./errors.js";
import * as sb from "./sandboxes.js";
import { listTimings } from "./timings.js";
import { authRouter, currentUser } from "./auth.js";
import { communityRouter } from "./shares.js";
import { studioRouter } from "./studio.js";
import { studioMediaRouter } from "./studioMedia.js";

type Handler = (req: Request, res: Response) => Promise<unknown>;

const wrap =
  (handler: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res)
      .then((value) => {
        if (res.headersSent) return;
        if (value === undefined) res.status(204).end();
        else res.json(value);
      })
      .catch(next);
  };

async function readRawBody(req: Request, limit = 8 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > limit) throw new HttpError(413, "body too large");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

const id = (req: Request): string => req.params.id;

/** Operator-only routes use a shared token instead of a user session. */
function requireAdmin(req: Request): void {
  const expected = process.env.SCENELAB_ADMIN_TOKEN || process.env.SCENELAB_SERVER_TOKEN;
  if (!expected) throw new HttpError(403, "admin token not configured");
  const header = String(req.header("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const supplied = header || String(req.query.adminToken ?? "") || String(req.body?.adminToken ?? "");
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(403, "admin required");
}

/** Signed-in users may only reach their own sandbox; scripts must present the admin token. */
function resolveUserId(req: Request): string {
  const user = currentUser(req);
  const requested = String(req.params.userId ?? req.body?.userId ?? "").trim();
  if (user) {
    if (requested && requested !== user.id) throw new HttpError(403, "forbidden");
    return user.id;
  }
  if (requested) {
    requireAdmin(req);
    return requested;
  }
  throw new HttpError(401, "sign in");
}

const requireFields = (body: Record<string, unknown>, fields: string[]): string | undefined => {
  for (const field of fields) {
    if (body[field] === undefined || body[field] === null || body[field] === "") return field;
  }
  return undefined;
};

export const api = Router();

api.get("/health", (req, res) => {
  res.json({ ok: true, api: config.api || "from cluster.toml or VIRTAX_API" });
});

const adminPaths = [/^\/machines/, /^\/disks/, /^\/points/, /^\/networks/, /^\/hosts/, /^\/ports/, /^\/sandboxes$/, /^\/teardown$/];
api.use((req, _res, next) => {
  if (adminPaths.some((pattern) => pattern.test(req.path))) {
    try {
      requireAdmin(req);
    } catch (error) {
      return next(error);
    }
  }
  return next();
});

api.get(
  "/timings",
  wrap(async (req) => {
    if (!currentUser(req)) requireAdmin(req);
    return listTimings(40);
  }),
);

function withOverviewDeadline<T>(promise: Promise<T>, ms = 3000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("virtax control API timed out")), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

interface OverviewPayload {
  machines: Array<Record<string, unknown>>;
  disks: Array<Record<string, unknown>>;
  points: unknown[];
  networks: unknown[];
  hosts: unknown[];
  ports: unknown[];
  unavailable?: boolean;
}

async function collectOverview(): Promise<OverviewPayload> {
  const calls: Array<Promise<unknown>> = [
    p.listMachines(config),
    p.listDisks(config),
    p.listPoints(config),
    p.listNetworks(config),
    p.listHosts(config),
    p.listPorts(config),
  ];
  const results = await Promise.allSettled(calls.map((call) => withOverviewDeadline(call)));
  const pick = <T>(index: number): T[] =>
    results[index]?.status === "fulfilled" ? (results[index].value as T[]) : [];
  const unavailable = results.some((result) => result.status === "rejected");
  return {
    machines: pick<Record<string, unknown>>(0),
    disks: pick<Record<string, unknown>>(1),
    points: pick(2),
    networks: pick(3),
    hosts: pick(4),
    ports: pick(5),
    ...(unavailable ? { unavailable: true } : {}),
  };
}

api.get(
  "/overview",
  wrap(async (req) => {
    if (!currentUser(req)) requireAdmin(req);
    return collectOverview();
  }),
);

function summarizeTimings(): Record<string, { latestMs: number | null; avgMs: number | null; samples: number }> {
  const rows = listTimings(200);
  const result: Record<string, { latestMs: number | null; avgMs: number | null; samples: number }> = {};
  for (const kind of ["boot", "skill", "chat", "plan"]) {
    const matches = rows.filter((row) => row.kind === kind && Number.isFinite(row.ms));
    const total = matches.reduce((sum, row) => sum + row.ms, 0);
    result[kind] = {
      latestMs: matches[0]?.ms ?? null,
      avgMs: matches.length ? Math.round(total / matches.length) : null,
      samples: matches.length,
    };
  }
  return result;
}

api.get(
  "/status",
  wrap(async () => {
    const checkedAt = new Date().toISOString();
    const overview = await collectOverview();
    let sandboxes: Array<{ phase?: string }> = [];
    let studiosOk = true;
    try {
      sandboxes = await sb.listSandboxes();
    } catch {
      studiosOk = false;
    }
    const machines = overview.machines ?? [];
    const disks = overview.disks ?? [];
    const machinePhases = { total: machines.length, running: 0, paused: 0, hibernated: 0, stopped: 0 };
    const cpus = { total: 0, running: 0 };
    const memoryBytes = { total: 0, running: 0 };
    const workers = new Set<string>();
    for (const raw of machines) {
      const machine = raw as {
        phase?: unknown;
        on?: unknown;
        cpus?: unknown;
        memory?: unknown;
        shape?: { cpus?: unknown; memory?: unknown };
      };
      const node = String(machine.on ?? "").trim();
      if (node) workers.add(node);
      const phase = String(machine.phase ?? "");
      if (phase === "running") machinePhases.running += 1;
      else if (phase === "paused") machinePhases.paused += 1;
      else if (phase === "hibernated") machinePhases.hibernated += 1;
      else if (phase === "stopped") machinePhases.stopped += 1;
      const cpuCount = Number(machine.cpus ?? machine.shape?.cpus ?? 0) || 0;
      const memoryCount = Number(machine.memory ?? machine.shape?.memory ?? 0) || 0;
      cpus.total += cpuCount;
      memoryBytes.total += memoryCount;
      if (phase === "running") {
        cpus.running += cpuCount;
        memoryBytes.running += memoryCount;
      }
    }
    const studioPhases = { total: sandboxes.length, running: 0, paused: 0, hibernated: 0, stopped: 0 };
    for (const row of sandboxes) {
      const phase = String(row.phase ?? "");
      if (phase === "running") studioPhases.running += 1;
      else if (phase === "paused") studioPhases.paused += 1;
      else if (phase === "hibernated") studioPhases.hibernated += 1;
      else if (phase === "stopped") studioPhases.stopped += 1;
    }
    const services = [
      { id: "api", label: "API", ok: true },
      { id: "cluster", label: "Cluster control", ok: !overview.unavailable },
      { id: "studios", label: "Studio runtime", ok: studiosOk },
    ];
    return {
      status: services.every((service) => service.ok) ? "operational" : "degraded",
      checkedAt,
      services,
      cluster: {
        machines: machinePhases,
        workers: workers.size,
        disks: { total: disks.length, ready: disks.filter((disk) => disk.ready === true).length },
        points: overview.points.length,
        networks: overview.networks.length,
        hosts: overview.hosts.length,
        ports: overview.ports.length,
        cpus,
        memoryBytes,
      },
      studios: studioPhases,
      performance: summarizeTimings(),
      platform: {
        region: config.region,
        clusterName: config.clusterName,
        idleMinutes: (() => {
          const raw = Number(process.env.SCENELAB_IDLE_MINUTES ?? 15);
          return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 15;
        })(),
        sandbox: { vcpu: 1, memoryMiB: 512, mediaDiskGiB: 1 },
      },
    };
  }),
);

api.get(
  "/machines",
  wrap(async () => p.listMachines(config)),
);

api.post(
  "/machines",
  wrap(async (req) => {
    requireAdmin(req);
    const missing = requireFields(req.body ?? {}, ["name", "image"]);
    if (missing) throw new HttpError(400, `missing ${missing}`);
    return p.createMachine(config, req.body);
  }),
);

api.get(
  "/machines/:id",
  wrap(async (req) => p.getMachine(config, id(req))),
);

api.post(
  "/machines/:id/start",
  wrap(async (req) => p.startMachine(config, id(req))),
);

api.post(
  "/machines/:id/stop",
  wrap(async (req) => p.stopMachine(config, id(req))),
);

api.post(
  "/machines/:id/pause",
  wrap(async (req) => p.pauseMachine(config, id(req))),
);

api.post(
  "/machines/:id/resume",
  wrap(async (req) => p.resumeMachine(config, id(req))),
);

api.post(
  "/machines/:id/hibernate",
  wrap(async (req) => p.hibernateMachine(config, id(req))),
);

api.post(
  "/machines/:id/wake",
  wrap(async (req) => p.wakeMachine(config, id(req))),
);

api.post(
  "/machines/:id/move",
  wrap(async (req) => {
    const to = req.body?.to;
    if (!to) throw new HttpError(400, "missing to");
    return p.moveMachine(config, id(req), String(to));
  }),
);

api.delete(
  "/machines/:id",
  wrap(async (req) => {
    requireAdmin(req);
    return p.removeMachine(config, id(req), req.query.disks === "boot" ? "boot" : "all");
  }),
);

api.post(
  "/machines/:id/exec",
  wrap(async (req) => {
    requireAdmin(req);
    const command = req.body?.command;
    if (!Array.isArray(command) || command.length === 0) throw new HttpError(400, "missing command");
    return p.execMachine(config, id(req), command.map(String));
  }),
);

api.get(
  "/machines/:id/logs",
  wrap(async (req) => p.logsMachine(config, id(req), Number(req.query.tail ?? 20))),
);

api.post(
  "/machines/:id/capture",
  wrap(async (req) => {
    requireAdmin(req);
    return p.capturePoint(config, id(req), String(req.body?.name ?? `point-${Date.now()}`));
  }),
);

api.get(
  "/disks",
  wrap(async () => p.listDisks(config)),
);

api.post(
  "/disks/from-image",
  wrap(async (req) => {
    const image = req.body?.image;
    if (!image) throw new HttpError(400, "missing image");
    return p.diskFromImage(config, String(image), req.body?.name ? String(req.body.name) : undefined);
  }),
);

api.post(
  "/disks/:id/copy",
  wrap(async (req) => p.copyDisk(config, id(req), req.body?.name ? String(req.body.name) : undefined)),
);

api.delete(
  "/disks/:id",
  wrap(async (req) => p.removeDisk(config, id(req))),
);

api.get(
  "/points",
  wrap(async () => p.listPoints(config)),
);

api.delete(
  "/points/:id",
  wrap(async (req) => p.removePoint(config, id(req))),
);

api.post(
  "/points/:id/fork",
  wrap(async (req) => {
    const name = req.body?.name;
    if (!name) throw new HttpError(400, "missing name");
    return p.forkFromPoint(config, id(req), req.body);
  }),
);

api.get(
  "/networks",
  wrap(async () => p.listNetworks(config)),
);

api.post(
  "/networks",
  wrap(async (req) => {
    const name = req.body?.name;
    if (!name) throw new HttpError(400, "missing name");
    return p.createNetwork(config, String(name));
  }),
);

api.delete(
  "/networks/:id",
  wrap(async (req) => p.removeNetwork(config, id(req))),
);

api.get(
  "/hosts",
  wrap(async () => p.listHosts(config)),
);

api.post(
  "/hosts",
  wrap(async (req) => {
    const hostname = req.body?.hostname;
    const to = req.body?.to;
    if (!hostname || !to?.machine || to?.port === undefined) throw new HttpError(400, "missing hostname or to");
    return p.createHost(
      config,
      String(hostname),
      { machine: String(to.machine), port: Number(to.port) },
      { wakes: Boolean(req.body?.wakes), mode: req.body?.mode },
    );
  }),
);

api.delete(
  "/hosts/:id",
  wrap(async (req) => p.removeHost(config, id(req))),
);

api.get(
  "/ports",
  wrap(async () => p.listPorts(config)),
);

api.post(
  "/ports",
  wrap(async (req) => {
    const range = req.body?.range;
    const to = req.body?.to;
    if (!range || !to?.machine || !to?.net || to?.port === undefined) throw new HttpError(400, "missing range or to");
    return p.allocatePort(
      config,
      String(range),
      { machine: String(to.machine), net: String(to.net), port: Number(to.port) },
      req.body?.name ? String(req.body.name) : undefined,
    );
  }),
);

api.delete(
  "/ports/:id",
  wrap(async (req) => p.releasePort(config, id(req))),
);

api.get(
  "/sandboxes",
  wrap(async (req) => {
    requireAdmin(req);
    return sb.listSandboxes();
  }),
);

api.post(
  "/sandboxes/boot",
  wrap(async (req) => {
    const userId = resolveUserId(req);
    return sb.bootSandbox(userId);
  }),
);

api.get(
  "/sandboxes/:userId",
  wrap(async (req) => {
    return (await sb.statusSandbox(resolveUserId(req))) ?? null;
  }),
);

api.post(
  "/sandboxes/:userId/suspend",
  wrap(async (req) => sb.suspendSandbox(resolveUserId(req))),
);

api.post(
  "/sandboxes/:userId/resume",
  wrap(async (req) => sb.resumeSandbox(resolveUserId(req))),
);

api.post(
  "/sandboxes/:userId/terminate",
  wrap(async (req) => sb.terminateSandbox(resolveUserId(req))),
);

api.post(
  "/sandboxes/:userId/chat",
  wrap(async (req) => {
    const text = String(req.body?.text ?? "").trim();
    if (!text) throw new HttpError(400, "missing text");
    return sb.chat(resolveUserId(req), text);
  }),
);

api.get(
  "/sandboxes/:userId/stream/:runId",
  wrap(async (req, res) => {
    const userId = resolveUserId(req);
    const endpoint = await sb.requireEndpoint(userId);
    const upstream = await fetch(`${endpoint}/stream/${req.params.runId}`, { headers: sb.agentHeaders(userId) });
    if (!upstream.ok || !upstream.body) {
      res.writeHead(upstream.status);
      return res.end();
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const reader = upstream.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    return res.end();
  }),
);

api.post(
  "/sandboxes/:userId/voice/tts",
  wrap(async (req, res) => {
    const userId = resolveUserId(req);
    const endpoint = await sb.requireEndpoint(userId);
    const body = JSON.stringify({
      text: req.body?.text,
      voiceId: req.body?.voiceId,
      modelId: req.body?.modelId,
    });
    const upstream = await fetch(`${endpoint}/voice/tts`, {
      method: "POST",
      headers: { "content-type": "application/json", ...sb.agentHeaders(userId) },
      body,
    });
    const audio = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, {
      "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "content-length": audio.length,
    });
    return res.end(audio);
  }),
);

api.post(
  "/sandboxes/:userId/voice/transcribe",
  wrap(async (req, res) => {
    const userId = resolveUserId(req);
    const endpoint = await sb.requireEndpoint(userId);
    const wav = await readRawBody(req);
    const upstream = await fetch(`${endpoint}/voice/transcribe`, {
      method: "POST",
      headers: { "content-type": "audio/wav", ...sb.agentHeaders(userId) },
      body: wav,
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
      "content-length": Buffer.byteLength(text),
    });
    return res.end(text);
  }),
);

api.post(
  "/teardown",
  wrap(async (req) => {
    requireAdmin(req);
    return p.teardown(config);
  }),
);

api.use("/auth", authRouter);
api.use(communityRouter);
api.use(studioRouter);
api.use(studioMediaRouter);
