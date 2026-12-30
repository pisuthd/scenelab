import { createMachine, execMachine, listMachines, logsMachine } from "../../app/src/primitives.js";
import { config, loadState, saveState } from "./config.js";

const network = loadState<{ id: string }>("network");
if (!network) throw new Error("no network state; run 4-network first");

const existing = await listMachines(config);
if (existing.length > 0) {
  saveState("machine", { id: existing[0].id, name: existing[0].name });
  console.log(`reusing machine ${existing[0].name} ${existing[0].id}`);
} else {
  const machine = await createMachine(config, {
    name: "demo-1",
    image: "docker.io/library/busybox:1.37",
    network: network.id,
    command: ["sleep", "infinity"],
  });
  saveState("machine", { id: machine.id, name: machine.name });
  console.log(`machine ${machine.name} ${machine.id}`);
}

const state = loadState<{ id: string }>("machine")!;
const executed = await execMachine(config, state.id, ["hostname"]);
console.log(`exec hostname: code=${executed.code} out=${executed.output.trim()}`);
const logs = await logsMachine(config, state.id, 10);
console.log(`logs:\n${logs.join("\n")}`);
