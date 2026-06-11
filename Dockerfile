# ── Stage 1: dependencies ─────────────────────────────────────────────────────
FROM node:20-alpine AS deps

WORKDIR /app

COPY package*.json ./
# Generate lockfile kalau belum ada, lalu install production deps
RUN npm install --omit=dev && npm cache clean --force


# ── Stage 2: production image ─────────────────────────────────────────────────
FROM node:20-alpine AS runner

# Security: jalankan sebagai non-root user
RUN addgroup -S notif && adduser -S notif -G notif

WORKDIR /app

# Copy deps dari stage 1
COPY --from=deps /app/node_modules ./node_modules

# Copy source
COPY src ./src
COPY package.json ./

# Ownership ke non-root user
RUN chown -R notif:notif /app

USER notif

# Default: jalankan API server
# Worker override via docker-compose command
CMD ["node", "src/server.js"]

EXPOSE 3000

# Health check — Docker akan restart container kalau endpoint ini gagal
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health | grep -q '"status":"ok"' || exit 1