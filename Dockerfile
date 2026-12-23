# Faheen super admin portal (Google Cloud Run). Build from the repo root: gcloud run deploy faheen-admin --source .
FROM node:22-slim
WORKDIR /app
COPY server/firebase-token.js server/package.json ./server/
COPY admin/package.json admin/package-lock.json ./admin/
RUN cd admin && npm ci --omit=dev
COPY admin/server.js ./admin/
COPY admin/public ./admin/public
ENV NODE_ENV=production
WORKDIR /app/admin
CMD ["node", "server.js"]
