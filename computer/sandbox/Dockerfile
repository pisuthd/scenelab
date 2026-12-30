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
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /srv/computer
COPY --from=build /srv/computer/dist ./dist
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund
COPY workspace ./workspace
RUN mkdir -p "$WORKSPACE_DIR/.narok" && chown -R node:node /srv/computer
USER node
EXPOSE 8080
CMD ["node", "dist/server.js"]
