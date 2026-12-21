# syntax=docker/dockerfile:1.7
#
# Sauvegarde nocturne de la base sur Railway (CDC 27.2), lancée en tâche
# planifiée. Les sauvegardes de volume de Railway sont réservées à la formule
# Pro : sur Hobby, c'est scripts/backup.mjs qui fait le travail, comme sur un
# hôte Docker (infrastructure/deployment/backup.sh).
#
# Image séparée plutôt qu'une cible de infrastructure/docker/Dockerfile :
# Railway construit la dernière étape d'un Dockerfile, et le client PostgreSQL
# n'a rien à faire dans les images de l'API, des workers et du site.

FROM node:24-bookworm-slim
WORKDIR /app

# pg_dump refuse de sauvegarder un serveur plus récent que lui : la version du
# client suit celle du service Postgres de Railway (18). Debian bookworm ne
# fournit que la 15, d'où le dépôt officiel de PostgreSQL.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl \
  && install -d /usr/share/postgresql-common/pgdg \
  && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client-18 \
  && apt-get purge -y curl \
  && apt-get autoremove -y \
  && rm -rf /var/lib/apt/lists/*

# Seule dépendance du script. Même version que package-lock.json : à remonter
# avec elle.
RUN npm init -y > /dev/null \
  && npm install --no-audit --no-fund --omit=dev @aws-sdk/client-s3@3.1192.0

COPY scripts/backup.mjs scripts/pg-local.mjs scripts/

# Le fichier ne fait que transiter : il part vers le bucket puis le conteneur
# s'arrête. Il contient des données personnelles, d'où un dossier privé.
ENV NODE_ENV=production BACKUP_DIR=/tmp/taskora-backups
USER node
CMD ["node", "scripts/backup.mjs"]
