import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import { loadClusterConfig } from './config';

export interface AppStackProps extends cdk.StackProps {
  instanceType?: string;
  diskGiB?: number;
}

/**
 * Small, always-on host for the Node API and the built React client.
 * It lives in the Virtax VPC so the API can reach the control plane and
 * sandbox ports privately. CloudFront is the public HTTPS entry point;
 * port 80 is only open to CloudFront's managed prefix list.
 */
export class AppStack extends cdk.Stack {
  constructor(scope: cdk.App, id: string, props: AppStackProps = {}) {
    super(scope, id, props);

    const config = loadClusterConfig();
    const name = `${config.clusterName}-app`;
    const instanceType = props.instanceType ?? process.env.SCENELAB_APP_TYPE ?? 't3.small';
    const diskGiB = props.diskGiB ?? Number.parseInt(process.env.SCENELAB_APP_DISK_GIB ?? '40', 10);

    const vpc = ec2.Vpc.fromVpcAttributes(this, 'Vpc', {
      vpcId: cdk.Fn.importValue(`${config.clusterName}-one-vpc-id`),
      availabilityZones: [`${this.region}a`],
      publicSubnetIds: [cdk.Fn.importValue(`${config.clusterName}-one-public-subnet-id`)],
    });

    const appSecurityGroup = new ec2.SecurityGroup(this, 'SecurityGroup', {
      vpc,
      securityGroupName: `${name}-sg`,
      description: 'SceneLab app host: HTTP from CloudFront and operator admin only',
      allowAllOutbound: true,
    });

    for (const block of config.adminBlocks) {
      appSecurityGroup.addIngressRule(ec2.Peer.ipv4(block), ec2.Port.tcp(22), 'ssh from operator');
    }
    // CloudFront's global managed prefix list. The viewer talks HTTPS to
    // CloudFront; this host only ever receives plain HTTP on port 80.
    appSecurityGroup.addIngressRule(
      ec2.Peer.prefixList('pl-31a34658'),
      ec2.Port.tcp(80),
      'http from CloudFront',
    );

    const clusterSecurityGroup = ec2.SecurityGroup.fromSecurityGroupId(
      this,
      'ClusterSecurityGroup',
      cdk.Fn.importValue(`${config.clusterName}-one-security-group-id`),
      { allowAllOutbound: false },
    );
    clusterSecurityGroup.addIngressRule(appSecurityGroup, ec2.Port.tcp(7400), 'Virtax control API from app host');
    clusterSecurityGroup.addIngressRule(
      appSecurityGroup,
      ec2.Port.tcpRange(30000, 32767),
      'sandbox proxy ports from app host',
    );

    const role = new iam.Role(this, 'InstanceRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore'),
        iam.ManagedPolicy.fromAwsManagedPolicyName('CloudWatchAgentServerPolicy'),
      ],
    });
    const instanceProfile = new iam.InstanceProfile(this, 'InstanceProfile', { role });

    let keyName: string | undefined;
    if (config.sshPublicKey) {
      const keyPair = new ec2.CfnKeyPair(this, 'OperatorKey', {
        keyName: `${name}-operator`,
        publicKeyMaterial: config.sshPublicKey,
      });
      keyName = keyPair.ref;
    }

    const userData = ec2.UserData.forLinux();
    userData.addCommands(
      'set -euxo pipefail',
      'export DEBIAN_FRONTEND=noninteractive',
      'apt-get update',
      'apt-get install -y nginx git curl ca-certificates build-essential python3',
      'curl -fsSL https://deb.nodesource.com/setup_22.x | bash -',
      'apt-get install -y nodejs',
      'mkdir -p /opt/scenelab /var/lib/scenelab /var/www/scenelab',
      'chown -R ubuntu:ubuntu /opt/scenelab /var/lib/scenelab /var/www/scenelab',
      'systemctl enable nginx',
    );

    const launchTemplate = new ec2.CfnLaunchTemplate(this, 'LaunchTemplate', {
      launchTemplateName: `${name}-lt`,
      launchTemplateData: {
        imageId: config.ubuntuAmi,
        instanceType,
        keyName,
        iamInstanceProfile: { arn: instanceProfile.instanceProfileArn },
        userData: cdk.Fn.base64(userData.render()),
        networkInterfaces: [
          {
            deviceIndex: 0,
            associatePublicIpAddress: false,
            subnetId: vpc.publicSubnets[0].subnetId,
            groups: [appSecurityGroup.securityGroupId],
            deleteOnTermination: true,
          },
        ],
        blockDeviceMappings: [
          {
            deviceName: '/dev/sda1',
            ebs: {
              volumeSize: diskGiB,
              volumeType: 'gp3',
              deleteOnTermination: false,
              encrypted: true,
            },
          },
        ],
        metadataOptions: { httpTokens: 'required' },
        tagSpecifications: [
          {
            resourceType: 'instance',
            tags: [{ key: 'Name', value: `${name}-host` }],
          },
        ],
      },
    });

    const host = new ec2.CfnInstance(this, 'Host', {
      launchTemplate: {
        launchTemplateId: launchTemplate.ref,
        version: launchTemplate.attrLatestVersionNumber,
      },
    });

    const eip = new ec2.CfnEIP(this, 'Eip', { domain: 'vpc', tags: [{ key: 'Name', value: `${name}-eip` }] });
    new ec2.CfnEIPAssociation(this, 'EipAssociation', {
      allocationId: eip.attrAllocationId,
      instanceId: host.ref,
    });

    new cdk.CfnOutput(this, 'HostPublicIp', { value: eip.ref, description: 'CloudFront origin IP' });
    new cdk.CfnOutput(this, 'HostPrivateIp', { value: host.attrPrivateIp, description: 'App host private IP' });
    new cdk.CfnOutput(this, 'InstanceId', { value: host.ref });
    new cdk.CfnOutput(this, 'SecurityGroupId', { value: appSecurityGroup.securityGroupId });
    new cdk.CfnOutput(this, 'InstanceType', { value: instanceType });
  }
}
