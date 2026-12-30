// 2-install: fetch cluster.toml, write the SSH config, run virtax-install up.
// Usage: npm run cluster:2 -- [--toml path] [--dry-run]
import * as fs from 'node:fs';
import { install, parseClusterToml } from '../../app/src/cluster.js';
import { config } from './config.js';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const tomlPath = arg('--toml');
const dryRun = process.argv.includes('--dry-run');
const toml = tomlPath && fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, 'utf8') : undefined;

const code = await install(config, { toml, dryRun });
if (code !== 0) {
  console.error(`virtax-install exited with ${code}`);
  process.exit(code);
}

if (!dryRun) {
  const nodes = parseClusterToml(fs.readFileSync(`${config.clusterDir}/cluster.toml`, 'utf8'));
  console.log(`\ninstalled. nodes: ${nodes.map((node) => `${node.role}:${node.name}`).join(', ')}`);
  console.log(`state: ${config.clusterDir}/.virtax-state`);
  console.log('next: npm run cluster:3');
}
