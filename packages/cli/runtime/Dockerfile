FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile
FROM node:22-bookworm-slim
# curl serves HTTP healthchecks of hosting platforms (for example Coolify). Platforms that probe
# from outside (Kubernetes httpGet) or with node do not need it: --build-arg INSTALL_CURL=false.
ARG INSTALL_CURL=true
RUN if [ "$INSTALL_CURL" = "true" ]; then \
      apt-get update \
      && apt-get install -y --no-install-recommends curl \
      && rm -rf /var/lib/apt/lists/*; \
    fi
WORKDIR /app
ARG PORTAL_CONFIG=portal.config.json
ENV CSP_CONFIG_PATH=$PORTAL_CONFIG
COPY --chown=node:node . .
COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
USER node
EXPOSE 3001
CMD ["node", "--import", "@kieksme/csp-core/tracing-register", "dist-api/server.js"]
