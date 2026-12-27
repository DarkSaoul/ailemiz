package com.ornek.aile;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationManagerCompat;

// Telefon KİLİTLİYKEN bile kilit ekranının üstünde görünen, tam ekran "gelen arama" ekranı.
// Gelen arama bildiriminin tam ekran niyeti (full-screen intent) bu ekranı açar.
// "Aç"a basılınca kilit kaldırılır ve web uygulaması otomatik cevaplama ile açılır.
public class IncomingCallActivity extends Activity {
    public static final String ACTION_CALL_END = "com.ornek.aile.CALL_END";
    private String callId = "";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable timeout;
    private BroadcastReceiver endReceiver;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Kilit ekranının üstünde göster ve ekranı uyandır.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        setContentView(buildUi());
        applyIntent(getIntent());

        // Güvenlik: 60 sn içinde cevaplanmazsa ekranı kapat.
        timeout = new Runnable() {
            @Override public void run() { finish(); }
        };
        handler.postDelayed(timeout, 60000);

        // Arayan kapatınca (callend) bu ekranı kendiliğinden kapat.
        endReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) {
                String ended = i.getStringExtra("call");
                if (ended == null || ended.isEmpty() || ended.equals(callId)) finish();
            }
        };
        IntentFilter f = new IntentFilter(ACTION_CALL_END);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(endReceiver, f, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(endReceiver, f);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        applyIntent(intent);
    }

    private void applyIntent(Intent intent) {
        if (intent == null) return;
        String name = intent.getStringExtra("name");
        boolean video = intent.getBooleanExtra("video", false);
        callId = intent.getStringExtra("call") != null ? intent.getStringExtra("call") : "";
        if (nameView != null) nameView.setText(name != null ? name : "Ailemiz");
        if (subView != null) subView.setText(video ? "Görüntülü arama" : "Sesli arama");
        loadAvatarAsync(intent.getStringExtra("avatar"));
    }

    // Profil resmini arka planda indirip (varsa) emoji yerine gösterir.
    private void loadAvatarAsync(final String avId) {
        if (avId == null || avId.isEmpty() || avatarImg == null) return;
        new Thread(new Runnable() {
            @Override public void run() {
                final android.graphics.Bitmap bmp = AileFcmService.circle(AileFcmService.loadAvatar(avId));
                if (bmp == null) return;
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        avatarImg.setImageBitmap(bmp);
                        avatarImg.setVisibility(View.VISIBLE);
                        if (avatarEmoji != null) avatarEmoji.setVisibility(View.GONE);
                    }
                });
            }
        }).start();
    }

    private TextView nameView, subView, avatarEmoji;
    private ImageView avatarImg;

    private View buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackgroundColor(Color.parseColor("#102E36"));
        int pad = dp(28);
        root.setPadding(pad, dp(72), pad, dp(48));

        subView = new TextView(this);
        subView.setText("Gelen arama");
        subView.setTextColor(Color.parseColor("#9FC0BF"));
        subView.setTextSize(16);
        subView.setGravity(Gravity.CENTER);
        root.addView(subView);

        // Profil resmi / emoji rozeti (resim varsa onu, yoksa emojiyi gösterir)
        FrameLayout badge = new FrameLayout(this);
        LinearLayout.LayoutParams ap = new LinearLayout.LayoutParams(dp(130), dp(130));
        ap.topMargin = dp(40);
        badge.setLayoutParams(ap);

        avatarEmoji = new TextView(this);
        avatarEmoji.setText("📞");
        avatarEmoji.setTextSize(54);
        avatarEmoji.setGravity(Gravity.CENTER);
        avatarEmoji.setBackground(circle(Color.parseColor("#E8572A")));
        avatarEmoji.setLayoutParams(new FrameLayout.LayoutParams(dp(130), dp(130)));
        badge.addView(avatarEmoji);

        avatarImg = new ImageView(this);
        avatarImg.setLayoutParams(new FrameLayout.LayoutParams(dp(130), dp(130)));
        avatarImg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        avatarImg.setVisibility(View.GONE);
        badge.addView(avatarImg);

        root.addView(badge);

        nameView = new TextView(this);
        nameView.setText("Ailemiz");
        nameView.setTextColor(Color.WHITE);
        nameView.setTextSize(30);
        nameView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams np = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        np.topMargin = dp(28);
        nameView.setLayoutParams(np);
        root.addView(nameView);

        // Boşluk doldurucu
        View spacer = new View(this);
        spacer.setLayoutParams(new LinearLayout.LayoutParams(0, 0, 1f));
        root.addView(spacer);

        // Butonlar yan yana
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams rp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        row.setLayoutParams(rp);

        Button decline = bigButton("Reddet", Color.parseColor("#E23B3B"));
        decline.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { reject(); }
        });
        Button accept = bigButton("Aç", Color.parseColor("#2BB673"));
        accept.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { accept(); }
        });

        LinearLayout.LayoutParams bl = new LinearLayout.LayoutParams(dp(130), dp(64));
        bl.rightMargin = dp(18);
        decline.setLayoutParams(bl);
        LinearLayout.LayoutParams br = new LinearLayout.LayoutParams(dp(130), dp(64));
        accept.setLayoutParams(br);

        row.addView(decline);
        row.addView(accept);
        root.addView(row);
        return root;
    }

    private void accept() {
        cancelAll();
        KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
        if (km != null && km.isKeyguardLocked()
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            km.requestDismissKeyguard(this, null);
        }
        Intent open = new Intent(this, LauncherActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .putExtra("answer", callId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(open);
        finish();
    }

    private void reject() {
        cancelAll();
        Intent decline = new Intent(this, CallActionReceiver.class)
                .setAction("decline").putExtra("call", callId);
        sendBroadcast(decline);
        finish();
    }

    private void cancelAll() {
        NotificationManagerCompat.from(this).cancel(AileFcmService.NID);
    }

    @Override
    protected void onDestroy() {
        if (timeout != null) handler.removeCallbacks(timeout);
        if (endReceiver != null) {
            try { unregisterReceiver(endReceiver); } catch (Exception e) { /* yok say */ }
        }
        super.onDestroy();
    }

    // --- küçük yardımcılar ---
    private Button bigButton(String text, int color) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(17);
        android.graphics.drawable.GradientDrawable g = new android.graphics.drawable.GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(32));
        b.setBackground(g);
        return b;
    }

    private android.graphics.drawable.GradientDrawable circle(int color) {
        android.graphics.drawable.GradientDrawable g = new android.graphics.drawable.GradientDrawable();
        g.setShape(android.graphics.drawable.GradientDrawable.OVAL);
        g.setColor(color);
        return g;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
