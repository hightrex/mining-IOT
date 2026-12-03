#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FQBN="${ESP32_FQBN:-esp32:esp32:esp32}"
ESP32_URL="https://espressif.github.io/arduino-esp32/package_esp32_index.json"

usage() {
  cat <<'EOF'
Usage:
  ./firmware/flash.sh setup
  ./firmware/flash.sh compile [mqtt|http|bench]
  ./firmware/flash.sh upload  [mqtt|http|bench] [/dev/ttyUSB0]
  ./firmware/flash.sh monitor [/dev/ttyUSB0]

Sketches:
  mqtt   firmware/mine_sensor_mqtt/mine_sensor_mqtt.ino (default)
  http   firmware/mine_sensor/mine_sensor.ino
  bench  firmware/temphumidity_vibration_waterlevel/temphumidity_vibration_waterlevel.ino
EOF
}

resolve_sketch_dir() {
  case "${1:-mqtt}" in
    mqtt)  echo "$ROOT_DIR/mine_sensor_mqtt" ;;
    http)  echo "$ROOT_DIR/mine_sensor" ;;
    bench) echo "$ROOT_DIR/temphumidity_vibration_waterlevel" ;;
    *)
      echo "Unknown sketch '$1' (expected: mqtt, http, or bench)" >&2
      exit 1
      ;;
  esac
}

detect_port() {
  if [[ -n "${1:-}" ]]; then
    echo "$1"
    return
  fi
  for p in /dev/ttyUSB0 /dev/ttyUSB1 /dev/ttyACM0 /dev/ttyACM1; do
    if [[ -e "$p" ]]; then
      echo "$p"
      return
    fi
  done
  echo "No ESP32 serial port found (/dev/ttyUSB* or /dev/ttyACM*). Pass port explicitly." >&2
  exit 1
}

ensure_secrets() {
  local sketch="$1"
  local sketch_dir="$2"
  [[ "$sketch" == "bench" ]] && return

  local secrets_file="$ROOT_DIR/secrets.h"
  if [[ ! -f "$secrets_file" ]]; then
    echo "Missing $secrets_file. Copy firmware/secrets.h.example to firmware/secrets.h first." >&2
    exit 1
  fi

  if grep -q "replace-with-\|your-wifi-" "$secrets_file"; then
    echo "firmware/secrets.h still contains placeholder values — please fill in your credentials." >&2
    exit 1
  fi

  if [[ "$sketch" == "mqtt" ]] && ! grep -qE '^\s*#define\s+MQTT_BROKER\s+' "$secrets_file"; then
    echo "Warning: MQTT_BROKER is not defined in firmware/secrets.h (sketch will default to 192.168.1.100)." >&2
  fi

  if [[ ! -e "$sketch_dir/secrets.h" ]]; then
    ln -sf ../secrets.h "$sketch_dir/secrets.h"
  fi
}

cmd="${1:-}"
case "$cmd" in
  setup)
    if [[ ! -f "$HOME/.arduino15/arduino-cli.yaml" ]]; then
      arduino-cli config init
    fi
    arduino-cli config add board_manager.additional_urls "$ESP32_URL" || true
    arduino-cli core update-index
    arduino-cli core install esp32:esp32
    arduino-cli lib install "ArduinoJson" "PubSubClient" "DHT sensor library"
    echo "arduino-cli ESP32 core and libraries are ready."
    ;;

  compile)
    sketch="${2:-mqtt}"
    sketch_dir="$(resolve_sketch_dir "$sketch")"
    ensure_secrets "$sketch" "$sketch_dir"
    arduino-cli compile --fqbn "$FQBN" "$sketch_dir"
    ;;

  upload)
    sketch="${2:-mqtt}"
    port="$(detect_port "${3:-}")"
    sketch_dir="$(resolve_sketch_dir "$sketch")"
    ensure_secrets "$sketch" "$sketch_dir"
    arduino-cli compile --fqbn "$FQBN" "$sketch_dir"
    arduino-cli upload -p "$port" --fqbn "$FQBN" "$sketch_dir"
    ;;

  monitor)
    port="$(detect_port "${2:-}")"
    arduino-cli monitor -p "$port" -c baudrate=115200
    ;;

  *)
    usage
    exit 1
    ;;
esac
