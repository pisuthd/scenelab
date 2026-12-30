import { allocatePort, createHost, listHosts, listPorts, routeHost, routePort } from "../../app/src/primitives.js";
import { config, loadState, saveState } from "./config.js";

const machine = loadState<{ id: string }>("machine");
if (!machine) throw new Error("no machine state; run 6-machine first");

const range = process.argv.includes("--range")
  ? process.argv[process.argv.indexOf("--range") + 1]
  : "ports";

const port = await allocatePort(config, range, { machine: machine.id, net: "eth0", port: 8080 }, "demo-web");
saveState("port", { id: port.id, address: port.address, port: port.port });
console.log(`port ${port.id} ${port.address}:${port.port} -> ${machine.id}:8080`);

const hostname = process.argv.includes("--host")
  ? process.argv[process.argv.indexOf("--host") + 1]
  : "demo.example";
const host = await createHost(config, hostname, { machine: machine.id, port: 8080 });
saveState("host", { id: host.id, hostname });
console.log(`host ${host.hostname} ${host.id}`);

await routePort(config, port.id, { machine: machine.id, net: "eth0", port: 8080 });
await routeHost(config, host.id, { machine: machine.id, port: 8080 });
console.log(`ports: ${(await listPorts(config)).map((entry) => entry.id).join(", ")}`);
console.log(`hosts: ${(await listHosts(config)).map((entry) => entry.id).join(", ")}`);
