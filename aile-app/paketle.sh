#!/usr/bin/env bash
# Yalnız dağıtılacak dosyalar, kişisel veri klasörlerine girilmez.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
out="${1:-aile-app.tar.gz}"
tmp="$(mktemp "${out}.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
files=(OKU.txt server.js auth.js family.js monitor.js push.js messages.js yedek.js fcm.js kur.sh yerel.sh paketle.sh .gitignore
  public/{app.js,index.html,style.css,sw.js,icon-180.png,icon-192.png,icon-512.png}
  tests/{sunucu.py,tarayici.py,aile.py})
for f in "${files[@]}"; do
  [[ -f "$f" && ! -L "$f" ]] || { echo "Beklenen dosya yok: $f" >&2; exit 1; }
done
tar --transform='s|^|aile-app/|' -czf "$tmp" -- "${files[@]}"
mv -- "$tmp" "$out"
echo "Hazır: $out"
