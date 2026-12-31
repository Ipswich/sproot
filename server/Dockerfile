# Runs on the build machine's architecture and compiles for the image's.
FROM --platform=$BUILDPLATFORM debian:trixie-slim AS ffmpeg
ARG TARGETARCH
COPY server/scripts/build-ffmpeg.sh /build-ffmpeg.sh
RUN sh /build-ffmpeg.sh "$TARGETARCH"

FROM node:26.15.1-trixie-slim AS build

ENV DEBIAN_FRONTEND=noninteractive

RUN set -eux; \
  echo "Acquire::http::Pipeline-Depth 0;" > /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::http::No-Cache true;" >> /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::BrokenProxy true;" >> /etc/apt/apt.conf.d/99custom; \
  apt-get update; \
  apt-get install -y --no-install-recommends ca-certificates g++ git make python3; \
  rm -rf /var/lib/apt/lists/*

RUN npm install -g npm@12.2.3 && npm --version

COPY . /sproot
WORKDIR /sproot
RUN npm ci --workspace=common --workspace=server \
  && npm run build:server \
  && rm -rf /sproot/node_modules \
  && npm ci --workspace=common --workspace=server --omit=dev

FROM node:26.15.1-trixie-slim

COPY --from=build /sproot/node_modules /sproot/node_modules
COPY --from=build /sproot/common/package.json /sproot/common/package.json
COPY --from=build /sproot/common/dist /sproot/common/dist
COPY --from=build /sproot/server/dist /sproot/server/dist
COPY --from=build /sproot/server/static /sproot/server/static
COPY --from=build /sproot/api_spec/dist /sproot/api_spec/dist
COPY --from=ffmpeg /ffmpeg /usr/local/bin/ffmpeg

ENV DEBIAN_FRONTEND=noninteractive
RUN set -eux; \
  echo "Acquire::http::Pipeline-Depth 0;" > /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::http::No-Cache true;" >> /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::BrokenProxy true;" >> /etc/apt/apt.conf.d/99custom; \
  apt-get update; \
  apt-get install -y --no-install-recommends ca-certificates curl gnupg wget; \
  install -d /usr/share/postgresql-common/pgdg; \
  wget --quiet -O /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc; \
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt trixie-pgdg main" > /etc/apt/sources.list.d/pgdg.list; \
  apt-get update; \
  apt-get install -y --no-install-recommends postgresql-client-18; \
  rm -rf /var/lib/apt/lists/*

# The server finds files such as ../api_spec relative to the folder it is started from.
WORKDIR /sproot/server

# Release builds pass the version, which telemetry reports as service.version.
ARG SPROOT_VERSION=""
ENV SPROOT_VERSION=${SPROOT_VERSION}

EXPOSE 3000
ENTRYPOINT ["node", "./dist/index.js"]