# Multi-stage Dockerfile for local verification & CI ONLY.
# Production deployment on cPanel remains a single Node.js 18.20.8 app (deploy/touros_backend.zip).

# ── Stage 1: Build Frontend SPA (React + Vite + bundled Leaflet) ────────────
FROM node:18-slim AS frontend-builder

WORKDIR /src/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ── Stage 2: Runtime (Single Node.js 18 App, non-root user) ─────────────────
FROM node:18-slim AS runtime

ENV NODE_ENV=production
ENV PORT=4000
ENV NOTIFY_MODE=dry_run
ENV ENABLE_AUTO_UNMASK=false

WORKDIR /app/backend

# Install ONLY production backend dependencies
COPY backend/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy backend application source (allowlist — no tests, no .env, no real uploads)
COPY backend/app.js backend/server.js ./
COPY backend/src/ ./src/
COPY backend/scripts/ ./scripts/
RUN mkdir -p ./uploads/bills

# Copy database schema, idempotent migrations, and anonymized demo seed
# (kept at /app/database so scripts/seed-matxanh-demo.js resolves ../database correctly)
COPY database/schema.sql /app/database/schema.sql
COPY database/seed_matxanh_demo.sql /app/database/seed_matxanh_demo.sql
COPY database/migrations/ /app/database/migrations/

# Copy compiled frontend SPA into backend/public
COPY --from=frontend-builder /src/frontend/dist/ ./public/

# Ensure runtime directories are owned by non-root user `node`
RUN chown -R node:node /app
USER node

EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "require('http').get('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"]

CMD ["node", "server.js"]
