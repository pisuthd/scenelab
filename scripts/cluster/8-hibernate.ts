import { createHost, getMachine, hibernateMachine, wakeMachine } from "../../app/src/primitives.js";
import { config, loadState, saveState } from "./config.js";

const fork = loadState<{ id: string }>("fork");
if (!fork) throw new Error("no fork state; run 7-fork first");

await hibernateMachine(config, fork.id);
const hibernated = await getMachine(config, fork.id);
console.log(`hibernated ${hibernated.id} phase=${hibernated.phase}`);

await wakeMachine(config, fork.id);
const woken = await getMachine(config, fork.id);
console.log(`woken ${woken.id} phase=${woken.phase}`);

const hostname = process.argv.includes("--host")
  ? process.argv[process.argv.indexOf("--host") + 1]
  : "scene.example";

const host = await createHost(config, hostname, { machine: fork.id, port: 8080 }, { wakes: true });
saveState("host", { id: host.id, hostname });
console.log(`host ${host.hostname} ${host.id} wakes=true`);
console.log(`fork ${JSON.stringify(await getMachine(config, fork.id))}`);
