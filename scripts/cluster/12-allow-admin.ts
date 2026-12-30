import { ensureAdminAccess } from "../../app/src/cluster.js";
import { config } from "./config.js";

const cidr = await ensureAdminAccess(config);
console.log(cidr ? `allowed ${cidr} into ${config.clusterName}-nodes` : "could not determine the operator IP");
