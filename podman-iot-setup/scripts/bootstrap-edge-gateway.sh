#!/usr/bin/env bash
# =============================================================================
# Bootstrap Hardened Headless Fedora IoT / Fedora Server Edge Gateway
# Deploys rootless Podman socket, lingering, auto-updates, loopback-only
# Cockpit-Podman, and the authenticated/ACL-enforced Mosquitto MQTT Quadlet.
#
# Usage:
#   ./scripts/bootstrap-edge-gateway.sh [--bind-ip 127.0.0.1] [--port 1883] [--skip-packages]
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

MQTT_BIND_IP="127.0.0.1"
MQTT_HOST_PORT="1883"
SKIP_PACKAGES="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bind-ip)
      MQTT_BIND_IP="$2"
      shift 2
      ;;
    --port)
      MQTT_HOST_PORT="$2"
      shift 2
      ;;
    --skip-packages)
      SKIP_PACKAGES="true"
      shift
      ;;
    *)
      echo "Unknown argument: $1" >&2
      echo "Usage: $0 [--bind-ip <ip>] [--port <host-port>] [--skip-packages]" >&2
      exit 1
      ;;
  esac
done

if [[ "${SKIP_PACKAGES}" == "false" ]]; then
  echo "[1/6] Ensuring cockpit and cockpit-podman are installed & bound to 127.0.0.1:9090..."
  if ! rpm -q cockpit cockpit-podman >/dev/null 2>&1; then
    if command -v rpm-ostree >/dev/null 2>&1 && [[ -f /run/ostree-booted ]]; then
      echo "Detected Fedora IoT (ostree). Layering cockpit & cockpit-podman..."
      sudo rpm-ostree install --idempotent cockpit-ws cockpit-bridge cockpit-system cockpit-podman
      echo "NOTE: Reboot the Fedora IoT gateway after rpm-ostree layering if packages were newly added."
    else
      sudo dnf install -y cockpit cockpit-podman
    fi
  fi
  sudo systemctl enable --now cockpit.socket
  "${SCRIPT_DIR}/harden-cockpit-loopback.sh"
else
  echo "[1/6] Skipping OS package & root Cockpit socket steps (--skip-packages)."
fi

echo "[2/6] Enabling rootless Podman socket and systemd lingering for ${USER}..."
systemctl --user enable --now podman.socket
loginctl enable-linger "${USER}"

echo "[3/6] Installing hardened MQTT config & topic ACLs under ~/.config/iot-mqtt..."
install -d -m 0700 "${HOME}/.config/iot-mqtt"
install -d -m 0750 "${HOME}/.config/iot-mqtt/config"
install -d -m 0750 "${HOME}/.local/share/iot-mqtt/data"
install -d -m 0755 "${HOME}/.config/containers/systemd"

install -m 0644 "${ROOT_DIR}/mosquitto/config/mosquitto.conf" \
                "${HOME}/.config/iot-mqtt/config/mosquitto.conf"
install -m 0644 "${ROOT_DIR}/mosquitto/config/acl" \
                "${HOME}/.config/iot-mqtt/config/acl"

echo "[4/6] Provisioning per-gateway MQTT credentials (mosquitto_passwd)..."
CREDS_FILE="${HOME}/.config/iot-mqtt/credentials.env"
PASSWD_FILE="${HOME}/.config/iot-mqtt/config/passwd"

if [[ ! -f "${PASSWD_FILE}" ]]; then
  SENSOR_PASS="$(openssl rand -base64 24 | tr -d '\n/+=' | cut -c1-24)"
  COLLECTOR_PASS="$(openssl rand -base64 24 | tr -d '\n/+=' | cut -c1-24)"

  umask 077
  cat > "${CREDS_FILE}" <<EOF
# Auto-generated MQTT credentials ($(date -Is))
# Keep this file mode 0600 and never commit to version control.
MQTT_SENSOR_USER=sensor-node
MQTT_SENSOR_PASS=${SENSOR_PASS}
MQTT_COLLECTOR_USER=edge-collector
MQTT_COLLECTOR_PASS=${COLLECTOR_PASS}
EOF
  chmod 0600 "${CREDS_FILE}"

  : > "${PASSWD_FILE}"
  chmod 0600 "${PASSWD_FILE}"

  podman run --rm \
    --userns keep-id:uid=1883,gid=1883 \
    --user 1883:1883 \
    -v "${HOME}/.config/iot-mqtt/config:/mosquitto/config:Z" \
    docker.io/library/eclipse-mosquitto:2 \
    sh -c "mosquitto_passwd -b /mosquitto/config/passwd sensor-node '${SENSOR_PASS}' && mosquitto_passwd -b /mosquitto/config/passwd edge-collector '${COLLECTOR_PASS}'"

  chmod 0600 "${PASSWD_FILE}"
  echo "  Generated fresh credentials in ${CREDS_FILE} (mode 0600)."
else
  chmod 0600 "${PASSWD_FILE}"
  echo "  Existing ${PASSWD_FILE} preserved."
fi

echo "[5/6] Installing Quadlet unit (${MQTT_BIND_IP}:${MQTT_HOST_PORT}->1883)..."
sed "s|^PublishPort=.*|PublishPort=${MQTT_BIND_IP}:${MQTT_HOST_PORT}:1883|" \
  "${ROOT_DIR}/quadlets/mqtt-broker.container" \
  > "${HOME}/.config/containers/systemd/mqtt-broker.container"

echo "[6/6] Reloading user systemd daemon, restarting mqtt-broker.service, and enabling auto-updates..."
systemctl --user daemon-reload
systemctl --user restart mqtt-broker.service
systemctl --user enable --now podman-auto-update.timer

echo ""
echo "Hardened Edge Gateway Status:"
echo "  - mqtt-broker.service:      $(systemctl --user is-active mqtt-broker.service) (${MQTT_BIND_IP}:${MQTT_HOST_PORT})"
echo "  - Anonymous MQTT Allowed:   false (ACL + mosquitto_passwd enforced)"
echo "  - Credentials Reference:    ${CREDS_FILE} (0600)"
echo "  - podman.socket:            $(systemctl --user is-active podman.socket)"
echo "  - podman-auto-update.timer: $(systemctl --user is-active podman-auto-update.timer)"
echo "  - User Lingering:           $(loginctl show-user "${USER}" -p Linger --value)"
