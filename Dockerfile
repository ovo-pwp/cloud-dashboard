FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_DEBT_ACCOUNT
ARG VITE_WIDGETS_ACCOUNT
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-openpyxl ca-certificates postgresql-client tzdata && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p data/exports config backups && chown -R node:node data config backups
COPY --from=build /app/dist ./dist
COPY --chown=node:node server ./server
COPY --chown=node:node scripts/kdocs_pull.py ./scripts/kdocs_pull.py
COPY sync.js ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 TZ=Asia/Shanghai PYTHON_PATH=python3
USER node
EXPOSE 3000
CMD ["node","server/index.js"]
