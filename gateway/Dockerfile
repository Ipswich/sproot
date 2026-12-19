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

FROM nginx:1.31.9-alpine-slim AS nginx-otel
ARG NGINX_OTEL_MODULE_VERSION=1.31.9.0.1.2-r1
# The OpenTelemetry module comes from nginx.org's repository, which the slim image does not list.
RUN set -eux; \
  apk add --no-cache openssl iproute2; \
  wget -q -O /etc/apk/keys/nginx_signing.rsa.pub https://nginx.org/keys/nginx_signing.rsa.pub; \
  echo "https://nginx.org/packages/mainline/alpine/v$(cut -d. -f1,2 /etc/alpine-release)/main" >> /etc/apk/repositories; \
  apk add --no-cache nginx-module-otel=${NGINX_OTEL_MODULE_VERSION}

FROM nginx-otel
COPY --from=build ./sproot/client/dist /usr/share/nginx/html
COPY --from=build ./sproot/docs/build /usr/share/nginx/html/docs
COPY --from=build ./sproot/gateway/config/nginx.conf /etc/nginx/nginx.conf
COPY --from=build ./sproot/gateway/config/default.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 --from=build ./sproot/gateway/scripts/docker-entrypoint.sh /docker-entrypoint.sh
COPY --chmod=755 --from=build ./sproot/gateway/scripts/write-telemetry-config.sh /write-telemetry-config.sh

# Release builds pass the version, which telemetry reports as service.version.
ARG SPROOT_VERSION=""
ENV SPROOT_VERSION=${SPROOT_VERSION}

EXPOSE 80
EXPOSE 443

ENTRYPOINT ["/docker-entrypoint.sh"]