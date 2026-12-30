import { capturePoint, forkFromPoint, getMachine, listPoints } from "../../app/src/primitives.js";
import { config, loadState, saveState } from "./config.js";

const machine = loadState<{ id: string }>("machine");
if (!machine) throw new Error("no machine state; run 6-machine first");
const network = loadState<{ id: string }>("network");
if (!network) throw new Error("no network state; run 4-network first");

const point = await capturePoint(config, machine.id, "demo-ready");
saveState("point", { id: point.id, of: machine.id });
console.log(`point ${point.id} ready=${point.ready}`);

const fork = await forkFromPoint(config, point.id, { name: "demo-2", network: network.id });
saveState("fork", { id: fork.id, from: point.id });
console.log(`fork ${fork.id}`);

console.log(`source ${JSON.stringify(await getMachine(config, machine.id))}`);
console.log(`points: ${(await listPoints(config)).map((entry) => entry.id).join(", ")}`);
