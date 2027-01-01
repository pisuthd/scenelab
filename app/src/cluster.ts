import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { AppConfig } from './config.js';
import { run, sleep } from './process.js';

export interface Check {
  name: string;
  ok: boolean;
  detail?: string;
  /** Set false for checks that are warnings only. Default true. */
  required?: boolean;
}

export interface ClusterNode {
  role: 'control' | 'worker' | 'ingress';
  name: string;
  ssh: string;
  at: string;
}

export interface PreflightResult {
  node: string;
  ok: boolean;
  output: string;
}

/** Local and AWS prerequisites for provisioning and installing. */
export async function checkPrerequisites(config: AppConfig): Promise<Check[]> {
  const checks: Check[] = [];

  const aws = await run('aws', ['--version']);
  checks.push({ name: 'aws cli', ok: aws.code === 0, detail: (aws.stdout || aws.stderr).trim() });

  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const cdk = await run(npx, ['cdk', '--version'], { shell: process.platform === 'win32' });
  checks.push({ name: 'aws cdk', ok: cdk.code === 0, detail: (cdk.stdout || cdk.stderr).trim() });

  const installer = await run(config.installerPath, ['--help']);
  checks.push({
    name: 'virtax-install',
    ok: installer.code === 0,
    detail: (installer.stdout || installer.stderr).trim().split('\n')[0],
  });

  const vx = await run(config.vxPath, ['--help']);
  checks.push({ name: 'vx', ok: vx.code === 0, detail: (vx.stdout || vx.stderr).split('\n')[0] });

  const identity = await run('aws', ['sts', 'get-caller-identity', '--output', 'json']);
  checks.push({
    name: 'aws identity',
    ok: identity.code === 0,
    detail: (identity.stdout || identity.stderr).trim().slice(0, 120),
  });

  checks.push({
    name: 'SCENELAB_ADMIN_BLOCKS',
    ok: Boolean(process.env.SCENELAB_ADMIN_BLOCKS?.trim()),
    detail: process.env.SCENELAB_ADMIN_BLOCKS ?? 'not set',
  });
  checks.push({
    name: 'SCENELAB_SSH_PUBLIC_KEY',
    ok: Boolean(process.env.SCENELAB_SSH_PUBLIC_KEY?.trim()),
    detail: process.env.SCENELAB_SSH_PUBLIC_KEY ? 'set' : 'not set',
  });
  checks.push({
    name: 'SCENELAB_SSH_KEY (private)',
    ok: Boolean(config.sshPrivateKey?.trim()),
    required: false,
    detail: config.sshPrivateKey ?? 'not set (needed for multi-node SSH/tunnels)',
  });

  return checks;
}

/** Minimal reader for the node blocks of a cluster.toml. */
export function parseClusterToml(toml: string): ClusterNode[] {
  const nodes: ClusterNode[] = [];
  let current: ClusterNode | undefined;

  const push = (): void => {
    if (current && current.name) nodes.push(current);
  };

  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[[') && line.endsWith(']]')) {
      push();
      const section = line.slice(2, -2).trim();
      const role = section === 'control' ? 'control' : section === 'worker' ? 'worker' : section === 'ingress' ? 'ingress' : null;
      current = role ? { role, name: '', ssh: '', at: '' } : undefined;
      continue;
    }
    if (!current) continue;
    const match = line.match(/^([A-Za-z_]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (!match) continue;
    const [, key, value] = match;
    if (key === 'name') current.name = value;
    else if (key === 'ssh') current.ssh = value;
    else if (key === 'at') current.at = value;
  }
  push();

  return nodes;
}

function sshCommand(): string[] {
  return ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'StrictHostKeyChecking=no'];
}

