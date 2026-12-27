#!/usr/bin/env bash
# Ailemiz kurulumu (Ubuntu / Debian). Tekrar çalıştırmak güvenlidir; veriler korunur.
# Kullanım: sudo bash kur.sh aile.ornek.com eposta@adresiniz.com "Baba"
set -euo pipefail
cd "$(dirname "$0")"
DOMAIN="${1:-}"; EMAIL="${2:-}"; ADMIN="${3:-Baba}"
APP=/opt/aile-app; DATA=/var/lib/aile-app; ENVF=/etc/aile-app.env; PORT=3917
MARK="# aile-app tarafından yazıldı"
if [[ -f "$ENVF" ]] && grep -qE '^ORIGIN=https?://[^/]+/[^/]' "$ENVF"; then
  echo "Mevcut alt dizin kurulumu korundu. Kurulum yerine OKU.txt içindeki alt dizin güncellemesini kullanın." >&2
  exit 1
fi
dur() { echo; echo "DURDU: $*" >&2; exit 1; }
adim() { echo; echo "==> $*"; }

[ "$(id -u)" = 0 ] || dur "Komutu sudo ile ya da root olarak çalıştırın."
[[ "$DOMAIN" =~ ^[a-z0-9.-]+\.[a-z]+$ && "$EMAIL" == *@*.* ]] || dur 'Kullanım: sudo bash kur.sh aile.ornek.com eposta@adresiniz.com "Baba"'
command -v apt-get >/dev/null || dur "Bu betik Ubuntu/Debian içindir. Sisteminizi Claude'a yazın: $(. /etc/os-release; echo "$PRETTY_NAME")"
for d in /usr/local/cpanel /usr/local/psa /opt/psa /www/server/panel /usr/local/CyberCP /usr/local/hestia /usr/local/directadmin; do
  [ ! -e "$d" ] || dur "Sunucuda yönetim paneli var ($d). Panelin ayarları bozulmasın diye hiçbir şey değiştirmedim. Bu satırı Claude'a gönderin."
done
command -v ss >/dev/null || { apt-get update -q; apt-get install -y -q iproute2; }
command -v curl >/dev/null || { apt-get update -q; apt-get install -y -q curl ca-certificates; }

adim "Alan adı ve web sunucusu denetleniyor"
WEB_LINES="$(ss -Hltnp '( sport = :80 or sport = :443 )' || true)"
if [ -z "$WEB_LINES" ]; then WEB=nginx
elif ! grep -vq '"nginx"' <<<"$WEB_LINES"; then WEB=nginx
elif ! grep -vq '"apache2"' <<<"$WEB_LINES"; then WEB=apache
else dur "80/443 portunu tanımadığım bir program kullanıyor, dokunmadım. Şu çıktıyı Claude'a gönderin: $WEB_LINES"; fi
PUBIP="$(curl -4 -fsS --max-time 10 https://api.ipify.org || true)"
[[ "$PUBIP" =~ ^[0-9.]+$ ]] || dur "Sunucunun dış IP adresi öğrenilemedi."
DNSIP="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)"
[ "$DNSIP" = "$PUBIP" ] || dur "$DOMAIN şu an '${DNSIP:-hiçbir yere}' gidiyor, olması gereken $PUBIP. Alan adı panelinde A kaydı ekleyin (Cloudflare kullanıyorsanız bulut simgesi gri olsun), birkaç dakika sonra tekrar deneyin."
if ss -Hltnp "sport = :$PORT" | grep -q . && ! systemctl is-active -q aile-app; then dur "$PORT portu başka bir programda."; fi
if [ -f /etc/turnserver.conf ] && systemctl is-active -q coturn && ! grep -q "$MARK" /etc/turnserver.conf; then
  dur "Sunucuda zaten çalışan bir coturn var, ayarlarının üstüne yazmadım. Bunu Claude'a bildirin."
fi

