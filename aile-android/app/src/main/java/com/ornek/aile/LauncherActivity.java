/*
 * Copyright 2020 Google Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package com.ornek.aile;

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;



public class LauncherActivity
        extends com.google.androidbrowserhelper.trusted.LauncherActivity {

    // TWA'yı (ve Chrome sekmesine düşmesini) tamamen devre dışı bırak: her telefonda
    // uygulamayı APK içindeki WebView'de (WebAppActivity) açacağız.
    @Override
    protected boolean shouldLaunchImmediately() {
        return false;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Setting an orientation crashes the app due to the transparent background on Android 8.0
        // Oreo and below. We only set the orientation on Oreo and above. This only affects the
        // splash screen and Chrome will still respect the orientation.
        // See https://github.com/GoogleChromeLabs/bubblewrap/issues/496 for details.
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.O) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
        // Uygulamaya girildiğinde çalan arama bildirimini kapat (kullanıcı aramayı
        // artık uygulama içinde görüp yanıtlayacak). Bildirim yoksa etkisizdir.
        androidx.core.app.NotificationManagerCompat.from(this).cancel(AileFcmService.NID);
        // Yeni sürüm var mı diye kontrol et; varsa beklemeye kaydeder + push gösterir.
        Updater.check(this);
        // Önceki kontrolde beklemeye alınmış bir güncelleme varsa, ŞİMDİ (ön planda) tam ekran göster.
        try {
            int cur = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            int pvc = getSharedPreferences("aile", MODE_PRIVATE).getInt("upd_vc", 0);
            String purl = getSharedPreferences("aile", MODE_PRIVATE).getString("upd_url", null);
            if (pvc > cur && purl != null) {
                startActivity(new Intent(this, UpdateActivity.class).putExtra("url", purl)
                        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
            }
        } catch (Exception e) { /* yok say */ }

        // Uygulamayı APK içindeki WebView'de aç (TWA/Chrome yok). getLaunchingUrl()
        // temel adrese fcm/answer/appv parametrelerini ekler; arama cevaplama da böyle çalışır.
        Intent web = new Intent(this, WebAppActivity.class)
                .setData(getLaunchingUrl())
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(web);
        finish();
    }

    @Override
    protected Uri getLaunchingUrl() {
        // Get the original launch Url.
        Uri uri = super.getLaunchingUrl();

        // FCM token'ını ve (arama bildiriminden gelindiyse) cevaplanacak arama kimliğini
        // web katmanına taşı; böylece token kullanıcıya bağlanır ve arama otomatik açılır.
        Uri.Builder bld = uri.buildUpon();
        String token = getSharedPreferences("aile", MODE_PRIVATE).getString("fcm", null);
        // İlk açılışta token henüz kaydolmamış olabilir; kısa süre bekleyip Firebase'den al,
        // böylece kullanıcı "kapat-aç" yapmadan da kimlik sunucuya ulaşır.
        if (token == null || token.isEmpty()) {
            try {
                token = com.google.android.gms.tasks.Tasks.await(
                        com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken(),
                        4, java.util.concurrent.TimeUnit.SECONDS);
                if (token != null && !token.isEmpty())
                    getSharedPreferences("aile", MODE_PRIVATE).edit().putString("fcm", token).apply();
            } catch (Exception e) { /* zaman aşımı/hata: web bildirimine düşülür */ }
        }
        if (token != null && !token.isEmpty()) bld.appendQueryParameter("fcm", token);
        String answer = getIntent() != null ? getIntent().getStringExtra("answer") : null;
        if (answer != null && !answer.isEmpty()) bld.appendQueryParameter("answer", answer);
        // Kurulu sürümü web katmanına ilet; web, yeni sürüm varsa TAM EKRAN güncelleme
        // uyarısını kullanıcının zaten baktığı ekranda gösterebilsin (TWA'da native tam
        // ekran pencere Chrome sekmesinin üstüne güvenilir açılamıyor).
        try {
            int vc = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            bld.appendQueryParameter("appv", String.valueOf(vc));
        } catch (Exception e) { /* yok say */ }
        return bld.build();
    }
}
