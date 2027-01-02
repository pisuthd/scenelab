#!/usr/bin/env bash
set -euo pipefail

# Idempotent setup for the SceneLab app host.
# Run as the ubuntu user after copying the repo to /opt/scenelab.

export DEBIAN_FRONTEND=noninteractive

sudo apt-get update
sudo apt-get install -y nginx git curl ca-certificates build-essential python3

if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

sudo mkdir -p /opt/scenelab /var/lib/scenelab /var/www/scenelab
sudo chown -R ubuntu:ubuntu /opt/scenelab /var/lib/scenelab /var/www/scenelab

if [ ! -f /etc/scenelab.env ]; then
  echo "missing /etc/scenelab.env; copy deploy/env.example there and fill it in" >&2
  exit 1
fi
sudo chmod 600 /etc/scenelab.env

sudo cp /opt/scenelab/deploy/nginx/scenelab.conf /etc/nginx/sites-available/scenelab
sudo ln -sf /etc/nginx/sites-available/scenelab /etc/nginx/sites-enabled/scenelab
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl enable nginx
sudo systemctl restart nginx

sudo cp /opt/scenelab/deploy/systemd/scenelab.service /etc/systemd/system/scenelab.service
sudo systemctl daemon-reload
sudo systemctl enable scenelab
sudo systemctl restart scenelab
sudo systemctl --no-pager --lines=20 status scenelab || true
