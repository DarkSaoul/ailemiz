package com.ornek.aile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

// Gelen aramayı, telefon kilitliyken bile tam ekran çalan "gerçek arama" ekranı olarak gösterir.
public class AileFcmService extends FirebaseMessagingService {
    static final String CH = "calls";
    static final int NID = 42;

    @Override
    public void onNewToken(@NonNull String token) {
        // Token'ı sakla; uygulama açılınca web katmanına iletilip kullanıcıya bağlanır.
        getSharedPreferences("aile", MODE_PRIVATE).edit().putString("fcm", token).apply();
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage m) {
        Map<String, String> d = m.getData();
        if (d == null) return;
        String type = d.get("type");
        if ("callend".equals(type)) { // arama bitti: çalan bildirimi kapat
            androidx.core.app.NotificationManagerCompat.from(this).cancel(NID);
            return;
        }
        if (!"call".equals(type)) return;
        String name = d.get("name") != null ? d.get("name") : "Ailemiz";
        String callId = d.get("call") != null ? d.get("call") : "";
        boolean video = "1".equals(d.get("video"));
        showCall(name, callId, video);
    }

    private void showCall(String name, String callId, boolean video) {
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

        // "Aç" düğmesi: doğrudan cevapla (kullanıcının açık onayı).
        Intent answer = new Intent(this, LauncherActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .putExtra("answer", callId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent answerPI = PendingIntent.getActivity(this, 1, answer,
                PendingIntent.FLAG_UPDATE_CURRENT | pf);

        // Tam ekran / gövdeye dokunma: uygulamayı açıp ÇALAN ekranı göster, otomatik cevaplama.
        // Böylece telefon kilitliyken arama kendiliğinden açılmaz; kullanıcı ekranda onaylar.
        Intent open = new Intent(this, LauncherActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPI = PendingIntent.getActivity(this, 3, open,
                PendingIntent.FLAG_UPDATE_CURRENT | pf);

        Intent decline = new Intent(this, CallActionReceiver.class)
                .setAction("decline").putExtra("call", callId);
        PendingIntent declinePI = PendingIntent.getBroadcast(this, 2, decline,
                PendingIntent.FLAG_UPDATE_CURRENT | pf);

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CH)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(name)
                .setContentText(video ? "Görüntülü arama" : "Sesli arama")
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setOngoing(true)
                .setAutoCancel(false)
                .setTimeoutAfter(60000) // güvenlik: iptal mesajı gelmezse 60 sn sonra kendiliğinden kapansın
                .setFullScreenIntent(openPI, true);

        if (Build.VERSION.SDK_INT >= 31) {
            Person caller = new Person.Builder().setName(name).build();
            b.setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, declinePI, answerPI));
        } else {
            b.addAction(0, "Reddet", declinePI);
            b.addAction(0, "Aç", answerPI);
            b.setContentIntent(openPI);
        }
        nm.notify(NID, b.build());
    }
}
