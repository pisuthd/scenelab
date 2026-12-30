import * as cdk from 'aws-cdk-lib';
import { loadClusterConfig } from './config';
import { VirtaxCluster } from './virtax-cluster';

export class ScenelabStack extends cdk.Stack {
  constructor(scope: cdk.App, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const config = loadClusterConfig();
    new VirtaxCluster(this, 'VirtaxCluster', config);
  }
}
