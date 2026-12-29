# The live app: Node.js server + static page.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json server.ts ./
COPY server ./server
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY static ./static
USER node
# Cloud Run sets $PORT (usually 8080).
ENV PORT=8080
CMD ["node", "dist/server.js"]
