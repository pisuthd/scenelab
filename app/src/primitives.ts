import * as fs from "node:fs";
import * as path from "node:path";
import { connect, GiB, type Client, type SecretRef } from "virtax";
import { AppConfig } from "./config.js";
import { parseClusterToml } from "./cluster.js";

const asRef = (id: string): never => id as never;

function controlAddress(config: AppConfig): string | undefined {
  const dir = config.clusterDir;
  if (!dir) return undefined;
  const tomlPath = path.join(dir, "cluster.toml");
  if (!fs.existsSync(tomlPath)) return undefined;
  const control = parseClusterToml(fs.readFileSync(tomlPath, "utf8")).find((node) => node.role === "control");
  return control?.ssh.replace(/^[^@]+@/, "");
}

function storedApiKey(config: AppConfig): string | undefined {
  const dir = config.clusterDir;
  if (!dir) return undefined;
  const filePath = path.join(dir, ".virtax-state", "api-key");
  if (!fs.existsSync(filePath)) return undefined;
  return fs.readFileSync(filePath, "utf8").trim() || undefined;
}

export async function openClient(config: AppConfig): Promise<Client> {
  const endpoint = config.api || controlAddress(config);
  const apiKey = config.apiKey || storedApiKey(config);
  return connect({ endpoint, apiKey });
}

let sharedClient: Client | undefined;
let sharing = false;

/** Reuse one gRPC connection for the whole process (used by the server). */
export function enableSharedClient(): void {
  sharing = true;
}

async function clientFor(config: AppConfig): Promise<Client> {
  if (!sharing) return openClient(config);
  if (!sharedClient) sharedClient = await openClient(config);
  return sharedClient;
}

export async function withClient<T>(config: AppConfig, run: (client: Client) => Promise<T>): Promise<T> {
  const client = await clientFor(config);
  try {
    return await run(client);
  } finally {
    if (!sharing) await client.close();
  }
}

export const createNetwork = (config: AppConfig, name: string) =>
  withClient(config, (client) => client.network.create({ name }));

export const listNetworks = (config: AppConfig) => withClient(config, (client) => client.network.list());

export const removeNetwork = (config: AppConfig, network: string) =>
  withClient(config, (client) => client.network.remove(asRef(network)));

export const diskFromImage = (config: AppConfig, image: string, name?: string, credentials?: { username: string; password: string }) =>
  withClient(config, (client) => {
    const options: Record<string, unknown> = {};
    if (name) options.name = name;
    if (credentials) options.credentials = credentials;
    return client.disk.fromImage(image, options, { wait: true });
  });

export const copyDisk = (config: AppConfig, disk: string, name?: string) =>
  withClient(config, (client) => client.disk.copy(asRef(disk), name ? { name } : {}, { wait: true }));

export const createDisk = (config: AppConfig, name: string, sizeGiB: number) =>
  withClient(config, (client) => client.disk.create({ name, size: GiB(sizeGiB) }, { wait: true }));

/** Attach a disk to a running machine as a block device. */
export const plugDisk = (config: AppConfig, machine: string, device: { name: string; disk: string; mountAt?: string }) =>
  withClient(config, (client) =>
    client.machine.addDevice(asRef(machine), client.machine.device.block({ name: device.name, disk: asRef(device.disk), mountAt: device.mountAt })),
  );

export const unplugDisk = (config: AppConfig, machine: string, name: string) =>
  withClient(config, (client) => client.machine.removeDevice(asRef(machine), name));

/** Copy a disk, retrying while the worker still holds the source (virtax `disk-not-let-go`). */
export const copyDiskRetry = async (config: AppConfig, disk: string, name: string, attempts = 10): Promise<string> => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const copy = await copyDisk(config, disk, name);
      return copy.id;
    } catch (error) {
      const message = String(error);
      if (attempt + 1 >= attempts || !/let.*go|conflict/i.test(message)) throw error;
      await new Promise((done) => setTimeout(done, 1000));
    }
  }
};

export const listDisks = (config: AppConfig) => withClient(config, (client) => client.disk.list());

export const removeDisk = (config: AppConfig, disk: string) =>
  withClient(config, (client) => client.disk.remove(asRef(disk)));

export interface CreateMachineOptions {
  name: string;
  image?: string;
  fromDisk?: string;
  cpus?: number;
  memory?: number;
  network?: string;
  command?: string[];
  args?: string[];
  env?: Record<string, string>;
  /** Env vars whose values come from a secret store, as `STORE/NAME`. */
  secretEnv?: Record<string, string>;
  credentials?: { username: string; password: string };
  disks?: Array<{ name: string; disk: string; mountAt?: string }>;
}

