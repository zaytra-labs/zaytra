FROM node:22-bookworm-slim
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app/documentation
COPY documentation/package.json documentation/package-lock.json ./
RUN npm ci
COPY documentation/ ./
COPY infra/federation/supergraph-admin.graphql /app/infra/federation/supergraph-admin.graphql
RUN npm run build && chown -R node:node /app
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["npm", "run", "start", "--", "--hostname", "0.0.0.0", "--port", "3000"]
