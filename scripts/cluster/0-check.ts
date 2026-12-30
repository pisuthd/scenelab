// 0-check: local and AWS prerequisites for provisioning and installing virtax.
import { checkPrerequisites } from '../../app/src/cluster.js';
import { config } from './config.js';

const checks = await checkPrerequisites(config);
for (const check of checks) {
  const label = check.ok ? 'ok  ' : check.required === false ? 'warn' : 'FAIL';
  console.log(`${label} ${check.name}${check.detail ? ` — ${check.detail}` : ''}`);
}

if (checks.some((check) => !check.ok && check.required !== false)) {
  console.error('\nprerequisites failed; fix the FAIL lines above.');
  process.exit(1);
}
console.log('\nall prerequisites ok.');