export const createMachine = (config: AppConfig, options: CreateMachineOptions) =>
  withClient(config, async (client) => {
    const devices = [];
    if (options.network) {
      devices.push(client.machine.device.net({ name: "eth0", network: asRef(options.network) }));
    }
    for (const disk of options.disks ?? []) {
      devices.push(
        client.machine.device.block({ name: disk.name, disk: asRef(disk.disk), mountAt: disk.mountAt }),
      );
    }
    const env: Record<string, string | SecretRef> = { ...options.env };
    for (const [name, reference] of Object.entries(options.secretEnv ?? {})) {
      const [store, secret] = reference.split("/");
      if (!store || !secret) throw new Error(`bad secret reference ${reference} for ${name}`);
      env[name] = client.secret.ref(asRef(store), secret);
    }
    const machine = await client.machine.create({
      name: options.name,
      cpus: options.cpus ?? 1,
      memory: options.memory ?? GiB(1),
      from: options.fromDisk
        ? await client.image.oci(asRef(options.fromDisk))
        : await client.image.oci(options.image ?? "", options.credentials ? { credentials: options.credentials } : {}),
      command: options.command,
      args: options.args,
      env,
      devices,
    });
    return client.machine.until(machine, "running");
  });

export const createSecretStore = (config: AppConfig, name: string, secrets: Record<string, string>) =>
  withClient(config, (client) => client.secret.createStore({ name, secrets }));

export const listSecretStores = (config: AppConfig): Promise<Array<{ id: string; name: string }>> =>
  withClient(config, async (client) => (await client.secret.listStores()).map((store) => ({ id: store.id, name: store.name ?? "" })));

export const setSecret = (config: AppConfig, store: string, name: string, value: string) =>
  withClient(config, (client) => client.secret.set(asRef(store), name, value));

export const listSecrets = (config: AppConfig, store: string): Promise<string[]> =>
  withClient(config, async (client) => (await client.secret.list(asRef(store))).map((secret) => secret.name));

export const getMachine = (config: AppConfig, machine: string) =>
  withClient(config, (client) => client.machine.get(asRef(machine)));

export const listMachines = (config: AppConfig) => withClient(config, (client) => client.machine.list());

export const startMachine = (config: AppConfig, machine: string) =>
  withClient(config, (client) => client.machine.start(asRef(machine), { wait: true }));

export const stopMachine = (config: AppConfig, machine: string) =>
  withClient(config, (client) => client.machine.stop(asRef(machine), { wait: true }));

export const pauseMachine = (config: AppConfig, machine: string) =>
  withClient(config, (client) => client.machine.pause(asRef(machine), { wait: true }));

export const resumeMachine = (config: AppConfig, machine: string) =>
  withClient(config, (client) => client.machine.resume(asRef(machine), { wait: true }));

export const hibernateMachine = (config: AppConfig, machine: string) =>
  withClient(config, (client) => client.machine.hibernate(asRef(machine), { wait: true }));

export const wakeMachine = (config: AppConfig, machine: string) =>
  withClient(config, (client) => client.machine.wake(asRef(machine), { wait: true }));

export const moveMachine = (config: AppConfig, machine: string, to: string) =>
  withClient(config, (client) => client.machine.move(asRef(machine), { to }));

export const execMachine = async (config: AppConfig, machine: string, command: string[]) => {
  const result = await withClient(config, (client) => client.machine.exec(asRef(machine), command));
  const decoder = new TextDecoder();
  return {
    code: result.code,
    output: decoder.decode(result.output),
    errors: decoder.decode(result.errors),
  };
};

export const logsMachine = async (config: AppConfig, machine: string, tail = 20) =>
  withClient(config, async (client) => {
    const lines: string[] = [];
    for await (const entry of client.machine.logs(asRef(machine), { tail })) lines.push(entry.line);
    return lines;
  });

export const capturePoint = (config: AppConfig, machine: string, name: string) =>
  withClient(config, (client) => client.machine.capture(asRef(machine), { name }, { wait: true }));

export const listPoints = (config: AppConfig) => withClient(config, (client) => client.point.list());

export const getPoint = (config: AppConfig, point: string) => withClient(config, (client) => client.point.get(asRef(point)));

export const removePoint = (config: AppConfig, point: string) =>
  withClient(config, (client) => client.point.remove(asRef(point)));

export interface ForkOptions {
  name: string;
  network?: string;
  disks?: Array<{ name: string; disk: string; mountAt?: string }>;
}

