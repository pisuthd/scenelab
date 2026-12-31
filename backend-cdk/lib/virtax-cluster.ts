import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import { ClusterConfig } from './config';

export interface VirtaxClusterProps extends ClusterConfig {}

/**
 * A virtax cluster on AWS: one control node, N nested-KVM workers, one ingress
 * node with an Elastic IP, and an S3 bucket as the shared pool. It renders the
 * `cluster.toml` that `virtax-install up` consumes.
 *
 * Workers launch from a CloudFormation launch template so that
 * `CpuOptions.NestedVirtualization = "enabled"` can be set; a plain
 * AWS::EC2::Instance cannot express it. Set `nestedVirtualization: false` to use
 * a bare-metal worker type instead.
 */
export class VirtaxCluster extends Construct {
  readonly bucket: s3.Bucket;
  readonly controlPrivateIp: string;
  readonly workerPrivateIps: string[];
  readonly workerPublicIps: string[];
  readonly ingressPublicIp: string;
  readonly configToml: string;

  constructor(scope: Construct, id: string, props: VirtaxClusterProps) {
    super(scope, id);

    const name = props.clusterName;

    // ---------------------------------------------------------------- network
    const vpc = new ec2.Vpc(this, 'Vpc', {
      ipAddresses: ec2.IpAddresses.cidr(props.vpcCidr),
      maxAzs: 1,
      natGateways: 0,
      enableDnsHostnames: true,
      enableDnsSupport: true,
      subnetConfiguration: [{ name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 }],
    });
    const subnet = vpc.publicSubnets[0];
    // Public addresses are associated per instance (workers and the ingress
    // Elastic IP), not for every host in the subnet.
    (subnet.node.defaultChild as ec2.CfnSubnet).mapPublicIpOnLaunch = false;

    // ------------------------------------------------------------ security groups
    const nodesSecurityGroup = new ec2.SecurityGroup(this, 'NodesSecurityGroup', {
      vpc,
      securityGroupName: `${name}-nodes`,
      description: 'virtax control, worker and ingress nodes',
      allowAllOutbound: true,
    });
    nodesSecurityGroup.addIngressRule(
      ec2.Peer.ipv4(props.vpcCidr),
      ec2.Port.allTraffic(),
      'all traffic between virtax nodes inside the VPC',
    );
    for (const cidr of props.adminBlocks) {
      nodesSecurityGroup.addIngressRule(ec2.Peer.ipv4(cidr), ec2.Port.tcp(22), `ssh from ${cidr}`);
      nodesSecurityGroup.addIngressRule(
        ec2.Peer.ipv4(cidr),
        ec2.Port.tcpRange(7400, 7480),
        `control API and console from ${cidr}`,
      );
    }

    const ingressSecurityGroup = new ec2.SecurityGroup(this, 'IngressSecurityGroup', {
      vpc,
      securityGroupName: `${name}-ingress`,
      description: 'virtax ingress: hosts and public ports',
      allowAllOutbound: true,
    });
    ingressSecurityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), 'http hosts');
    ingressSecurityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'https hosts');
    // Sandbox port range stays private to operator blocks; the server proxies app traffic.
    for (const cidr of props.adminBlocks) {
      ingressSecurityGroup.addIngressRule(
        ec2.Peer.ipv4(cidr),
        ec2.Port.tcpRange(props.publicPortsFrom, props.publicPortsTo),
        `sandbox ports from ${cidr}`,
      );
    }

    // ------------------------------------------------------------------- storage
    const bucket = new s3.Bucket(this, 'PoolBucket', {
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    this.bucket = bucket;

    const workerRole = new iam.Role(this, 'WorkerRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      roleName: `${name}-worker`,
      description: 'virtax workers read and write the S3 pool with their instance role',
    });
    workerRole.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: ['s3:ListBucket'],
        resources: [bucket.bucketArn],
      }),
    );
    workerRole.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
        resources: [bucket.arnForObjects('*')],
      }),
    );
    const workerInstanceProfile = new iam.CfnInstanceProfile(this, 'WorkerInstanceProfile', {
      instanceProfileName: `${name}-worker`,
      roles: [workerRole.roleName],
    });

    // --------------------------------------------------------------------- keys
    let keyName: string | undefined;
    if (props.sshPublicKey) {
      const keyPair = new ec2.CfnKeyPair(this, 'OperatorKey', {
        keyName: `${name}-operator`,
        publicKeyMaterial: props.sshPublicKey,
      });
      keyName = keyPair.ref;
    }

    // ------------------------------------------------------------------- nodes
    const makeNode = (
      nodeId: string,
      nodeName: string,
      instanceType: string,
      rootVolumeGiB: number,
      options: {
        publicIp: boolean;
        nested?: boolean;
        securityGroups: string[];
        instanceProfile?: string;
      },
    ): ec2.CfnInstance => {
      const launchTemplate = new ec2.CfnLaunchTemplate(this, `${nodeId}LaunchTemplate`, {
        launchTemplateName: `${name}-${nodeName}`,
        launchTemplateData: {
          imageId: props.ubuntuAmi,
          instanceType,
          keyName,
          networkInterfaces: [
            {
              deviceIndex: 0,
              associatePublicIpAddress: options.publicIp,
              subnetId: subnet.subnetId,
              groups: options.securityGroups,
              deleteOnTermination: true,
            },
          ],
          blockDeviceMappings: [
            {
              deviceName: '/dev/sda1',
              ebs: {
                volumeSize: rootVolumeGiB,
                volumeType: 'gp3',
                deleteOnTermination: true,
                encrypted: true,
              },
            },
          ],
          iamInstanceProfile: options.instanceProfile ? { name: options.instanceProfile } : undefined,
          metadataOptions: { httpTokens: 'required' },
          cpuOptions: options.nested ? { nestedVirtualization: 'enabled' } : undefined,
          tagSpecifications: [
            {
              resourceType: 'instance',
              tags: [{ key: 'Name', value: `${name}-${nodeName}` }],
            },
          ],
        },
      });
      return new ec2.CfnInstance(this, `${nodeId}Instance`, {
        launchTemplate: {
          launchTemplateId: launchTemplate.ref,
          version: launchTemplate.attrLatestVersionNumber,
        },
      });
    };

    const control = makeNode('Control', 'ctl-0', props.controlType, 30, {
      // The control node downloads the release and packages too, so it needs
      // outbound internet. The security group still limits 22/7400 to admins.
      publicIp: true,
      securityGroups: [nodesSecurityGroup.securityGroupId],
    });

    const workers: ec2.CfnInstance[] = [];
    for (let index = 0; index < props.workerCount; index += 1) {
      workers.push(
        makeNode(`Worker${index}`, `worker-${index}`, props.workerType, 60, {
          publicIp: true,
          nested: props.nestedVirtualization,
          securityGroups: [nodesSecurityGroup.securityGroupId],
          instanceProfile: workerInstanceProfile.ref,
        }),
      );
    }

    const ingress = makeNode('Ingress', 'ingress-0', props.ingressType, 20, {
      publicIp: false,
      securityGroups: [nodesSecurityGroup.securityGroupId, ingressSecurityGroup.securityGroupId],
    });
    const ingressEip = new ec2.CfnEIP(this, 'IngressEip', {
      domain: 'vpc',
      tags: [{ key: 'Name', value: `${name}-ingress` }],
    });
    new ec2.CfnEIPAssociation(this, 'IngressEipAssociation', {
      allocationId: ingressEip.attrAllocationId,
      instanceId: ingress.ref,
    });

    this.controlPrivateIp = control.attrPrivateIp;
    this.workerPrivateIps = workers.map((worker) => worker.attrPrivateIp);
    this.workerPublicIps = workers.map((worker) => worker.attrPublicIp);
    this.ingressPublicIp = ingressEip.ref;

    // ------------------------------------------------------------- cluster.toml
    const workerLines = workers
      .map(
        (worker, index) =>
          `[[worker]]\n` +
          `name = "worker-${index}"\n` +
          `ssh = "ubuntu@${worker.attrPublicIp}"\n` +
          `at = "${worker.attrPrivateIp}"`,
      )
      .join('\n\n');

    this.configToml =
      `[release]\n` +
      `version = "${props.release}"\n\n` +
      `[cluster]\n` +
      `name_servers = ["10.0.0.2"]\n\n` +
      `[[cluster.ranges]]\n` +
      `name = "ports"\n` +
      `use = "ports"\n` +
      `blocks = ["${ingress.attrPrivateIp}/32"]\n` +
      `only = [{ from = ${props.publicPortsFrom}, to = ${props.publicPortsTo} }]\n\n` +
      `[[cluster.ranges]]\n` +
      `name = "hosts"\n` +
      `use = "hosts"\n` +
      `blocks = ["${ingress.attrPrivateIp}/32"]\n\n` +
      `[cluster.worker]\n` +
      `outside = "${props.workerOutsideInterface}"\n\n` +
      `[cluster.worker.storage.pools.data]\n` +
      `store = "s3"\n` +
      `endpoint = "https://s3.${props.region}.amazonaws.com"\n` +
      `bucket = "${bucket.bucketName}"\n` +
      `prefix = "cluster/data"\n` +
      `region = "${props.region}"\n` +
      `size = "${props.poolSize}"\n\n` +
      `[[control]]\n` +
      `name = "ctl-0"\n` +
      `ssh = "ubuntu@${control.attrPublicIp}"\n` +
      `at = "${control.attrPrivateIp}"\n\n` +
      `${workerLines}\n\n` +
      `[[ingress]]\n` +
      `name = "ingress-0"\n` +
      `ssh = "ubuntu@${ingressEip.ref}"\n` +
      `at = "${ingress.attrPrivateIp}"\n` +
      `addresses = ["${ingress.attrPrivateIp}"]\n` +
      `edge = ["${props.workerOutsideInterface}"]\n`;

    // ------------------------------------------------------------------ outputs
    new cdk.CfnOutput(this, 'ClusterConfigToml', {
      value: this.configToml,
      description: 'cluster.toml for virtax-install up',
    });
    new cdk.CfnOutput(this, 'ClusterName', { value: name });
    new cdk.CfnOutput(this, 'PoolBucketName', { value: bucket.bucketName });
    new cdk.CfnOutput(this, 'ControlPrivateIp', { value: this.controlPrivateIp });
    new cdk.CfnOutput(this, 'WorkerPrivateIps', { value: this.workerPrivateIps.join(',') });
    new cdk.CfnOutput(this, 'WorkerPublicIps', { value: this.workerPublicIps.join(',') });
    new cdk.CfnOutput(this, 'IngressPublicIp', { value: this.ingressPublicIp });
    new cdk.CfnOutput(this, 'ApiEndpoint', { value: `${this.controlPrivateIp}:7400` });

    new s3deploy.BucketDeployment(this, 'ClusterConfigDeployment', {
      sources: [s3deploy.Source.data('cluster.toml', this.configToml)],
      destinationBucket: bucket,
      destinationKeyPrefix: 'cluster',
      prune: false,
    });
  }
}
