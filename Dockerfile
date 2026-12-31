# EmmanFlix — imagem para hospedagem em container (Render, VPS, etc.)
FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=10000 \
    STREAM_BUFFER_MB=32

WORKDIR /app

# python3/make/g++ garantem o build de dependências nativas opcionais do WebTorrent (utp-native).
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY config.json server.js stream-engine.js translate.js ./
COPY public ./public

EXPOSE 10000

CMD ["node", "server.js"]
