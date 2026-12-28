package com.ornek.aile;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.ArrayList;
import java.util.List;

// Uygulamanın TAMAMINI APK'nın içinde çalıştıran WebView ekranı.
// Artık TWA/Chrome sekmesi kullanılmıyor: her telefonda aynı şekilde, adres çubuğu
// olmadan, uygulamanın içinde açılır. Görüntülü/sesli arama için kamera-mikrofon izni,
// (isteğe bağlı) konum paylaşımı, fotoğraf seçici ve kalıcı oturum çerezi burada yönetilir.
// Yakınlaştırma (pinch-zoom) ve sistem yazı tipi büyütmesi kapatılır.
public class WebAppActivity extends Activity {

    private static final int REQ_INITIAL = 1001; // açılışta kamera+mikrofon
    private static final int REQ_WEBRTC  = 1002; // arama anında istenen izin
    private static final int REQ_GEO     = 1003; // konum izni
    private static final int REQ_FILE    = 2001; // dosya/fotoğraf seçici

    private WebView web;
    private String appHost;

    private PermissionRequest pendingRtc;
    private GeolocationPermissions.Callback pendingGeoCb;
    private String pendingGeoOrigin;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Durum çubuğu: krem zemin + koyu ikonlar (uygulama başlığıyla uyumlu).
        getWindow().setStatusBarColor(Color.parseColor("#FFF6E9"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        String base = getString(R.string.launchUrl);
        appHost = Uri.parse(base).getHost();

        web = new WebView(this);
        web.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setBackgroundColor(Color.parseColor("#FFF6E9"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // arama sesi/görüntüsü dokunmadan başlasın
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        // Yakınlaştırmayı kapat (bazı telefonlarda pinch-zoom açık kalıyordu).
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100); // sistemdeki büyük yazı tipi ayarı arayüzü bozmasın
        s.setUserAgentString(s.getUserAgentString() + " AilemizApp");

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override public void run() { grantMedia(request); }
                });
            }
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (hasPerm(Manifest.permission.ACCESS_FINE_LOCATION)) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingGeoOrigin = origin;
                    pendingGeoCb = callback;
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION}, REQ_GEO);
                }
            }
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        // APK güncellemesi web'den tetiklenirse native kurulum ekranına ver.
        web.setDownloadListener((url, ua, contentDisposition, mimetype, contentLength) -> {
            if (url != null && (url.endsWith(".apk")
                    || (mimetype != null && mimetype.contains("android.package-archive")))) {
                startActivity(new Intent(this, UpdateActivity.class)
                        .putExtra("url", url).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
            } else if (url != null) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception e) { /* yok say */ }
            }
        });

        // Açılışta kamera + mikrofon izni (tek seferlik), arama anında takılmasın diye.
        ensureCallPermissions();

        web.loadUrl(urlFromIntent(getIntent(), base));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // Aramayı cevapla gibi yeni bir hedef geldiyse onu yükle (ör. ?answer=...).
        if (web != null) web.loadUrl(urlFromIntent(intent, getString(R.string.launchUrl)));
    }

    private String urlFromIntent(Intent intent, String fallback) {
        if (intent != null && intent.getData() != null) return intent.getData().toString();
        return fallback;
    }

    // Aynı siteyse WebView'de aç; farklı site/şema (tel:, mailto:, dış bağlantı) sistem uygulamasına gitsin.
    private boolean handleUrl(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (("http".equals(scheme) || "https".equals(scheme))
                && appHost != null && appHost.equalsIgnoreCase(host)) {
            return false; // uygulamanın kendi sayfası: WebView'de kalsın
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception e) { /* açacak uygulama yok: yok say */ }
        return true;
    }

    private boolean hasPerm(String p) {
        return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED;
    }

    private void ensureCallPermissions() {
        List<String> need = new ArrayList<>();
        if (!hasPerm(Manifest.permission.CAMERA)) need.add(Manifest.permission.CAMERA);
        if (!hasPerm(Manifest.permission.RECORD_AUDIO)) need.add(Manifest.permission.RECORD_AUDIO);
        if (!need.isEmpty()) requestPermissions(need.toArray(new String[0]), REQ_INITIAL);
    }

    // WebRTC'nin istediği kamera/mikrofon kaynaklarını, Android izinleri de tamsa ver.
    private void grantMedia(PermissionRequest request) {
        boolean wantCam = false, wantMic = false;
        for (String r : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantCam = true;
            else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantMic = true;
        }
        boolean camOk = !wantCam || hasPerm(Manifest.permission.CAMERA);
        boolean micOk = !wantMic || hasPerm(Manifest.permission.RECORD_AUDIO);
        if (camOk && micOk) {
            request.grant(request.getResources());
            return;
        }
        List<String> need = new ArrayList<>();
        if (wantCam && !camOk) need.add(Manifest.permission.CAMERA);
        if (wantMic && !micOk) need.add(Manifest.permission.RECORD_AUDIO);
        pendingRtc = request;
        requestPermissions(need.toArray(new String[0]), REQ_WEBRTC);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        boolean allGranted = grantResults.length > 0;
        for (int g : grantResults) if (g != PackageManager.PERMISSION_GRANTED) allGranted = false;

        if (requestCode == REQ_WEBRTC && pendingRtc != null) {
            if (allGranted) pendingRtc.grant(pendingRtc.getResources());
            else pendingRtc.deny();
            pendingRtc = null;
        } else if (requestCode == REQ_GEO && pendingGeoCb != null) {
            pendingGeoCb.invoke(pendingGeoOrigin, allGranted, false);
            pendingGeoCb = null;
            pendingGeoOrigin = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE) {
            if (filePathCallback == null) return;
            Uri[] result = (resultCode == RESULT_OK && data != null)
                    ? WebChromeClient.FileChooserParams.parseResult(resultCode, data)
                    : null;
            filePathCallback.onReceiveValue(result);
            filePathCallback = null;
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.loadUrl("about:blank");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
