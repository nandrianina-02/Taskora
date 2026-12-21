# syntax=docker/dockerfile:1.7
#
# Une seule image construit tout le dépôt ; les cibles ne diffèrent que par la
# commande lancée. Construire depuis la racine :
#   docker build -f infrastructure/docker/Dockerfile --target api -t taskora-api .
# Cibles : api, workers, web, migrate.

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl tini \
  && rm -rf /var/lib/apt/lists/*

# --- Construction ------------------------------------------------------------
FROM base AS build
COPY . .
RUN npm ci --no-audit --no-fund
RUN npm run build:backend
# Adresse publique du site : inscrite dans les pages au moment de la construction.
ARG NEXT_PUBLIC_WEB_URL=http://localhost:3000
ARG APP_ENV=production
# Next fige les réécritures /api/v1 au moment de la construction : l'adresse
# interne de l'API doit donc être connue ici, pas seulement au démarrage.
ARG API_INTERNAL_URL=http://api:4000
ENV NEXT_PUBLIC_WEB_URL=${NEXT_PUBLIC_WEB_URL} APP_ENV=${APP_ENV} API_INTERNAL_URL=${API_INTERNAL_URL}
# Les pages publiques interrogent l'API avec un délai court et se régénèrent
# ensuite : une API absente pendant la construction ne la fait pas échouer.
RUN npm run build:web

# --- Migrations : exécutées une fois avant chaque mise en service -------------
# Garde la CLI Prisma (dépendance de développement). Le chargement des données
# de référence suit : il n'ajoute que ce qui manque et ne modifie jamais un
# réglage fait depuis l'administration.
FROM build AS migrate
ENV NODE_ENV=production
CMD ["sh", "-c", "npm run db:deploy && npm run db:seed"]

# --- Exécution : dépendances de production seulement --------------------------
FROM build AS pruned
RUN npm prune --omit=dev --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production
# Client PostgreSQL pour la sauvegarde lancée par les workers (BACKUP_IN_WORKERS),
# là où aucune tâche système ne peut tourner. pg_dump refuse un serveur plus
# récent que lui : sa version suit celle de la base (18). Debian bookworm ne
# fournit que la 15, d'où le dépôt officiel de PostgreSQL.
RUN apt-get update \
  && apt-get install -y --no-install-recommends curl \
  && install -d /usr/share/postgresql-common/pgdg \
  && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client-18 \
  && apt-get purge -y curl \
  && apt-get autoremove -y \
  && rm -rf /var/lib/apt/lists/*
COPY --from=pruned --chown=node:node /app /app
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]

FROM runtime AS api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/api/dist/main.js"]

FROM runtime AS workers
# Toutes les files dans un processus ; pour monter en charge, lancer plutôt
# node workers/<nom>/dist/main.js par file (CDC 18.3).
CMD ["node", "workers/all.mjs"]

FROM runtime AS web
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:3000/fr').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"
CMD ["npm", "run", "start", "-w", "@taskora/web"]
