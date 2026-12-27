package com.ornek.aile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.graphics.drawable.IconCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

// Gelen aramayı (tam ekran) ve yeni mesajları, profil resmiyle birlikte native bildirim gösterir.
public class AileFcmService extends FirebaseMessagingService {
    static final String CH = "calls";
    static final String CH_MSG = "messages";
    static final int NID = 42;
    static final String AVATAR_BASE = "https://ornek.com/aile/api/pub-avatar/";

    @Override
    public void onNewToken(@NonNull String token) {
        getSharedPreferences("aile", MODE_PRIVATE).edit().putString("fcm", token).apply();
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage m) {
        Map<String, String> d = m.getData();
        if (d == null) return;
        String type = d.get("type");
        if ("callend".equals(type)) { // arama bitti: çalan bildirimi kapat + açık arama ekranını kapat
            NotificationManagerCompat.from(this).cancel(NID);
            Intent end = new Intent(IncomingCallActivity.ACTION_CALL_END).setPackage(getPackageName());
            String ec = d.get("call");
            if (ec != null) end.putExtra("call", ec);
            sendBroadcast(end);
            return;
        }
        if ("msg".equals(type)) { // yeni mesaj bildirimi (native, profil resimli)
            // 'from' FCM'de rezerve; sunucu 'fromid' gönderiyor.
            showMsg(d.get("fromid"), d.get("name"), d.get("body"), d.get("tag"), d.get("avatar"));
            return;
        }
        if (!"call".equals(type)) return;
        String name = d.get("name") != null ? d.get("name") : "Ailemiz";
        String callId = d.get("call") != null ? d.get("call") : "";
        boolean video = "1".equals(d.get("video"));
        showCall(name, callId, video, d.get("avatar"));
    }

    private void showCall(String name, String callId, boolean video, String avatarId) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CH, "Aramalar", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Gelen aramalar");
            ch.enableVibration(true);
            ch.setVibrationPattern(new long[]{0, 600, 400, 600, 400, 600});
            Uri ring = android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_RINGTONE);
            AudioAttributes aa = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            ch.setSound(ring, aa);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }

        int pf = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;

        Intent answer = new Intent(this, LauncherActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .putExtra("answer", callId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent answerPI = PendingIntent.getActivity(this, 1, answer,
                PendingIntent.FLAG_UPDATE_CURRENT | pf);

        // Tam ekran: kilit ekranının üstünde görünen NATIVE "gelen arama" ekranını aç.
        Intent full = new Intent(this, IncomingCallActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .putExtra("name", name)
                .putExtra("call", callId)
                .putExtra("video", video)
                .putExtra("avatar", avatarId != null ? avatarId : "")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent fullPI = PendingIntent.getActivity(this, 4, full,
                PendingIntent.FLAG_UPDATE_CURRENT | pf);

        Intent open = new Intent(this, LauncherActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPI = PendingIntent.getActivity(this, 3, open,
                PendingIntent.FLAG_UPDATE_CURRENT | pf);

        Intent decline = new Intent(this, CallActionReceiver.class)
                .setAction("decline").putExtra("call", callId);
        PendingIntent declinePI = PendingIntent.getBroadcast(this, 2, decline,
                PendingIntent.FLAG_UPDATE_CURRENT | pf);

        Bitmap avatar = loadAvatar(avatarId);

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CH)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(name)
                .setContentText(video ? "Görüntülü arama" : "Sesli arama")
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setOngoing(true)
                .setAutoCancel(false)
                .setTimeoutAfter(60000)
                .setFullScreenIntent(fullPI, true);

        if (avatar != null) b.setLargeIcon(avatar);

        if (Build.VERSION.SDK_INT >= 31) {
            Person.Builder pb = new Person.Builder().setName(name);
            Bitmap circ = circle(avatar);
            if (circ != null) pb.setIcon(IconCompat.createWithBitmap(circ));
            b.setStyle(NotificationCompat.CallStyle.forIncomingCall(pb.build(), declinePI, answerPI));
        } else {
            b.addAction(0, "Reddet", declinePI);
            b.addAction(0, "Aç", answerPI);
            b.setContentIntent(openPI);
        }
        nm.notify(NID, b.build());
    }

    // Mesaj kanalını oluşturur. Sistem, uygulama kapalıyken bildirimi bu kanalla gösterdiğinden
    // kanalın ÖNCEDEN var olması gerekir; bu yüzden uygulama açılışında da (Application) çağrılır.
    static void ensureMsgChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(NOTIFICATION_SERVICE);
        NotificationChannel ch = new NotificationChannel(CH_MSG, "Mesajlar", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Yeni mesajlar");
        ch.enableVibration(true);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        nm.createNotificationChannel(ch);
    }

    private void showMsg(String from, String name, String body, String tag, String avatarId) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        ensureMsgChannel(this);
        int pf = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
        Intent open = new Intent(this, LauncherActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPI = PendingIntent.getActivity(this, 5, open,
                PendingIntent.FLAG_UPDATE_CURRENT | pf);

        Bitmap avatar = loadAvatar(avatarId);
        String title = name != null && !name.isEmpty() ? name : "Ailemiz";
        String text = body != null ? body : "Yeni mesaj";

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CH_MSG)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .setContentIntent(openPI);
        if (avatar != null) b.setLargeIcon(avatar);

        // Her sohbet kendi bildirimi olsun; aynı sohbette yeni mesaj öncekini güncellesin.
        String nt = tag != null && !tag.isEmpty() ? tag : (from != null ? from : "msg");
        nm.notify(nt, 50, b.build());
    }

    // Profil resmini (avatar) oturumsuz public uçtan indirir. Arka plan iş parçacığında çağrılır.
    static Bitmap loadAvatar(String id) {
        if (id == null || id.isEmpty()) return null;
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(AVATAR_BASE + id).openConnection();
            con.setConnectTimeout(6000);
            con.setReadTimeout(6000);
            if (con.getResponseCode() != 200) return null;
            return BitmapFactory.decodeStream(con.getInputStream());
        } catch (Exception e) {
            return null;
        } finally {
            if (con != null) con.disconnect();
        }
    }

    // Kareyi daireye kırpar (profil resmi yuvarlak görünsün).
    static Bitmap circle(Bitmap src) {
        if (src == null) return null;
        int size = Math.min(src.getWidth(), src.getHeight());
        if (size <= 0) return null;
        int x = (src.getWidth() - size) / 2, y = (src.getHeight() - size) / 2;
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        c.drawOval(new RectF(0, 0, size, size), p);
        p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        c.drawBitmap(src, new Rect(x, y, x + size, y + size), new Rect(0, 0, size, size), p);
        return out;
    }
}
