#!/usr/bin/env bash
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Запустите скрипт с правами root."
  exit 1
fi

BIN_SOURCE="${1:-./tgvpn-agent}"
if [ ! -f "$BIN_SOURCE" ]; then
  echo "Файл бинарника не найден: $BIN_SOURCE"
  exit 1
fi

install -m 0755 "$BIN_SOURCE" /usr/local/bin/tgvpn-agent
install -d -m 0700 /etc/tgvpn-agent

PORT="${AGENT_PORT:-9443}"
SERVER_NAME="${AGENT_NAME:-$(hostname)}"
PUBLIC_IP="${AGENT_PUBLIC_HOST:-$(curl -4 -fsS --max-time 5 https://api.ipify.org || hostname -I | awk '{print $1}')}"

if [ ! -f /etc/tgvpn-agent/agent.token ]; then
  openssl rand -hex 32 > /etc/tgvpn-agent/agent.token
  chmod 0600 /etc/tgvpn-agent/agent.token
fi

if [ ! -f /etc/tgvpn-agent/master.key ]; then
  openssl rand -hex 32 > /etc/tgvpn-agent/master.key
  chmod 0600 /etc/tgvpn-agent/master.key
fi

cat > /etc/systemd/system/tgvpn-agent.service <<EOF
[Unit]
Description=tgvpn Rust VPS Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/tgvpn-agent
Environment=AGENT_BIND=0.0.0.0:${PORT}
Environment=AGENT_NAME=${SERVER_NAME}
Environment=AGENT_PUBLIC_HOST=${PUBLIC_IP}
Environment=AGENT_DATA_DIR=/etc/tgvpn-agent
Environment=RUST_LOG=info
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now tgvpn-agent

TOKEN="$(cat /etc/tgvpn-agent/agent.token)"
echo "tgvpn-agent запущен."
echo "URL агента: http://${PUBLIC_IP}:${PORT}"
echo "Токен агента сохранён в /etc/tgvpn-agent/agent.token (длина: ${#TOKEN} символов)."
echo "Чтобы посмотреть токен на сервере, выполните: cat /etc/tgvpn-agent/agent.token"