export const forkFromPoint = (config: AppConfig, point: string, options: ForkOptions) =>
  withClient(config, async (client) => {
    const devices = [];
    if (options.network) {
      devices.push(client.machine.device.net({ name: "eth0", network: asRef(options.network) }));
    }
    for (const disk of options.disks ?? []) {
      devices.push(
        client.machine.device.block({ name: disk.name, disk: asRef(disk.disk), mountAt: disk.mountAt }),
      );
    }
    const found = await client.point.get(asRef(point));
    const resume = await client.image.point(found as never);
    const machine = await client.machine.create({ name: options.name, from: resume, devices });
    return client.machine.until(machine, "running");
  });

export const removeMachine = (
  config: AppConfig,
  machine: string,
  disks: "boot" | "all" | undefined = "all",
) => {
  if (!disks) return withClient(config, (client) => client.machine.remove(asRef(machine)));
  return withClient(config, (client) => client.machine.remove(asRef(machine), { disks }));
};

export const allocatePort = (
  config: AppConfig,
  range: string,
  to: { machine: string; net: string; port: number },
  name?: string,
) =>
  withClient(config, (client) =>
    client.port.allocate({ name, range, protocol: "tcp", to: { machine: asRef(to.machine), net: to.net, port: to.port } }),
  );

export const routePort = (config: AppConfig, port: string, to: { machine: string; net: string; port: number }) =>
  withClient(config, (client) =>
    client.port.point(asRef(port), { machine: asRef(to.machine), net: to.net, port: to.port }),
  );

export const listPorts = (config: AppConfig) => withClient(config, (client) => client.port.list());

export const releasePort = (config: AppConfig, port: string) =>
  withClient(config, (client) => client.port.release(asRef(port)));

export const createHost = (
  config: AppConfig,
  hostname: string,
  to: { machine: string; port: number },
  options: { wakes?: boolean; mode?: "http" | "tls" | "pass" } = {},
) =>
  withClient(config, (client) =>
    client.host.create({
      hostname,
      mode: options.mode ?? "http",
      to: { machine: asRef(to.machine), port: to.port },
      wakes: options.wakes,
    }),
  );

export const routeHost = (config: AppConfig, host: string, to: { machine: string; port: number }) =>
  withClient(config, (client) => client.host.point(asRef(host), { machine: asRef(to.machine), port: to.port }));

export const listHosts = (config: AppConfig) => withClient(config, (client) => client.host.list());

export const removeHost = (config: AppConfig, host: string) =>
  withClient(config, (client) => client.host.remove(asRef(host)));

export interface TeardownReport {
  machines: number;
  disks: number;
  points: number;
  networks: number;
  hosts: number;
  ports: number;
  failures: string[];
}

export const teardown = async (config: AppConfig): Promise<TeardownReport> => {
  const report: TeardownReport = { machines: 0, disks: 0, points: 0, networks: 0, hosts: 0, ports: 0, failures: [] };
  await withClient(config, async (client) => {
    for (const machine of await client.machine.list()) {
      try {
        await client.machine.stop(machine, { wait: true });
      } catch (error) {
        report.failures.push(`stop ${machine.id}: ${String(error)}`);
      }
      try {
        await client.machine.remove(machine, { disks: "all" });
        report.machines += 1;
      } catch (error) {
        report.failures.push(`remove machine ${machine.id}: ${String(error)}`);
      }
    }
    for (const point of await client.point.list()) {
      try {
        await client.point.remove(point);
        report.points += 1;
      } catch (error) {
        report.failures.push(`remove point ${point.id}: ${String(error)}`);
      }
    }
    for (const disk of await client.disk.list()) {
      try {
        await client.disk.remove(disk);
        report.disks += 1;
      } catch (error) {
        report.failures.push(`remove disk ${disk.id}: ${String(error)}`);
      }
    }
    for (const host of await client.host.list()) {
      try {
        await client.host.remove(host);
        report.hosts += 1;
      } catch (error) {
        report.failures.push(`remove host ${host.id}: ${String(error)}`);
      }
    }
    for (const port of await client.port.list()) {
      try {
        await client.port.release(port);
        report.ports += 1;
      } catch (error) {
        report.failures.push(`release port ${port.id}: ${String(error)}`);
      }
    }
    for (const network of await client.network.list()) {
      try {
        await client.network.remove(network);
        report.networks += 1;
      } catch (error) {
        report.failures.push(`remove network ${network.id}: ${String(error)}`);
      }
    }
  });
  return report;
};
