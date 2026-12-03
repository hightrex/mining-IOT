#!/usr/bin/env bash
# =============================================================================
# Harden Cockpit Web Console to Loopback-Only (127.0.0.1:9090)
# - Overrides cockpit.socket ListenStream to 127.0.0.1:9090
# - Applies /etc/cockpit/cockpit.conf (15m idle timeout, disables LoginTo scan)
# - Removes 'cockpit' service from firewalld if enabled
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [[ "${EUID}" -ne 0 ]]; then
  exec sudo "$0" "$@"
fi

echo "[1/4] Installing /etc/systemd/system/cockpit.socket.d/listen-localhost.conf..."
install -d -m 0755 /etc/systemd/system/cockpit.socket.d
install -m 0644 "${ROOT_DIR}/cockpit/listen-localhost.conf" \
                /etc/systemd/system/cockpit.socket.d/listen-localhost.conf

echo "[2/4] Installing hardened /etc/cockpit/cockpit.conf..."
install -d -m 0755 /etc/cockpit
install -m 0644 "${ROOT_DIR}/cockpit/cockpit.conf" /etc/cockpit/cockpit.conf

echo "[3/4] Removing external 'cockpit' service from firewalld (if present)..."
if systemctl is-active --quiet firewalld; then
  firewall-cmd --remove-service=cockpit >/dev/null 2>&1 || true
  firewall-cmd --permanent --remove-service=cockpit >/dev/null 2>&1 || true
fi

echo "[4/4] Reloading systemd and restarting cockpit.socket on 127.0.0.1:9090..."
systemctl daemon-reload
systemctl stop cockpit.service >/dev/null 2>&1 || true
systemctl restart cockpit.socket

echo ""
echo "Cockpit hardened successfully:"
ss -tlnp sport = :9090
