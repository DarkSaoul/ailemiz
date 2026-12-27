package com.ornek.aile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationManagerCompat;
import java.net.HttpURLConnection;
import java.net.URL;

// "Reddet"e basınca: bildirimi kapat ve sunucuya haber ver ki çalma dursun, arayan "açamıyor" görsün.
public class CallActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        NotificationManagerCompat.from(c).cancel(AileFcmService.NID);
        final String call = i.getStringExtra("call");
        final String token = c.getSharedPreferences("aile", Context.MODE_PRIVATE).getString("fcm", "");
        if (call == null || call.isEmpty() || token == null || token.isEmpty()) return;
        final String body = "{\"call\":\"" + call + "\",\"token\":\"" + token + "\",\"action\":\"decline\"}";
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    HttpURLConnection con = (HttpURLConnection) new URL("https://ornek.com/aile/api/pushaction").openConnection();
                    con.setConnectTimeout(8000);
                    con.setReadTimeout(8000);
                    con.setRequestMethod("POST");
                    con.setDoOutput(true);
                    con.setRequestProperty("Content-Type", "application/json");
                    con.setRequestProperty("X-Aile", "1");
                    con.getOutputStream().write(body.getBytes("UTF-8"));
                    con.getResponseCode();
                    con.disconnect();
                } catch (Exception e) { /* yok say */ }
            }
        }).start();
    }
}
