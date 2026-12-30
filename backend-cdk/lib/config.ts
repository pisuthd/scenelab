/**
 * Deploy-time configuration for the scenelab CDK stack.
 *
 * Everything comes from the environment (see backend-cdk/.env.example).
 * `bin/scenelab.ts` loads backend-cdk/.env before CDK reads process.env.
 */

export interface ClusterConfig {
  clusterName: string;
  region: string;
  adminBlocks: string[];
  sshPublicKey?: string;
  release: string;
  ubuntuAmi: string;
  vpcCidr: string;
  subnetCidr: string;
  controlType: string;
  workerType: string;
  workerCount: number;
  ingressType: string;
  nestedVirtualization: boolean;
  workerOutsideInterface: string;
  poolSize: string;
  publicPortsFrom: number;
  publicPortsTo: number;
}

function required(name: string, env: NodeJS.ProcessEnv): string {
  const value = env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(`missing required environment variable ${name}`);
  }
  return value.trim();
}

function optional(name: string, fallback: string, env: NodeJS.ProcessEnv): string {
  const value = env[name];
  return value === undefined || value.trim() === '' ? fallback : value.trim();
}

function intOf(name: string, fallback: number, env: NodeJS.ProcessEnv): number {
  const value = env[name];
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) throw new Error(`${name} is not a number: ${value}`);
  return parsed;
}

function boolOf(name: string, fallback: boolean, env: NodeJS.ProcessEnv): boolean {
  const value = env[name];
  if (value === undefined || value.trim() === '') return fallback;
  return value.trim().toLowerCase() === 'true' || value.trim() === '1';
}

export function loadClusterConfig(env: NodeJS.ProcessEnv = process.env): ClusterConfig {
  const adminBlocks = required('SCENELAB_ADMIN_BLOCKS', env)
    .split(',')
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
  if (adminBlocks.length === 0) {
    throw new Error('SCENELAB_ADMIN_BLOCKS has no CIDRs');
  }

  return {
    clusterName: optional('SCENELAB_CLUSTER_NAME', 'scenelab', env),
    region: env.CDK_DEFAULT_REGION?.trim() || 'ap-southeast-1',
    adminBlocks,
    sshPublicKey: env.SCENELAB_SSH_PUBLIC_KEY?.trim() || undefined,
    release: optional('SCENELAB_RELEASE', '0.1.26', env),
    ubuntuAmi: optional('SCENELAB_UBUNTU_AMI', 'ami-09982357a8c9b3b9b', env),
    vpcCidr: optional('SCENELAB_VPC_CIDR', '10.0.0.0/16', env),
    subnetCidr: optional('SCENELAB_SUBNET_CIDR', '10.0.1.0/24', env),
    controlType: optional('SCENELAB_CONTROL_TYPE', 'm7i.large', env),
    workerType: optional('SCENELAB_WORKER_TYPE', 'c7i.xlarge', env),
    workerCount: intOf('SCENELAB_WORKER_COUNT', 2, env),
    ingressType: optional('SCENELAB_INGRESS_TYPE', 'c7i.large', env),
    nestedVirtualization: boolOf('SCENELAB_NESTED', true, env),
    workerOutsideInterface: optional('SCENELAB_WORKER_OUTSIDE', 'enp39s0', env),
    poolSize: optional('SCENELAB_POOL_SIZE', '1TiB', env),
    publicPortsFrom: intOf('SCENELAB_PUBLIC_PORTS_FROM', 10000, env),
    publicPortsTo: intOf('SCENELAB_PUBLIC_PORTS_TO', 10020, env),
  };
}
