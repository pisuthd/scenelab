import { Router, type NextFunction, type Request, type Response } from "express";
import * as p from "../../app/src/primitives.js";
import { config } from "./config.js";
import { HttpError } from "./errors.js";

type Handler = (req: Request, res: Response) => Promise<unknown>;

const wrap =
  (handler: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res)
      .then((value) => {
        if (value === undefined) res.status(204).end();
        else res.json(value);
      })
      .catch(next);
  };

const id = (req: Request): string => req.params.id;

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

api.get(
  "/overview",
  wrap(async () => {
    const [machines, disks, points, networks, hosts, ports] = await Promise.all([
      p.listMachines(config),
      p.listDisks(config),
      p.listPoints(config),
      p.listNetworks(config),
      p.listHosts(config),
      p.listPorts(config),
    ]);
    return { machines, disks, points, networks, hosts, ports };
  }),
);

api.get(
  "/machines",
  wrap(async () => p.listMachines(config)),
);

api.post(
  "/machines",
  wrap(async (req) => {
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
  wrap(async (req) => p.removeMachine(config, id(req), req.query.disks === "boot" ? "boot" : "all")),
);

api.post(
  "/machines/:id/exec",
  wrap(async (req) => {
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
  wrap(async (req) => p.capturePoint(config, id(req), String(req.body?.name ?? `point-${Date.now()}`))),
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

api.post(
  "/teardown",
  wrap(async () => p.teardown(config)),
);
