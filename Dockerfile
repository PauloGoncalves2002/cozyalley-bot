# discord.js v12 / @discordjs/opus 0.9 do not work reliably on the newest Node,
# so pin a known-good LTS instead of node:latest.
FROM node:18-bookworm

WORKDIR /usr/src/bot

# Install dependencies first (cached layer). Build tools for @discordjs/opus
# are already present in the full node image.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production

# Secrets (TOKEN, MONGO_URI) are passed at runtime as environment variables,
# never baked into the image.
CMD ["node", "index.js"]
