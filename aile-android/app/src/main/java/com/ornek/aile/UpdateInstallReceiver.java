package com.ornek.aile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

// "Güncelleme hazır" bildirimine dokununca: APK'yı indirir ve sistem kurulum ekranını açar.
public class UpdateInstallReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(final Context ctx, Intent it) {
        NotificationManagerCompat.from(ctx).cancel(Updater.NID);
        final String url = it.getStringExtra("url");
        if (url == null || url.isEmpty()) return;
        toast(ctx, "Güncelleme indiriliyor…");
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    File out = new File(ctx.getCacheDir(), "update.apk");
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(60000);
                    InputStream in = c.getInputStream();
                    FileOutputStream fo = new FileOutputStream(out);
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) fo.write(buf, 0, n);
                    fo.close();
                    in.close();
                    c.disconnect();
                    Uri uri = FileProvider.getUriForFile(ctx, ctx.getString(R.string.providerAuthority), out);
                    Intent ins = new Intent(Intent.ACTION_VIEW);
                    ins.setDataAndType(uri, "application/vnd.android.package-archive");
                    ins.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(ins);
                } catch (Exception e) {
                    toast(ctx, "Güncelleme indirilemedi");
                }
            }
        }).start();
    }

    private void toast(final Context ctx, final String msg) {
        new Handler(Looper.getMainLooper()).post(new Runnable() {
            @Override public void run() { Toast.makeText(ctx, msg, Toast.LENGTH_SHORT).show(); }
        });
    }
}
