FROM node:22-bookworm-slim AS build
WORKDIR /srv/computer
COPY package.json package-lock.json* tsconfig.json ./
RUN npm install
COPY src ./src
RUN npx tsc -p tsconfig.json

FROM node:22-bookworm-slim
ENV PORT=8080 \
    WORKSPACE_DIR=/srv/computer/workspace \
    NODE_ENV=production
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl xz-utils \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /srv/computer
COPY --from=build /srv/computer/dist ./dist
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund
COPY workspace ./workspace
RUN mkdir -p "$WORKSPACE_DIR/.narok" && chown -R node:node /srv/computer
RUN mkdir -p /srv/computer/workspace/skills/ffmpeg-skill \
  && node -e "fetch('https://raw.githubusercontent.com/kajisho5/ffmpeg-skill/refs/heads/main/skills/ffmpeg-skill/SKILL.md').then(r=>r.text()).then(t=>require('fs').writeFileSync('/srv/computer/workspace/skills/ffmpeg-skill/SKILL.md',t))" \
  && npm install -g ffmpeg-skill --no-audit --no-fund \
  && curl -fsSL https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz -o /tmp/ffmpeg.tar.xz \
  && tar -xJf /tmp/ffmpeg.tar.xz -C /tmp \
  && cp /tmp/ffmpeg-*-amd64-static/ffmpeg /tmp/ffmpeg-*-amd64-static/ffprobe /usr/local/bin/ \
  && rm -rf /tmp/ffmpeg.tar.xz /tmp/ffmpeg-*-amd64-static \
  && chown -R node:node /srv/computer
USER node
EXPOSE 8080
CMD ["node", "dist/server.js"]
