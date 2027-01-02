import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { loadClusterConfig } from './config';

export interface OneServerStackProps extends cdk.StackProps {
  instanceType?: string;
}

/**
 * A single EC2 host that runs all three virtax nodes (control + worker +
 * ingress). Cheapest always-on shape: no VPC peering, one pool file, one EIP.
 */
export class OneServerStack extends cdk.Stack {
  constructor(scope: cdk.App, id: string, props: OneServerStackProps = {}) {
    super(scope, id, props);

    const config = loadClusterConfig();
    const name = `${config.clusterName}-one`;
    const instanceType = props.instanceType ?? process.env.SCENELAB_ONE_TYPE ?? 'c7i.large';

    const vpc = new ec2.Vpc(this, 'Vpc', {
      ipAddresses: ec2.IpAddresses.cidr(config.vpcCidr),
      maxAzs: 1,
      natGateways: 0,
      subnetConfiguration: [{ name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 }],
    });
    const subnet = vpc.publicSubnets[0];
    (subnet.node.defaultChild as ec2.CfnSubnet).mapPublicIpOnLaunch = false;

    const securityGroup = new ec2.SecurityGroup(this, 'SecurityGroup', {
      vpc,
      securityGroupName: `${name}-sg`,
      description: 'one-server virtax: api, hosts and public ports',
    });
    for (const block of config.adminBlocks) {
      securityGroup.addIngressRule(ec2.Peer.ipv4(block), ec2.Port.tcp(22), 'ssh from operator');
      securityGroup.addIngressRule(ec2.Peer.ipv4(block), ec2.Port.tcp(7400), 'virtax api from operator');
    }
    securityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), 'http hosts');
    securityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'https hosts');
    // Sandbox ports are reached through the server proxies, never the open internet:
    // the host itself (self) plus the operator's admin blocks.
    securityGroup.addIngressRule(securityGroup, ec2.Port.tcpRange(30000, 32767), 'sandbox ports from control host');
    securityGroup.addIngressRule(securityGroup, ec2.Port.udpRange(30000, 32767), 'sandbox ports from control host');
    for (const block of config.adminBlocks) {
      securityGroup.addIngressRule(ec2.Peer.ipv4(block), ec2.Port.tcpRange(30000, 32767), 'sandbox ports from operator');
      securityGroup.addIngressRule(ec2.Peer.ipv4(block), ec2.Port.udpRange(30000, 32767), 'sandbox ports from operator');
    }

    let keyName: string | undefined;
    if (config.sshPublicKey) {
      const keyPair = new ec2.CfnKeyPair(this, 'OperatorKey', {
        keyName: `${name}-operator`,
        publicKeyMaterial: config.sshPublicKey,
      });
      keyName = keyPair.ref;
    }

    const launchTemplate = new ec2.CfnLaunchTemplate(this, 'LaunchTemplate', {
      launchTemplateName: `${name}-lt`,
      launchTemplateData: {
        imageId: config.ubuntuAmi,
        instanceType,
        keyName,
        networkInterfaces: [
          {
            deviceIndex: 0,
            associatePublicIpAddress: false,
            subnetId: subnet.subnetId,
            groups: [securityGroup.securityGroupId],
            deleteOnTermination: true,
          },
        ],
        blockDeviceMappings: [
          {
            deviceName: '/dev/sda1',
            ebs: {
              volumeSize: 120,
              volumeType: 'gp3',
              deleteOnTermination: true,
              encrypted: true,
            },
          },
        ],
        metadataOptions: { httpTokens: 'required' },
        cpuOptions: { nestedVirtualization: 'enabled' },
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
    new ec2.CfnEIPAssociation(this, 'EipAssociation', { allocationId: eip.attrAllocationId, instanceId: host.ref });

    new cdk.CfnOutput(this, 'HostPublicIp', { value: eip.ref, description: 'EIP (ssh + API + public ports)' });
    new cdk.CfnOutput(this, 'HostPrivateIp', { value: host.attrPrivateIp, description: 'card address for cluster.toml' });
    new cdk.CfnOutput(this, 'InstanceId', { value: host.ref });
    new cdk.CfnOutput(this, 'KeyPairName', { value: keyName ?? '' });
    new cdk.CfnOutput(this, 'InstanceType', { value: instanceType });
    new cdk.CfnOutput(this, 'VpcId', {
      value: vpc.vpcId,
      exportName: `${name}-vpc-id`,
      description: 'VPC shared with the app host',
    });
    new cdk.CfnOutput(this, 'PublicSubnetId', {
      value: subnet.subnetId,
      exportName: `${name}-public-subnet-id`,
      description: 'Public subnet shared with the app host',
    });
    new cdk.CfnOutput(this, 'SecurityGroupId', {
      value: securityGroup.securityGroupId,
      exportName: `${name}-security-group-id`,
      description: 'Virtax host security group',
    });
  }
}
