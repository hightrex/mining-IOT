#!/usr/bin/env bash
# =============================================================================
# Install & Enable Hardened Podman Management GUIs on Fedora Workstation
# - Cockpit + Cockpit-Podman bound strictly to 127.0.0.1:9090
# - Pods (native GTK4 desktop GUI via Flathub)
# - Rootless Podman API socket + systemd user lingering
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "[1/5] Installing Cockpit and Cockpit-Podman (sudo required)..."
sudo dnf install -y cockpit cockpit-podman

echo "[2/5] Enabling and hardening cockpit.socket to loopback-only (127.0.0.1:9090)..."
sudo systemctl enable --now cockpit.socket
"${SCRIPT_DIR}/harden-cockpit-loopback.sh"

echo "[3/5] Installing Pods GTK4 desktop client from Flathub..."
flatpak remote-add --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install -y flathub com.github.marhkb.Pods

echo "[4/5] Enabling rootless Podman socket and user lingering for ${USER}..."
systemctl --user enable --now podman.socket
loginctl enable-linger "${USER}"

echo "[5/5] Verifying setup..."
echo "  - Cockpit Web UI:  https://localhost:9090 (bound exclusively to 127.0.0.1:9090)"
echo "  - Pods Desktop:    flatpak run com.github.marhkb.Pods"
echo "  - Podman Socket:   $(systemctl --user is-active podman.socket) (/run/user/$(id -u)/podman/podman.sock)"
echo "  - User Lingering:  $(loginctl show-user "${USER}" -p Linger --value)"
