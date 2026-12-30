// 3-connect: wait until every node answers vx node list as alive.
import { connect } from '../../app/src/cluster.js';
import { config } from './config.js';

const result = await connect(config);
console.log(result.output);
if (result.tunnelPid) {
  console.log(`\nssh tunnel to the control plane: pid ${result.tunnelPid} (VIRTAX_API=${result.api})`);
  console.log(`kill it with: taskkill /PID ${result.tunnelPid} /F`);
}
if (!result.ok) {
  console.error('\ncluster did not become healthy in time.');
  process.exit(1);
}
console.log(`\ncluster is up. VIRTAX_API=${result.api}; see cluster/env.sh (or env.ps1) for the key.`);
