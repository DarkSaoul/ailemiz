package com.ornek.aile;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

// Uygulama açılınca, yeni sürüm varsa gösterilen tam ekran "Güncelle" penceresi.
// "Güncelle" APK'yı indirip kurulum penceresini doğrudan açar (UpdateInstallReceiver).
public class UpdateActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        final String url = getIntent().getStringExtra("url");

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#102E36"));
        int pad = dp(32);
        root.setPadding(pad, pad, pad, pad);

        TextView icon = new TextView(this);
        icon.setText("⬆️");
        icon.setTextSize(60);
        icon.setGravity(Gravity.CENTER);
        root.addView(icon);

        TextView title = new TextView(this);
        title.setText("Güncelleme hazır");
        title.setTextSize(26);
        title.setTextColor(Color.WHITE);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(wrap(), wrap());
        tp.topMargin = dp(16);
        title.setLayoutParams(tp);
        root.addView(title);

        TextView msg = new TextView(this);
        msg.setText("Ailemiz'in yeni sürümü hazır. Güncelle'ye dokunun; indirip kurulumu başlatır.");
        msg.setTextSize(16);
        msg.setTextColor(Color.parseColor("#9FC0BF"));
        msg.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams mp = new LinearLayout.LayoutParams(dp(300), wrap());
        mp.topMargin = dp(12);
        mp.bottomMargin = dp(36);
        msg.setLayoutParams(mp);
        root.addView(msg);

        Button update = new Button(this);
        update.setText("Güncelle");
        update.setAllCaps(false);
        update.setTextColor(Color.WHITE);
        update.setTextSize(18);
        update.setBackground(pill(Color.parseColor("#E8572A")));
        LinearLayout.LayoutParams up = new LinearLayout.LayoutParams(dp(260), dp(58));
        up.bottomMargin = dp(14);
        update.setLayoutParams(up);
        root.addView(update);

        Button later = new Button(this);
        later.setText("Sonra");
        later.setAllCaps(false);
        later.setTextColor(Color.parseColor("#9FC0BF"));
        later.setTextSize(16);
        later.setBackground(pill(Color.parseColor("#1C3A42")));
        later.setLayoutParams(new LinearLayout.LayoutParams(dp(260), dp(50)));
        root.addView(later);

        setContentView(root);

        update.setOnClickListener(v -> {
            sendBroadcast(new Intent(this, UpdateInstallReceiver.class)
                    .setAction("install").putExtra("url", url));
            finish();
        });
        later.setOnClickListener(v -> finish());
    }

    private GradientDrawable pill(int color) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(29));
        return g;
    }

    private int wrap() { return LinearLayout.LayoutParams.WRAP_CONTENT; }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }
}
