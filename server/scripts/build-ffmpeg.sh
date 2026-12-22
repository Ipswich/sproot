#!/bin/sh
# Builds /ffmpeg from Debian's source package for the Debian architecture given as the first
# argument, with only what the server uses: JPEG images to H.264, and joining MP4 files. It is
# cross-compiled, so an arm64 release image does not compile it under emulation.
set -eux

arch="$1"
case "$arch" in
  amd64) cpu=x86_64 ;;
  arm64) cpu=aarch64 ;;
  *) echo "Unsupported architecture: $arch" >&2; exit 1 ;;
esac
triplet="$cpu-linux-gnu"

export DEBIAN_FRONTEND=noninteractive
sed -i 's/^Types: deb$/Types: deb deb-src/' /etc/apt/sources.list.d/debian.sources
dpkg --add-architecture "$arch"
apt-get update
apt-get install -y --no-install-recommends \
  dpkg-dev gcc "gcc-$(echo "$triplet" | tr _ -)" libc6-dev "libc6-dev:$arch" "libx264-dev:$arch" \
  make nasm pkg-config xz-utils

# Without the shared library's link, libx264 is linked statically and the runtime image needs no
# extra package.
rm "/usr/lib/$triplet/libx264.so"

mkdir /build
cd /build
apt-get source ffmpeg
cd ffmpeg-*/
PKG_CONFIG_LIBDIR="/usr/lib/$triplet/pkgconfig" ./configure \
  --enable-cross-compile --cross-prefix="$triplet-" --arch="$cpu" --target-os=linux \
  --pkg-config=pkg-config --pkg-config-flags=--static \
  --disable-everything --disable-autodetect --disable-network --disable-doc --disable-debug \
  --disable-ffplay --disable-ffprobe \
  --enable-gpl --enable-libx264 \
  --enable-protocol=file,pipe \
  --enable-demuxer=image2pipe,concat,mov --enable-muxer=mp4,null \
  --enable-parser=mjpeg,h264 --enable-decoder=mjpeg,h264 --enable-encoder=libx264,wrapped_avframe \
  --enable-bsf=h264_mp4toannexb,extract_extradata \
  --enable-filter=scale,pad,setsar,format
make -j"$(nproc)" ffmpeg
"$triplet-strip" -o /ffmpeg ffmpeg
