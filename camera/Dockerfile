FROM debian:13.8

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV DEBIAN_FRONTEND=noninteractive
ENV VIRTUAL_ENV=/opt/venv
ENV PATH="/opt/venv/bin:$PATH"

ARG RASPBERRYPI_KEYRING_DEB=raspberrypi-archive-keyring_2025.1+rpt1_all.deb
ARG RASPBERRYPI_KEYRING_SHA256=2e727149d7acb8cc7f604e66d0049161039c8aa1eaf1175e54f9e69d963d60e4

# The key at archive.raspberrypi.org/debian/raspberrypi.gpg.key is bound with a SHA-1 signature, which
# trixie's apt rejects. The keyring package carries a key apt accepts.
RUN set -eux; \
  echo "Acquire::http::Pipeline-Depth 0;" > /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::http::No-Cache true;" >> /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::BrokenProxy true;" >> /etc/apt/apt.conf.d/99custom; \
  apt-get update; \
  apt-get install -y --no-install-recommends ca-certificates curl; \
  curl -fsSL -o "/tmp/${RASPBERRYPI_KEYRING_DEB}" \
    "https://archive.raspberrypi.org/debian/pool/main/r/raspberrypi-archive-keyring/${RASPBERRYPI_KEYRING_DEB}"; \
  echo "${RASPBERRYPI_KEYRING_SHA256}  /tmp/${RASPBERRYPI_KEYRING_DEB}" | sha256sum -c -; \
  dpkg -i "/tmp/${RASPBERRYPI_KEYRING_DEB}"; \
  rm "/tmp/${RASPBERRYPI_KEYRING_DEB}"; \
  echo "deb [signed-by=/usr/share/keyrings/raspberrypi-archive-keyring.gpg] https://archive.raspberrypi.org/debian/ trixie main" > /etc/apt/sources.list.d/raspi.list; \
  apt-get update; \
  apt-get install -y --no-install-recommends python3 python3-pip python3-venv python3-picamera2 udev wget; \
  python3 -m venv --system-site-packages "$VIRTUAL_ENV"; \
  rm -rf /var/lib/apt/lists/*

WORKDIR /srv/camera

COPY ./camera/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY ./camera/interservice_auth.py ./interservice_auth.py
COPY ./camera/server.py ./server.py
COPY ./camera/telemetry.py ./telemetry.py
COPY ./camera/camera_metrics.py ./camera_metrics.py

# Release builds pass the version, which telemetry reports as service.version.
ARG SPROOT_VERSION=""
ENV SPROOT_VERSION=${SPROOT_VERSION}

EXPOSE 3002

ENTRYPOINT ["python", "/srv/camera/server.py"]