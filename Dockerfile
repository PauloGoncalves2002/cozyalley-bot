FROM node:22-bookworm-slim

WORKDIR /usr/src/bot

# Music needs ffmpeg, and yt-dlp needs Python and a JavaScript runtime for YouTube.
# Node is already here, so tell yt-dlp to use it.
RUN apt-get update && apt-get install -y --no-install-recommends python3 ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && echo "--js-runtimes node" > /etc/yt-dlp.conf

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

# Commit details for !version, passed by CI (see .github/workflows/docker.yml).
ARG GIT_COMMIT=""
ARG GIT_COMMIT_COUNT=""
ARG GIT_COMMIT_DATE=""
ENV GIT_COMMIT=$GIT_COMMIT GIT_COMMIT_COUNT=$GIT_COMMIT_COUNT GIT_COMMIT_DATE=$GIT_COMMIT_DATE

ENV NODE_ENV=production

# Database backups (see README). Mount a volume here, or they are lost when the container is recreated.
ENV BACKUP_DIR=/data/backups

# Web panel, only when WEB_PORT and WEB_PASSWORD are set (see README).
EXPOSE 3000

# Secrets (TOKEN, MONGO_URI, WEB_PASSWORD) are passed at runtime as environment variables.
CMD ["node", "index.js"]
