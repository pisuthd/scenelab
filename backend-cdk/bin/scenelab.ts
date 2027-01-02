#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import { ScenelabStack } from '../lib/scenelab-stack';
import { OneServerStack } from '../lib/one-server-stack';
import { AppStack } from '../lib/app-stack';

// Minimal .env loader (deploy-time config only, never committed).
// backend-cdk/.env holds the SCENELAB_* settings.
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2];
    }
  }
}

const app = new cdk.App();

new ScenelabStack(app, 'ScenelabStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'ap-southeast-1',
  },
});

new OneServerStack(app, 'ScenelabOneServer', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'ap-southeast-1',
  },
  instanceType: process.env.SCENELAB_ONE_TYPE ?? undefined,
});

new AppStack(app, 'ScenelabApp', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'ap-southeast-1',
  },
  instanceType: process.env.SCENELAB_APP_TYPE ?? undefined,
});
