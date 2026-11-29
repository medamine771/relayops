FROM node:24.16.0-alpine
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION} HOST=0.0.0.0 PORT=8080 NODE_ENV=production
WORKDIR /app
COPY --chown=node:node src/ ./src/
USER node
EXPOSE 8080
CMD ["node", "src/server.mjs"]
