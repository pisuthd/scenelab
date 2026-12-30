import * as path from 'node:path';

export interface AppConfig {
  /** Control API address for vx (host or host:port). */
  api: string;
  apiKey: string;
  region: string;
  clusterName: string;
  /** Directory holding cluster.toml and .virtax-state. */
  clusterDir: string;
  vxPath: string;
  installerPath: string;
  sshConfigPath: string;
  /** Private key matching SCENELAB_SSH_PUBLIC_KEY, for SSH and tunnels. */
  sshPrivateKey?: string;
}

export function loadAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const home = env.HOME ?? env.USERPROFILE ?? '';
  const clusterDir = env.SCENELAB_CLUSTER_DIR ?? path.resolve(process.cwd(), '..', 'cluster');

  return {
    api: env.VIRTAX_API ?? '',
    apiKey: env.VIRTAX_API_KEY ?? '',
    region: env.CDK_DEFAULT_REGION ?? 'ap-southeast-1',
    clusterName: env.SCENELAB_CLUSTER_NAME ?? 'scenelab',
    clusterDir,
    vxPath: env.VIRTAX_VX ?? 'vx',
    installerPath: env.VIRTAX_INSTALL ?? 'virtax-install',
    sshConfigPath: env.SCENELAB_SSH_CONFIG ?? path.join(home, '.ssh', 'config'),
    sshPrivateKey: env.SCENELAB_SSH_KEY ?? undefined,
  };
}
