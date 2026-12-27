package com.ornek.aile;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

// Uygulama açılışında sunucudaki sürüm bilgisini kontrol eder; yeni sürüm varsa
// "Güncelleme hazır" bildirimi gösterir. Dokununca APK indirilip kurulum başlatılır.
public class Updater {
    static final String CH = "updates";
    static final int NID = 43;
    static final String INFO_URL = "https://ornek.com/surum.json";

    static void check(final Context ctx) {
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    HttpURLConnection c = (HttpURLConnection) new URL(INFO_URL).openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    if (c.getResponseCode() != 200) { c.disconnect(); return; }
                    BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"));
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = r.readLine()) != null) sb.append(line);
                    r.close();
                    c.disconnect();
                    JSONObject j = new JSONObject(sb.toString());
                    int latest = j.getInt("versionCode");
                    String apk = j.optString("url", "https://ornek.com/Ailemiz.apk");
                    int cur = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionCode;
                    if (latest <= cur) {
                        // Güncel: beklemedeki kaydı temizle.
                        ctx.getSharedPreferences("aile", Context.MODE_PRIVATE).edit()
                                .remove("upd_vc").remove("upd_url").apply();
                        return;
                    }
                    // Beklemedeki güncellemeyi kaydet; LauncherActivity açılışta ÖN PLANDA tam ekran
                    // gösterir (arka plandan aktivite başlatma kısıtına takılmadan).
                    ctx.getSharedPreferences("aile", Context.MODE_PRIVATE).edit()
                            .putInt("upd_vc", latest).putString("upd_url", apk).apply();
                    notifyUpdate(ctx, apk); // ayrıca push bildirimi
                    // Ön plan izni varken (uygulama yeni açıldı) hemen tam ekran göster.
                    final String fApk = apk;
                    new android.os.Handler(android.os.Looper.getMainLooper()).post(new Runnable() {
                        @Override public void run() {
                            try {
                                ctx.startActivity(new Intent(ctx, UpdateActivity.class)
                                        .putExtra("url", fApk)
                                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
                            } catch (Exception e) { /* engellenirse sonraki açılışta gösterilir */ }
                        }
                    });
                } catch (Exception e) { /* yok say */ }
            }
        }).start();
    }

    private static void notifyUpdate(Context ctx, String apk) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CH, "Güncellemeler", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Yeni sürüm bildirimleri");
            nm.createNotificationChannel(ch);
        }
        int pf = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
        Intent i = new Intent(ctx, UpdateInstallReceiver.class).setAction("install").putExtra("url", apk);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 7, i, PendingIntent.FLAG_UPDATE_CURRENT | pf);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CH)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle("Ailemiz güncellemesi hazır")
                .setContentText("Yeni sürümü yüklemek için dokunun")
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .setContentIntent(pi);
        nm.notify(NID, b.build());
    }
}
