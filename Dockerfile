# The redesigned frontend on the original relay, as one container. The relay
# comes from the pinned `backend/` submodule, unmodified; only dist/ is ours.
# Build with submodules checked out: `git submodule update --init` first.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY astro.config.mjs tsconfig.json ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY backend/server ./server
COPY backend/scripts/recovery-code.js ./scripts/recovery-code.js
COPY --from=build /app/dist ./dist
RUN mkdir -p /app/data /app/uploads
EXPOSE 4332
CMD ["node", "server/index.js"]
