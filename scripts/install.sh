#!/usr/bin/env sh
# Install the HSC CLI (hsc) from GitHub Releases.
# Usage: curl -fsSL https://raw.githubusercontent.com/l3nnardwlg/hsc/main/scripts/install.sh | sh
set -eu

REPO="${HSC_REPO:-l3nnardwlg/hsc}"
INSTALL_DIR="${HSC_INSTALL_DIR:-/usr/local/bin}"
VERSION="${HSC_VERSION:-latest}"

OS=$(uname -s | tr '[:upper:]' '[:lower:]')
ARCH=$(uname -m)
case "$ARCH" in
  x86_64|amd64) ARCH="amd64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac

case "$OS" in
  linux|darwin) ;;
  *) echo "Unsupported OS: $OS (use scripts/install.ps1 on Windows)" >&2; exit 1 ;;
esac

if [ "$VERSION" = "latest" ]; then
  TAG=$(curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest" | grep '"tag_name":' | sed -E 's/.*"([^"]+)".*/\1/')
else
  TAG="$VERSION"
fi

VER="${TAG#v}"
ARCHIVE="hsc_${VER}_${OS}_${ARCH}.tar.gz"
URL="https://github.com/${REPO}/releases/download/${TAG}/${ARCHIVE}"

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Downloading ${URL}..."
curl -fsSL "$URL" -o "${TMP_DIR}/${ARCHIVE}"
tar -xzf "${TMP_DIR}/${ARCHIVE}" -C "$TMP_DIR"

if [ ! -w "$INSTALL_DIR" ]; then
  echo "Installing to ${INSTALL_DIR} (using sudo)..."
  sudo install -m 0755 "${TMP_DIR}/hsc" "${INSTALL_DIR}/hsc"
else
  install -m 0755 "${TMP_DIR}/hsc" "${INSTALL_DIR}/hsc"
fi

echo "Installed hsc to ${INSTALL_DIR}/hsc"
"${INSTALL_DIR}/hsc" version
