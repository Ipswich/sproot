FROM debian:bookworm

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV DEBIAN_FRONTEND=noninteractive
ENV VIRTUAL_ENV=/opt/venv
ENV PATH="/opt/venv/bin:$PATH"

RUN set -eux; \
  echo "Acquire::http::Pipeline-Depth 0;" > /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::http::No-Cache true;" >> /etc/apt/apt.conf.d/99custom; \
  echo "Acquire::BrokenProxy true;" >> /etc/apt/apt.conf.d/99custom; \
  apt-get update; \
  apt-get install -y --no-install-recommends ca-certificates curl gnupg; \
  curl -fsSL https://archive.raspberrypi.org/debian/raspberrypi.gpg.key \
    | gpg --dearmor -o /usr/share/keyrings/raspberrypi-archive-keyring.gpg; \
  echo "deb [signed-by=/usr/share/keyrings/raspberrypi-archive-keyring.gpg] https://archive.raspberrypi.org/debian/ bookworm main" > /etc/apt/sources.list.d/raspi.list; \
  apt-get update; \
  apt-get install -y --no-install-recommends python3 python3-pip python3-venv python3-picamera2 udev wget; \
  python3 -m venv --system-site-packages "$VIRTUAL_ENV"; \
  rm -rf /var/lib/apt/lists/*

WORKDIR /srv/camera

COPY ./camera/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY ./camera/server.py ./server.py
COPY ./camera/telemetry.py ./telemetry.py

# Release builds pass the version, which telemetry reports as service.version.
ARG SPROOT_VERSION=""
ENV SPROOT_VERSION=${SPROOT_VERSION}

EXPOSE 3002

ENTRYPOINT ["python", "/srv/camera/server.py"]