async function currentPublicIp(): Promise<string | undefined> {
  try {
    const response = await fetch('https://checkip.amazonaws.com', { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return undefined;
    const text = (await response.text()).trim();
    return /^\d+\.\d+\.\d+\.\d+$/.test(text) ? text : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Allow the operator's current public IP into the nodes security group for SSH
 * and the control API. Home IPs move; this keeps the numbered scripts working.
 */
export async function ensureAdminAccess(config: AppConfig): Promise<string | undefined> {
  const ip = await currentPublicIp();
  if (!ip) return undefined;
  const cidr = `${ip}/32`;

  const described = await run(
    'aws',
    [
      'ec2',
      'describe-security-groups',
      '--region',
      config.region,
      '--filters',
      `Name=group-name,Values=${config.clusterName}-nodes`,
      '--query',
      'SecurityGroups[0].GroupId',
      '--output',
      'text',
    ],
  );
  let groupId = described.stdout.trim();
  if (!groupId || groupId === "None") groupId = "";
  let groupName = `${config.clusterName}-nodes`;
  if (!groupId) {
    // One-server and other stacks name their security group differently (e.g. scenelab-one-sg).
    const fallback = await run(
      'aws',
      [
        'ec2',
        'describe-security-groups',
        '--region',
        config.region,
        '--query',
        "SecurityGroups[?contains(GroupName, 'scenelab')].[GroupId, GroupName]",
        '--output',
        'json',
      ],
    );
    if (fallback.code === 0) {
      const matches = JSON.parse(fallback.stdout) as Array<[string, string]>;
      const preferred = matches.find(([, name]) => name === `${config.clusterName}-nodes`);
      const chosen = preferred ?? matches[0];
      if (chosen) {
        groupId = chosen[0];
        groupName = chosen[1];
        console.log(`using security group ${chosen[1]} (${chosen[0]})`);
      }
    }
  }
  if (!groupId) return undefined;

  const rules = [
    { IpProtocol: 'tcp', FromPort: 22, ToPort: 22, IpRanges: [{ CidrIp: cidr, Description: 'operator' }] },
    { IpProtocol: 'tcp', FromPort: 7400, ToPort: 7480, IpRanges: [{ CidrIp: cidr, Description: 'operator' }] },
    // The API server proxies sandbox traffic through the public ingress port range.
    { IpProtocol: 'tcp', FromPort: 30000, ToPort: 32767, IpRanges: [{ CidrIp: cidr, Description: 'operator sandbox ports' }] },
  ];
  // Authorize one rule at a time so an existing rule does not block the others.
  let added = false;
  for (const rule of rules) {
    const authorized = await run('aws', [
      'ec2',
      'authorize-security-group-ingress',
      '--region',
      config.region,
      '--group-id',
      groupId,
      '--ip-permissions',
      JSON.stringify([rule]),
    ]);
    if (authorized.code === 0) {
      added = true;
    } else if (!/Duplicate/i.test(authorized.stderr)) {
      console.warn(`could not allow ${cidr} port ${rule.FromPort}: ${authorized.stderr.trim()}`);
    }
  }
  if (added) console.log(`allowed operator IP ${cidr} into ${groupName}`);
  return cidr;
}

/** Check every node's kernel, KVM, memory, disk and sudo over SSH. */
export async function preflight(config: AppConfig): Promise<PreflightResult[]> {
  await ensureAdminAccess(config);
  const tomlPath = path.join(config.clusterDir, 'cluster.toml');
  if (!fs.existsSync(tomlPath)) {
    await fetchClusterToml(config);
  }
  const nodes = parseClusterToml(fs.readFileSync(tomlPath, 'utf8'));
  writeSshConfig(config, nodes);

  const remote = [
    'echo "os=$(lsb_release -ds 2>/dev/null || cat /etc/os-release | head -1)"',
    'echo "kernel=$(uname -r)"',
    'ls -l /dev/kvm 2>/dev/null || echo "no /dev/kvm"',
    'echo "nested=$(cat /sys/module/kvm_intel/parameters/nested 2>/dev/null || cat /sys/module/kvm_amd/parameters/nested 2>/dev/null || echo unknown)"',
    'free -h',
    'df -h / | tail -1',
    'ip route show default',
    'sudo -n true && echo sudo-ok || echo sudo-missing',
  ].join('; ');

  const results: PreflightResult[] = [];
  for (const node of nodes) {
    const result = await run('ssh', [...sshCommand(), node.ssh, remote]);
    results.push({
      node: `${node.role}:${node.name}`,
      ok: result.code === 0,
      output: `${result.stdout}${result.stderr}`.trim(),
    });
  }
  return results;
}

/** Write SSH config aliases so every node (and the private control through the
 * ingress) is reached with the operator key. Existing entries are kept. */
export function writeSshConfig(config: AppConfig, nodes: ClusterNode[]): void {
  const key = config.sshPrivateKey ?? '';
  const knownHosts = path.join(config.clusterDir, 'ssh-known-hosts');
  const identity = key ? `  IdentityFile ${key}\n` : '';
  const tail = `${identity}  StrictHostKeyChecking no\n  UserKnownHostsFile ${knownHosts}`;

  const hostOf = (ssh: string): string => ssh.replace(/^[^@]+@/, '');
  const plainEntry = (host: string): string => `Host ${host}\n  HostName ${host}\n  User ubuntu\n${tail}`;

  const entries: Array<{ host: string; text: string }> = [];
  const ingress = nodes.find((node) => node.role === 'ingress');
  const control = nodes.find((node) => node.role === 'control');

  if (ingress) entries.push({ host: hostOf(ingress.ssh), text: plainEntry(hostOf(ingress.ssh)) });
  for (const worker of nodes.filter((node) => node.role === 'worker')) {
    const host = hostOf(worker.ssh);
    entries.push({ host, text: plainEntry(host) });
  }
  if (control) {
    const controlHost = hostOf(control.ssh);
    entries.push({ host: controlHost, text: plainEntry(controlHost) });
    if (control.at !== controlHost) {
      entries.push({
        host: control.at,
        text: `Host ${control.at}\n  HostName ${control.at}\n  User ubuntu\n${tail}\n  ProxyJump ${hostOf(ingress?.ssh ?? '')}`,
      });
    }
  }

  const existing = fs.existsSync(config.sshConfigPath) ? fs.readFileSync(config.sshConfigPath, 'utf8') : '';
  const fresh = entries.filter((entry) => !existing.includes(`Host ${entry.host}\n`));
  if (fresh.length === 0) return;

  const block = `\n# scenelab ${config.clusterName} (added by 2-install)\n${fresh.map((entry) => entry.text).join('\n\n')}\n`;
  fs.appendFileSync(config.sshConfigPath, block, 'utf8');
}

export async function fetchClusterToml(config: AppConfig): Promise<void> {
  const bucket = process.env.SCENELAB_POOL_BUCKET;
  if (!bucket) {
    throw new Error('cluster.toml is missing and SCENELAB_POOL_BUCKET is not set');
  }
  const target = path.join(config.clusterDir, 'cluster.toml');
  const result = await run('aws', ['s3', 'cp', `s3://${bucket}/cluster/cluster.toml`, target]);
  if (result.code !== 0) {
    throw new Error(`could not download cluster.toml from s3://${bucket}/cluster/cluster.toml`);
  }
}

export interface InstallOptions {
  toml?: string;
  dryRun?: boolean;
}

/** Fetch/reuse cluster.toml, write the SSH config, and run virtax-install. */
export async function install(config: AppConfig, options: InstallOptions = {}): Promise<number> {
  await ensureAdminAccess(config);
  fs.mkdirSync(config.clusterDir, { recursive: true });
  const tomlPath = path.join(config.clusterDir, 'cluster.toml');

  if (options.toml) {
    fs.writeFileSync(tomlPath, options.toml, 'utf8');
  } else if (!fs.existsSync(tomlPath)) {
    await fetchClusterToml(config);
  }

  const nodes = parseClusterToml(fs.readFileSync(tomlPath, 'utf8'));
  writeSshConfig(config, nodes);

  const args = ['up', tomlPath];
  if (options.dryRun) args.push('--dry-run');
  const result = await run(config.installerPath, args, { cwd: config.clusterDir });
  if (result.code !== 0) {
    return result.code;
  }
  if (!options.dryRun) {
    writeEnvFiles(config);
  }
  return 0;
}

function writeEnvFiles(config: AppConfig): void {
  const apiKeyPath = path.join(config.clusterDir, '.virtax-state', 'api-key');
  if (!fs.existsSync(apiKeyPath)) return;
  const apiKey = fs.readFileSync(apiKeyPath, 'utf8').trim();
  const api = config.api || controlAddress(config) || '127.0.0.1';
  const content = [
    `# sourced by 3-connect; edit VIRTAX_API if you reach the control plane directly`,
    `export VIRTAX_API="${api}"`,
    `export VIRTAX_API_KEY="${apiKey}"`,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(config.clusterDir, 'env.sh'), content, 'utf8');
  const ps1 = [
    `# sourced by 3-connect; edit VIRTAX_API if you reach the control plane directly`,
    `$env:VIRTAX_API = "${api}"`,
    `$env:VIRTAX_API_KEY = "${apiKey}"`,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(config.clusterDir, 'env.ps1'), ps1, 'utf8');
}

export interface ConnectResult {
  ok: boolean;
  output: string;
  api: string;
  tunnelPid?: number;
}

/** The control node's SSH host, which vx reaches the API at when it is public. */
function controlAddress(config: AppConfig): string | undefined {
  const tomlPath = path.join(config.clusterDir, 'cluster.toml');
  if (!fs.existsSync(tomlPath)) return undefined;
  const control = parseClusterToml(fs.readFileSync(tomlPath, 'utf8')).find((node) => node.role === 'control');
  return control?.ssh.replace(/^[^@]+@/, '');
}

/**
 * Wait until every node answers `vx node list` as alive. When VIRTAX_API is not
 * set, open an SSH tunnel to the private control node through the ingress and
 * use 127.0.0.1.
 */
export async function connect(config: AppConfig, attempts = 30): Promise<ConnectResult> {
  const apiKeyPath = path.join(config.clusterDir, '.virtax-state', 'api-key');
  if (!fs.existsSync(apiKeyPath)) {
    throw new Error('no .virtax-state/api-key; run 2-install first');
  }
  const apiKey = fs.readFileSync(apiKeyPath, 'utf8').trim();

  let api = config.api;
  let tunnelPid: number | undefined;
  if (!api) {
    const controlHost = controlAddress(config);
    const tomlPath = path.join(config.clusterDir, 'cluster.toml');
    const nodes = parseClusterToml(fs.readFileSync(tomlPath, 'utf8'));
    const control = nodes.find((node) => node.role === 'control');
    const ingress = nodes.find((node) => node.role === 'ingress');

    if (controlHost && control && controlHost !== control.at) {
      // The control node has a public address; reach it directly.
      api = controlHost;
    } else if (control && ingress) {
      const jump = ingress.ssh.replace(/^[^@]+@/, '');
      const tunnelArgs = [
        '-N',
        '-L',
        `7400:${control.at}:7400`,
        '-o',
        'BatchMode=yes',
        '-o',
        'ExitOnForwardFailure=yes',
        '-o',
        'StrictHostKeyChecking=no',
        '-o',
        `ProxyJump=${jump}`,
        control.ssh,
      ];
      const child = spawn('ssh', tunnelArgs, {
        detached: process.platform === 'win32',
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
      tunnelPid = child.pid;
      if (tunnelPid) {
        fs.writeFileSync(path.join(config.clusterDir, 'tunnel.pid'), String(tunnelPid), 'utf8');
      }
      api = '127.0.0.1';
      await sleep(3000);
    } else {
      api = '127.0.0.1';
    }
  }

  const env = { ...process.env, VIRTAX_API: api, VIRTAX_API_KEY: apiKey };

  let last = '';
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = await run(config.vxPath, ['node', 'list'], { env, quiet: true });
    last = `${result.stdout}${result.stderr}`;
    if (result.code === 0 && last.includes('alive') && !last.toLowerCase().includes('dead')) {
      return { ok: true, output: last, api, tunnelPid };
    }
    await sleep(10_000);
  }
  return { ok: false, output: last, api, tunnelPid };
}
