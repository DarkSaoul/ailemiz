#!/usr/bin/env bash
# Uygulamayı bu bilgisayarda çalıştırır ve aynı ev ağındaki telefonlara açar.
#   bash yerel.sh            başlatır
#   bash yerel.sh yonetici   yönetici bağlantısını yazar
set -euo pipefail
cd "$(dirname "$0")"
umask 077
export LAN_PORT=3918 LAN_IP
LAN_IP="$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')" || LAN_IP=''
[ -n "$LAN_IP" ] || { unset LAN_IP ORIGIN; echo "Ağ bağlantısı yok, yalnızca bu bilgisayardan açılacak."; exec node server.js "$@"; }
D="${DATA_DIR:-data}/sertifika"; mkdir -p "$D"
export TLS_KEY="$D/$LAN_IP.key" TLS_CERT="$D/$LAN_IP.crt" ORIGIN="https://$LAN_IP:$LAN_PORT"
if [ ! -s "$TLS_KEY" ] || ! openssl x509 -checkend 86400 -noout -in "$TLS_CERT" >/dev/null 2>&1; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=Ailemiz" -addext "subjectAltName=IP:$LAN_IP" \
    -addext "extendedKeyUsage=serverAuth" -keyout "$TLS_KEY" -out "$TLS_CERT" 2>/dev/null
fi
exec node server.js "$@"