adim "Paketler kuruluyor"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
PK=(coturn certbot openssl tar); command -v node >/dev/null || PK+=(nodejs)
if [ $WEB = nginx ]; then PK+=(nginx python3-certbot-nginx); else PK+=(python3-certbot-apache); fi
apt-get install -y -q "${PK[@]}"
NODE="$(command -v node)"
"$NODE" -e 'const v=process.versions.node.split(".").map(Number);process.exit(v[0]>22||(v[0]==22&&v[1]>=13)?0:1)' || dur "Node.js çok eski ($("$NODE" -v)). Node.js 22.13+ gerekiyor."
"$NODE" -e 'require("node:sqlite")' || dur "Node.js SQLite modülü gerekli."
case "$NODE" in /root/*|/home/*) dur "Node.js bir kullanıcı klasöründe ($NODE), servis onu açamaz. 'apt-get install nodejs' ile sistem sürümünü kurun.";; esac

adim "Uygulama yerleştiriliyor"
id aile >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin aile
install -d "$APP/public"; install -d -o aile -g aile -m 700 "$DATA"
install -m 644 server.js auth.js family.js monitor.js messages.js push.js yedek.js "$APP/"
install -m 644 public/{app.js,index.html,style.css,sw.js,icon-180.png,icon-192.png,icon-512.png} "$APP/public/"
SECRET="$(sed -n 's/^TURN_SECRET=//p' "$ENVF" 2>/dev/null || true)"; [ -n "$SECRET" ] || SECRET="$(openssl rand -hex 32)"
BACKUP="$(sed -n 's/^BACKUP_DIR=//p' "$ENVF" 2>/dev/null || true)"; [ -n "$BACKUP" ] || BACKUP=/var/lib/aile-app-yedek
install -d -o aile -g aile -m 700 "$BACKUP"
KEYFILE="$(sed -n 's/^BACKUP_KEY_FILE=//p' "$ENVF" 2>/dev/null || true)"
[ -n "$KEYFILE" ] || KEYFILE="$DATA/yedek.key"
(umask 077; cat > "$ENVF" <<E
PORT=$PORT
ORIGIN=https://$DOMAIN
DATA_DIR=$DATA
BACKUP_DIR=$BACKUP
BACKUP_KEY_FILE=$KEYFILE
TURN_HOST=$PUBIP
TURN_SECRET=$SECRET
E
)
cat > /etc/systemd/system/aile-app.service <<E
[Unit]
Description=Ailemiz
After=network.target
[Service]
User=aile
EnvironmentFile=$ENVF
WorkingDirectory=$APP
ExecStart=$NODE $APP/server.js
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true
UMask=0077
[Install]
WantedBy=multi-user.target
E
cat > /etc/systemd/system/aile-app-izle.service <<E
[Unit]
Description=Ailemiz uygulama denetimi
After=network.target aile-app.service
[Service]
User=aile
EnvironmentFile=$ENVF
WorkingDirectory=$APP
ExecStart=$NODE $APP/monitor.js
Restart=always
RestartSec=8
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
UMask=0077
[Install]
WantedBy=multi-user.target
E
systemctl daemon-reload
systemctl stop aile-app 2>/dev/null || true
LINK="$(cd "$APP" && runuser -u aile -- env ORIGIN="https://$DOMAIN" DATA_DIR="$DATA" "$NODE" server.js yonetici "$ADMIN")"
systemctl enable -q aile-app aile-app-izle; systemctl restart aile-app aile-app-izle

adim "Arama aktarıcısı (TURN) ayarlanıyor"
LOCIP="$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
[ ! -f /etc/turnserver.conf ] || grep -q "$MARK" /etc/turnserver.conf || cp /etc/turnserver.conf /etc/turnserver.conf.aile-yedek
{
  echo "$MARK"
  echo "listening-port=3478"
  echo "listening-ip=$LOCIP"
  echo "relay-ip=$LOCIP"
  if [ "$LOCIP" != "$PUBIP" ]; then echo "external-ip=$PUBIP/$LOCIP"; echo "allowed-peer-ip=$LOCIP"; fi
  cat <<E
min-port=49160
max-port=49400
fingerprint
no-cli
no-tcp-relay
use-auth-secret
static-auth-secret=$SECRET
realm=$DOMAIN
user-quota=40
total-quota=200
no-tls
no-dtls
no-multicast-peers
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
simple-log
E
} > /etc/turnserver.conf
chown root:turnserver /etc/turnserver.conf; chmod 640 /etc/turnserver.conf
[ ! -f /etc/default/coturn ] || sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn
systemctl enable -q coturn; systemctl restart coturn

if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
  adim "Güvenlik duvarında (ufw) gerekli kapılar açılıyor"
  for r in 80/tcp 443/tcp 3478/tcp 3478/udp 49160:49400/udp; do ufw allow "$r" >/dev/null; done
fi

adim "Site ve SSL ayarlanıyor"
if [ $WEB = nginx ]; then
  C=/etc/nginx/conf.d/aile-app.conf
  if [ ! -f $C ]; then
    ! grep -rqsE "server_name[^;]*[[:space:]]$DOMAIN[[:space:];]" /etc/nginx/ || dur "$DOMAIN için nginx'te zaten bir site var. Boş bir alt alan adı seçin."
    cat > $C <<E
server {
    listen 80;
    server_name $DOMAIN;
    access_log off;
    client_max_body_size 51m;
    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
E
    nginx -t || { rm -f $C; dur "nginx ayarı kabul etmedi, eklediğim dosyayı geri aldım."; }
    systemctl enable -q nginx; systemctl start nginx; systemctl reload nginx
  fi
  certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --no-eff-email --redirect -n --keep-until-expiring
else
  C=/etc/apache2/sites-available/aile-app.conf
  if [ ! -f $C ]; then
    ! grep -rqsiE "Server(Name|Alias).*[[:space:]]$DOMAIN([[:space:]]|\$)" /etc/apache2/sites-enabled/ || dur "$DOMAIN için Apache'de zaten bir site var. Boş bir alt alan adı seçin."
    cat > $C <<E
<VirtualHost *:80>
    ServerName $DOMAIN
    CustomLog /dev/null common
    ProxyRequests Off
    ProxyTimeout 3600
    ProxyPass / http://127.0.0.1:$PORT/ flushpackets=on
    ProxyPassReverse / http://127.0.0.1:$PORT/
</VirtualHost>
E
    a2enmod -q proxy proxy_http >/dev/null; a2ensite -q aile-app >/dev/null
    apache2ctl configtest || { a2dissite -q aile-app; rm -f $C; dur "Apache ayarı kabul etmedi, eklediğim dosyayı geri aldım."; }
    systemctl restart apache2
  fi
  certbot --apache -d "$DOMAIN" -m "$EMAIL" --agree-tos --no-eff-email --redirect -n --keep-until-expiring
fi

adim "Son denetim"
sleep 2
systemctl is-active -q aile-app || dur "Uygulama açılmadı. Şunu Claude'a gönderin: journalctl -u aile-app -n 30"
systemctl is-active -q coturn || dur "Arama aktarıcısı açılmadı. Şunu Claude'a gönderin: journalctl -u coturn -n 30"
curl -fsS --max-time 15 "https://$DOMAIN/" | grep -q Ailemiz || dur "https://$DOMAIN açılmadı. 80 ve 443 portlarının sunucu firmasının panelinde açık olduğuna bakın."
cat <<E

KURULUM TAMAM

Sizin yönetici bağlantınız (kimseyle paylaşmayın):
$LINK

Sunucu firmanızın panelinde ayrıca bir güvenlik duvarı varsa şunları da açın:
  TCP 80, 443, 3478    UDP 3478 ve 49160-49400
E
