# Ailemiz — Aile içi mesajlaşma ve görüntülü arama

Küçük bir aile için tasarlanmış, **bağımlılıksız** (saf Node.js) özel mesajlaşma, sesli/görüntülü arama ve konum paylaşımı uygulaması. Web uygulaması bir Android uygulamasıyla (TWA) birlikte gelir; Android tarafında gerçek telefon araması gibi **tam ekran gelen arama ekranı** (Firebase Cloud Messaging) ve **uygulama içi otomatik güncelleme** vardır.

Hedef kullanıcılar: bir çocuk, büyükanneler ve anne-baba gibi küçük, güvenilir bir grup. Kayıt yok; kişiler yöneticinin verdiği davet bağlantısıyla katılır.

> Bu depo, çalışan bir kurulumdan **tüm gizli bilgiler çıkarılarak** hazırlanmıştır. Aşağıdaki "Çıkarılanlar" bölümüne bakın; kendi sırlarınızı kendiniz oluşturmalısınız.

## Ekran görüntüleri

> İsimler ve içerik **örnektir**; gizlilik için gerçek kişisel bilgiler ve fotoğraflar kullanılmamıştır. Arama ekranları temsilîdir.

<table>
  <tr>
    <td align="center"><img src="ekranlar/01-ana-ekran.jpg" width="230"><br><sub>Ana ekran</sub></td>
    <td align="center"><img src="ekranlar/02-sohbet.jpg" width="230"><br><sub>Sohbet</sub></td>
    <td align="center"><img src="ekranlar/06-gelen-arama.png" width="230"><br><sub>Kilit ekranında gelen arama</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="ekranlar/05-goruntulu-arama.png" width="230"><br><sub>Görüntülü görüşme</sub></td>
    <td align="center"><img src="ekranlar/03-ayarlar.jpg" width="230"><br><sub>Ayarlar</sub></td>
    <td align="center"><img src="ekranlar/04-aramalar.jpg" width="230"><br><sub>Arama geçmişi</sub></td>
  </tr>
</table>

Tek dosyalık (görseller gömülü) tanıtım sayfası: [`ailemiz-tanitim.html`](ailemiz-tanitim.html).

## Özellikler
- Birebir ve **aile grubu** sohbeti, **sesli mesaj**, fotoğraf (kamera + galeri), mesaj silme
- **Sesli/görüntülü arama** (WebRTC), isteğe bağlı TURN desteği
- **Konum paylaşımı** (görünür/onaylı), çevrim içi / son görülme
- **Web Push** bildirimleri (VAPID) + Android'de **FCM ile tam ekran arama ekranı** ve **native mesaj bildirimleri** (gönderenin profil fotoğrafıyla)
- Yönetici paneli, günlük şifreli **yedekleme**, Telegram ile şifre kurtarma
- Android: **uygulama içi güncelleme** (yeni sürümde tam ekran "Güncelle" penceresi)

## Yapı
```
aile-app/       Node.js sunucusu + web istemcisi (public/)
aile-android/   Android (Bubblewrap/TWA) projesi
```

## Sunucuyu çalıştırma (aile-app)
Gereksinim: Node.js 18+ (bağımlılık yok).

1. `ornek.env` dosyasını `/etc/aile-app.env` olarak kopyalayıp düzenleyin (ya da ortam değişkenlerini kendiniz verin). `ORIGIN`, `DATA_DIR`, `BACKUP_DIR` en önemlileridir.
2. Çalıştırın: `node server.js` (ya da `kur.sh` ile systemd servisi olarak kurun).
3. Dışarıya genelde nginx ile açılır; uygulama bir **kök yol** altında çalışabilir (örn. `/aile/`). nginx örneği:
   ```nginx
   location ^~ /aile/ { proxy_pass http://127.0.0.1:3917/; }
   ```
   `ORIGIN` bu adresi (kök yol dahil) yansıtmalıdır.
4. Yerel ağda HTTPS ile denemek için `yerel.sh` kullanılabilir.

İlk yönetici ve davet bağlantıları `kur.sh` / sunucu günlüklerinde üretilir. VAPID anahtarları ilk açılışta otomatik üretilir ve veri dizinine yazılır.

## Android uygulamasını derleme (aile-android)
Gereksinim: JDK 17, Android SDK (build-tools), Bubblewrap (TWA). Bu bir TWA'dır: `host` ve `startUrl` ile web uygulamanızı sarar.

1. **Kendi değerlerinizi** ayarlayın: `twa-manifest.json` içinde `packageId`, `host`, `startUrl`, `*Url` alanlarını kendi alan adınızla değiştirin. Kaynakta geçen `ornek.com` ve `com.ornek.aile` örnektir; `Updater.java`, `CallActionReceiver.java` ve `strings.xml` içindeki adresleri de kendi alan adınızla güncelleyin.
2. **İmza anahtarı** oluşturun (depoda YOKTUR):
   ```bash
   keytool -genkeypair -v -keystore android.keystore -alias android \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
   Parolayı güvende tutun; güncelleme yayınlamak için **aynı anahtar** gerekir.
3. **Firebase** projesi oluşturun (paket adınızla), `google-services.json`'u indirip `app/` içine koyun (`app/google-services.json.example`'a bakın). Sunucunun FCM gönderebilmesi için Firebase'den bir **servis hesabı JSON**'u alıp sunucuda `FCM_SA` ile gösterin.
4. `local.properties.example`'ı `local.properties` yapıp `sdk.dir`'i ayarlayın.
5. Derleyin:
   ```bash
   ./gradlew assembleRelease
   # sonra zipalign + apksigner ile android.keystore kullanarak imzalayın
   ```
6. **Digital Asset Links:** `well-known/assetlinks.json` içindeki parmak izini KENDİ anahtarınızınkiyle değiştirip `https://ALANADINIZ/.well-known/assetlinks.json` adresinde yayınlayın:
   ```bash
   keytool -list -v -keystore android.keystore -alias android   # SHA-256'yı alın
   ```
7. **Uygulama içi güncelleme:** `surum.ornek.json`'u sunucunuzda `https://ALANADINIZ/surum.json` olarak yayınlayın; her yeni sürümde `versionCode`'u artırın ve imzalı APK'yı `url`'deki adrese koyun.

## Çıkarılanlar (kendiniz oluşturun)
Aşağıdakiler güvenlik gereği **depoda yoktur**:
- Android imza anahtarı ve parolası (`android.keystore`, `android.keystore.txt`, `.kspw`)
- `app/google-services.json` (Firebase istemci yapılandırması)
- Firebase servis hesabı JSON'u (sunucu `FCM_SA`)
- Tüm kullanıcı verileri: `data/`, `data-yedek/`, `db.json`, mesajlar, fotoğraflar
- Ortam/sır dosyaları: `.env`, TURN parolası, Telegram token'ı, TLS anahtarları
- Derleme çıktıları: `*.apk`, `*.aab`, `build/`

## Lisans
MIT (bkz. `LICENSE`). Bu bir öneridir; dilediğiniz lisansla değiştirebilirsiniz.
