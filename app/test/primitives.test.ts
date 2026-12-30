import { afterEach, expect, test } from "vitest";
import { connect, type Client } from "virtax";
import { control, type Control } from "virtax/testing";
import { loadAppConfig } from "../src/config.js";
import {
  allocatePort,
  capturePoint,
  createHost,
  createMachine,
  createNetwork,
  diskFromImage,
  execMachine,
  forkFromPoint,
  getMachine,
  hibernateMachine,
  listMachines,
  moveMachine,
  wakeMachine,
} from "../src/primitives.js";

let cluster: Control | undefined;
let client: Client | undefined;

afterEach(async () => {
  await client?.close();
  await cluster?.close();
  client = undefined;
  cluster = undefined;
});

test("infra flow on the fake control plane", async () => {
  cluster = await control({ exec: async () => ({ output: "ok\n", code: 0 }) });
  const config = { ...loadAppConfig(), api: "api.virtax.example", apiKey: "key-1" };

  const network = await createNetwork(config, "scenes");
  expect(network.id.startsWith("net_")).toBe(true);

  const disk = await diskFromImage(config, "docker.io/library/busybox:1.37", "boot");
  expect(disk.ready).toBe(true);

  const machine = await createMachine(config, {
    name: "web-1",
    image: "docker.io/library/busybox:1.37",
    network: network.id,
  });
  expect(machine.id.startsWith("mch_")).toBe(true);
  expect((await getMachine(config, machine.id)).phase).toBe("running");

  const executed = await execMachine(config, machine.id, ["echo", "hi"]);
  expect(executed.code).toBe(0);

  const point = await capturePoint(config, machine.id, "ready");
  expect(point.ready).toBe(true);

  const fork = await forkFromPoint(config, point.id, { name: "web-2", network: network.id });
  expect(fork.id).not.toBe(machine.id);

  await hibernateMachine(config, fork.id);
  expect((await getMachine(config, fork.id)).phase).toBe("hibernated");
  await wakeMachine(config, fork.id);
  expect((await getMachine(config, fork.id)).phase).toBe("running");

  const moved = await moveMachine(config, machine.id, "worker-2");
  expect(moved.id).toBe(machine.id);

  const port = await allocatePort(config, "public", { machine: machine.id, net: "eth0", port: 8080 }, "web");
  expect(port.id).toBeTruthy();

  const host = await createHost(config, "scene.example", { machine: machine.id, port: 8080 }, { wakes: true });
  expect(host.id).toBeTruthy();

  expect((await listMachines(config)).length).toBeGreaterThanOrEqual(2);
});
