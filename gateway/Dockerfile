FROM node:26.15.0-bookworm-slim AS build

ENV DEBIAN_FRONTEND=noninteractive

RUN set -eux; \
  echo "Acquire::http::Pipeline-Depth 0;" > /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::http::No-Cache true;" >> /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::BrokenProxy true;" >> /etc/apt/apt.conf.d/99custom; \
  apt-get update; \
  apt-get install -y --no-install-recommends ca-certificates g++ git make python3; \
  rm -rf /var/lib/apt/lists/*

RUN npm install -g npm@12.2.3 && npm --version

# Copy project
COPY . /sproot
WORKDIR /sproot
ENV NODE_OPTIONS="--max-old-space-size=8192"
ARG VITE_VERSION
ARG VITE_API_SERVER_URL
RUN npm ci --workspace=common --workspace=client --workspace=docs \
  && npm run build:client \
  && npm run build:docs

FROM nginx:1.31.9-alpine-slim
RUN apk add --no-cache openssl iproute2
COPY --from=build ./sproot/client/dist /usr/share/nginx/html
COPY --from=build ./sproot/docs/build /usr/share/nginx/html/docs
COPY --from=build ./sproot/gateway/config/nginx.conf /etc/nginx/nginx.conf
COPY --from=build ./sproot/gateway/config/default.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 --from=build ./sproot/gateway/scripts/docker-entrypoint.sh /docker-entrypoint.sh

EXPOSE 80
EXPOSE 443

ENTRYPOINT ["/docker-entrypoint.sh"]