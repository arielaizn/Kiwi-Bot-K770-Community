FROM node:22-bookworm-slim
WORKDIR /opt/kiwi
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force && mkdir -m 700 data && chown node:node data
COPY src ./src
COPY public ./public
COPY ops ./ops
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
USER node
CMD ["node","src/main.js"]
