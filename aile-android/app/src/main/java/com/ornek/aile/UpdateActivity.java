package com.ornek.aile;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

// Uygulama açılınca, yeni sürüm varsa gösterilen tam ekran "Güncelle" penceresi.
// Push bildirimi gözden kaçsa bile kullanıcı burada güncellemeyi görür.
public class UpdateActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        final String url = getIntent().getStringExtra("url");

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#FFF7F2"));
        int p = dp(28);
        root.setPadding(p, p, p, p);

        TextView title = new TextView(this);
        title.setText("Güncelleme hazır");
        title.setTextSize(26);
        title.setTextColor(Color.parseColor("#1A1A1A"));
        title.setGravity(Gravity.CENTER);

        TextView msg = new TextView(this);
        msg.setText("Ailemiz'in yeni sürümü var. Şimdi güncellemek ister misiniz?");
        msg.setTextSize(17);
        msg.setTextColor(Color.parseColor("#555555"));
        msg.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams mp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mp.topMargin = dp(18);
        mp.bottomMargin = dp(32);
        msg.setLayoutParams(mp);

        Button update = new Button(this);
        update.setText("Güncelle");
        update.setTextColor(Color.WHITE);
        update.setBackgroundColor(Color.parseColor("#E8572A"));
        update.setTextSize(18);
        LinearLayout.LayoutParams up = new LinearLayout.LayoutParams(dp(220), dp(56));
        up.bottomMargin = dp(14);
        update.setLayoutParams(up);

        Button later = new Button(this);
        later.setText("Sonra");
        later.setTextColor(Color.parseColor("#555555"));
        later.setBackgroundColor(Color.parseColor("#EDE3DC"));
        later.setTextSize(16);
        later.setLayoutParams(new LinearLayout.LayoutParams(dp(220), dp(48)));

        root.addView(title);
        root.addView(msg);
        root.addView(update);
        root.addView(later);
        setContentView(root);

        update.setOnClickListener(v -> {
            sendBroadcast(new Intent(this, UpdateInstallReceiver.class)
                    .setAction("install").putExtra("url", url));
            finish();
        });
        later.setOnClickListener(v -> finish());
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }
}
