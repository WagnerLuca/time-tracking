#!/usr/bin/env bash
# Gets everything the emulator needs and builds the firmware for it. Run again after changing the firmware:
# what is already there is kept, and only changed files are compiled.
#
#   emulator/setup.sh                      first run: about 3 GB of downloads and disk, 10 to 20 minutes
#   emulator/setup.sh --libs-without-root  Debian/Ubuntu without sudo: puts QEMU's libraries into the folder
set -euo pipefail

ESPHOME_VERSION=2026.12.2
QEMU_RELEASE=esp-develop-9.2.2-20261109
case "$(uname -m)" in
  x86_64) QEMU_ARCH=x86_64-linux-gnu QEMU_SHA=fbc3bffa9fa71192847969a627a584aabe2e86d85bed4902a096ff06c2b8a815 ;;
  aarch64) QEMU_ARCH=aarch64-linux-gnu QEMU_SHA=dad4a8f44b5649b1f110963d479a77edb0ad2484cde79403e3a19c50efdd5281 ;;
  *) echo "No QEMU build for $(uname -m)" >&2; exit 1 ;;
esac
LIBRARIES="libgcrypt20 libglib2.0-0 libpixman-1-0 libsdl2-2.0-0 libslirp0"

here=$(cd "$(dirname "$0")" && pwd)
home=${WL_EMULATOR_HOME:-$HOME/.local/share/wl-terminal-emulator}
mkdir -p "$home/build" "$home/tmp"
export TMPDIR="$home/tmp"
export LD_LIBRARY_PATH="$home/libs:$home/libs/pulseaudio${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

if [ ! -x "$home/qemu/bin/qemu-system-xtensa" ]; then
  echo "== QEMU $QEMU_RELEASE"
  archive="$home/tmp/qemu.tar.xz"
  name="qemu-xtensa-softmmu-${QEMU_RELEASE//-/_}-$QEMU_ARCH.tar.xz"
  curl -fL -o "$archive" "https://github.com/espressif/qemu/releases/download/$QEMU_RELEASE/$name"
  echo "$QEMU_SHA  $archive" | sha256sum -c -
  tar -xJf "$archive" -C "$home"
  rm "$archive"
fi

if [ "${1:-}" = "--libs-without-root" ] && [ ! -d "$home/libs" ]; then
  echo "== Libraries"
  packages=$(mktemp -d)
  # Only what the system does not have; names differ between releases (libglib2.0-0t64)
  wanted=$(apt-cache depends --recurse --no-{recommends,suggests,conflicts,breaks,replaces,enhances} $LIBRARIES |
    grep -E '^[a-z0-9]' | sort -u)
  for package in $wanted; do
    if ! dpkg -s "$package" >/dev/null 2>&1 && apt-cache show "$package" >/dev/null 2>&1; then
      (cd "$packages" && apt-get download "$package" >/dev/null) || echo "skipped $package"
    fi
  done
  for deb in "$packages"/*.deb; do dpkg -x "$deb" "$packages/root"; done
  mkdir -p "$home/libs"
  cp -a "$packages"/root/usr/lib/*-linux-gnu/. "$home/libs/"
  rm -r "${packages:?}"
fi
if ! "$home/qemu/bin/qemu-system-xtensa" --version >/dev/null 2>&1; then
  echo "QEMU needs libraries: sudo apt-get install $LIBRARIES" >&2
  echo "or run this again with --libs-without-root" >&2
  exit 1
fi

if [ "$("$home/venv/bin/esphome" version 2>/dev/null || true)" != "Version: $ESPHOME_VERSION" ]; then
  echo "== ESPHome $ESPHOME_VERSION"
  python3 -m venv "$home/venv"
  "$home/venv/bin/pip" install --quiet "esphome==$ESPHOME_VERSION"
fi

echo "== Firmware (log: $home/build.log)"
export ESPHOME_DATA_DIR="$home/build"
if ! "$home/venv/bin/esphome" compile "$here/emulator.yaml" >"$home/build.log" 2>&1; then
  grep -aE 'error|ERROR|FAILED' "$home/build.log" | head -20 >&2
  exit 1
fi
cp "$ESPHOME_DATA_DIR/build/wl-terminal-emulator/build/firmware.factory.bin" "$home/firmware.bin"
echo "Done. Start: python3 $here/run.py"
