import { getMachine, moveMachine } from "../../app/src/primitives.js";
import { config, loadState, saveState } from "./config.js";

const machine = loadState<{ id: string }>("machine");
if (!machine) throw new Error("no machine state; run 6-machine first");

const before = await getMachine(config, machine.id);
const target = process.argv.includes("--to")
  ? process.argv[process.argv.indexOf("--to") + 1]
  : before.on === "worker-1"
    ? "worker-2"
    : "worker-1";

const moved = await moveMachine(config, machine.id, target);
saveState("move", { id: moved.id, on: moved.on, to: target });
console.log(`moved ${moved.id} to ${target}; now on ${moved.on}`);
