// 1-preflight: kernel 6.17+, /dev/kvm, memory, disk and sudo on every node.
import { preflight } from '../../app/src/cluster.js';
import { config } from './config.js';

const results = await preflight(config);
for (const result of results) {
  console.log(`\n=== ${result.node} ${result.ok ? 'ok' : 'FAILED'} ===`);
  console.log(result.output);
}

const failed = results.filter((result) => !result.ok);
if (failed.length > 0) {
  console.error(`\n${failed.length} node(s) failed preflight.`);
  process.exit(1);
}
console.log('\nall nodes ready for virtax-install.');
