# Mining IoT Podman Edge & Workstation Reference (`podman-iot-setup`)

Production-ready, hardened rootless **Podman + Quadlet** reference environment for Fedora workstations and headless **Fedora IoT** field gateways. Built strictly on native, zero-bloat Linux primitives (`systemd`, `Podman Quadlets`, `SELinux :Z`, `Cockpit-Podman`, and `Pods`).

## Security Posture by Default

* **Loopback-Only Management (`127.0.0.1:9090`):** `cockpit.socket` is overridden via `/etc/systemd/system/cockpit.socket.d/listen-localhost.conf` so it is **unreachable from Wi-Fi/OT LANs** (even on Fedora Workstation where ports `1025–65535` are open by default), with a 15-minute idle session timeout and `LoginTo = false`.
* **Loopback-Default MQTT + Mandatory Auth & Least-Privilege ACLs:** `mqtt-broker.container` defaults to `PublishPort=127.0.0.1:<port>:1883` with `allow_anonymous false`, per-gateway `mosquitto_passwd` hashes (`0600`), and strict role-based ACLs (`sensor-node` is **write-only** to `mine/sensors/+/{telemetry,status}`; `edge-collector` reads `mine/sensors/#`).
* **Container & Mandatory Access Control Isolation:** Rootless user namespace (`UserNS=keep-id:uid=1883,gid=1883`), `SELinux Enforcing` with private MCS category relabeling (`:Z`), `ReadOnly=true` rootfs, `DropCapability=ALL`, `NoNewPrivileges=true`, `noexec,nosuid` `/tmp`, and `256m` RAM / `128` PID limits.

## Directory Layout

```text
podman-iot-setup/
├── README.md                          # Operator Quick-Start & Security Guide
├── cockpit/
│   ├── cockpit.conf                   # 15m idle timeout & LoginTo=false hardening
│   └── listen-localhost.conf          # Restricts cockpit.socket to 127.0.0.1:9090
├── quadlets/
│   └── mqtt-broker.container          # Self-healing Eclipse Mosquitto 2 Quadlet template
├── mosquitto/
│   ├── config/
│   │   ├── acl                        # Least-privilege sensor (write-only) & collector ACLs
│   │   └── mosquitto.conf             # Auth-required, flash-friendly MQTT broker config
│   └── data/                          # Template placeholder for persistent QoS / retained state
└── scripts/
    ├── install-workstation-guis.sh    # Installs & hardens Cockpit, Cockpit-Podman & Pods
    ├── harden-cockpit-loopback.sh     # Locks cockpit.socket to 127.0.0.1:9090 & removes firewall rule
    └── bootstrap-edge-gateway.sh      # Idempotent provisioning script for Fedora IoT / Server gateways
```

> **Local Workstation Port Note:** Because `mine-mosquitto` (from the parent project's `compose.yml`) already binds port `1883`, the live workstation `~/.config/containers/systemd/mqtt-broker.container` binds **`127.0.0.1:1884:1883`**. The reference template in `quadlets/mqtt-broker.container` defaults to **`127.0.0.1:1883:1883`**.

---

## 1. Accessing Cockpit-Podman & Pods (Local & Remote SSH Tunnel)

### Local Cockpit-Podman Web Console
`cockpit.socket` listens strictly on `127.0.0.1:9090` (**0 MB RAM at idle** via socket activation):

1. Open **`https://localhost:9090`** (or `https://127.0.0.1:9090`) in your browser.
2. Sign in with your Linux user credentials (`trex`) and open **Podman Containers**.

### Remote Edge Gateway Access via Secure SSH Tunnel
Because `cockpit.socket` on the field gateway is also bound to `127.0.0.1:9090`, port `9090` is never exposed on the mining radio/OT network. Tunnel over SSH:

```bash
# If local port 9090 is free:
ssh -L 9090:127.0.0.1:9090 user@edge-gateway

# If local Cockpit is already listening on workstation port 9090, map local port 9091:
ssh -N -L 9091:127.0.0.1:9090 user@edge-gateway
# Then browse to: https://localhost:9091
```

### Local GTK4 Desktop GUI (`Pods`)
```bash
flatpak run com.github.marhkb.Pods
```

---

## 2. Managing Quadlet Services & MQTT Credentials

> **Important Quadlet Rule:** Generated Quadlet units use `[Install] WantedBy=default.target` + `loginctl enable-linger $USER` to start automatically on boot (`systemctl --user enable` is not run on generated units).

```bash
# Validate Quadlet syntax & preview generated unit
/usr/libexec/podman/quadlet -dryrun -user

# Reload systemd after editing ~/.config/containers/systemd/mqtt-broker.container
systemctl --user daemon-reload

# Service lifecycle & logs
systemctl --user status mqtt-broker.service
systemctl --user restart mqtt-broker.service
journalctl --user -u mqtt-broker.service -f

# View auto-generated gateway MQTT credentials (mode 0600)
cat ~/.config/iot-mqtt/credentials.env

# Safe OTA image updates with automatic healthcheck rollback
podman auto-update --dry-run
podman auto-update
```

### Adding Additional Sensor Credentials
```bash
podman run --rm --userns keep-id:uid=1883,gid=1883 --user 1883:1883 \
  -v ~/.config/iot-mqtt/config:/mosquitto/config:Z \
  docker.io/library/eclipse-mosquitto:2 \
  mosquitto_passwd -b /mosquitto/config/passwd haul-truck-04 'StrongUniqueSecret!'

# Add matching topic rule in ~/.config/iot-mqtt/config/acl, then reload:
systemctl --user restart mqtt-broker.service
```

---

## 3. Exporting & Replicating onto Headless Fedora IoT Field Gateways

### Online Field Gateway Provisioning
```bash
# 1. Copy the reference bundle to the field gateway
scp -r ./podman-iot-setup user@edge-gateway:~/

# 2. Bootstrap loopback-safe defaults (127.0.0.1:1883, unique credentials, loopback Cockpit)
ssh -t user@edge-gateway "chmod +x ~/podman-iot-setup/scripts/*.sh && ~/podman-iot-setup/scripts/bootstrap-edge-gateway.sh"
```

When ready to accept connections from a dedicated sensor VLAN interface (for example `10.20.30.1`), pass `--bind-ip`:
```bash
ssh -t user@edge-gateway "~/podman-iot-setup/scripts/bootstrap-edge-gateway.sh --bind-ip 10.20.30.1 --port 1883"
```
*(For wireless/untrusted mine segments, wrap sensor traffic in WireGuard or configure a TLS `8883` listener in `mosquitto.conf`.)*

### Air-Gapped / Underground Mine Provisioning
```bash
podman save docker.io/library/eclipse-mosquitto:2 | gzip | ssh user@edge-gateway "gunzip | podman load"
ssh user@edge-gateway "~/podman-iot-setup/scripts/bootstrap-edge-gateway.sh --skip-packages"
ssh -t user@edge-gateway "~/podman-iot-setup/scripts/harden-cockpit-loopback.sh"
```
