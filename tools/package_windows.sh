#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${ROOT_DIR}/dist/windows"

echo "[1/4] Baking shared HDR, 2-texture PBR, and .glb assets..."
python3 "${ROOT_DIR}/tools/forge/build_shared_pbr.py"

echo "[2/4] Cross-compiling sonora.exe (x86_64-pc-windows-gnu release)..."
cargo build --release -p sonora-app --target x86_64-pc-windows-gnu --manifest-path "${ROOT_DIR}/Cargo.toml"

echo "[3/4] Staging Windows 11 distribution bundle..."
rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}/assets"
cp "${ROOT_DIR}/target/x86_64-pc-windows-gnu/release/sonora-app.exe" "${OUT_DIR}/sonora.exe"
cp -R "${ROOT_DIR}/assets/." "${OUT_DIR}/assets/"

if command -v makensis >/dev/null 2>&1; then
  echo "[4/4] Building NSIS Windows 11 installer..."
  makensis -DAPP_DIR="${OUT_DIR}" -DOUT_FILE="${ROOT_DIR}/dist/Sonora-Native-Setup-x64.exe" "${ROOT_DIR}/tools/installer.nsi"
else
  echo "[4/4] makensis not installed; staged portable bundle at ${OUT_DIR}/sonora.exe"
fi
