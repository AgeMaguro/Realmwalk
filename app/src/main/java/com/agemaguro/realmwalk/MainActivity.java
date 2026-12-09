package com.agemaguro.realmwalk;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

/**
 * Full-screen portrait WebView that runs Realmwalk from assets/index.html.
 * Map data (Overpass API, hosts in MAP_HOSTS) is fetched by Java through the RealmApp.overpass bridge;
 * the page itself may also reach those hosts, and every other web request is blocked. The updater (Java) reads this repo's GitHub releases.
 * Back button -> window.onBack() in the game; if it returns false the app closes.
 * JavaScript console messages go to logcat (tag "Realmwalk").
 */
public class MainActivity extends Activity {
    private static final String TAG = "Realmwalk";
    private static final String HOME = "file:///android_asset/";
    private static final String[] MAP_HOSTS = {
            "overpass-api.de", "overpass.kumi.systems", "maps.mail.ru", "overpass.private.coffee"};

    private WebView web;
    private Updater updater;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        int bg = Color.rgb(0x1b, 0x14, 0x0c);

        updater = new Updater(this);
        web = new WebView(this);
        web.setBackgroundColor(bg);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);                    // saved game and map cache
        s.setDatabaseEnabled(true);
        s.setTextZoom(100);                              // ignore system font scaling so the HUD fits
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);                     // only the app's own page (android_asset still works)
        s.setUserAgentString(s.getUserAgentString() + " RealmwalkApp/" + versionName());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (url.startsWith(HOME)) return false;
                Log.w(TAG, "Blocked navigation to " + url);
                return true;
            }

            // Only map-data hosts are reachable from the page.
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (!(url.startsWith("http:") || url.startsWith("https:"))) return null;
                String host = req.getUrl().getHost();
                if (host != null) for (String h : MAP_HOSTS) if (host.equals(h)) return null;
                Log.w(TAG, "Blocked request to " + url);
                return new WebResourceResponse("text/plain", "utf-8", null);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Log.e(TAG, "WebView renderer gone (crashed=" + detail.didCrash() + "), restarting");
                if (web != null) { web.destroy(); web = null; }
                recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                String line = m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")";
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.e(TAG, line);
                else if (m.messageLevel() == ConsoleMessage.MessageLevel.WARNING) Log.w(TAG, line);
                else Log.d(TAG, line);
                return true;
            }
        });
        // Bridge for the title screen's "Check for updates" button
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void checkForUpdate(boolean userAsked) { updater.check(userAsked); }
            @JavascriptInterface public void installUpdate() { updater.install(); }
            @JavascriptInterface public void openUpdateInBrowser() { updater.openInBrowser(); }
            @JavascriptInterface public String version() { return updater.currentName(); }
            @JavascriptInterface public void overpass(String id, String url, String query) { fetchMap(id, url, query); }
        }, "RealmApp");
        setContentView(web);
        goImmersive();
        handleInstallIntent(getIntent());

        if (state != null && web.restoreState(state) != null) return;
        web.loadUrl(HOME + "index.html");
    }

    // ---------- map data ----------
    /**
     * POSTs an Overpass query from Java (no WebView CORS limits; sends an app User-Agent, which the Overpass servers
     * ask for) and hands the answer back with window.__ovp(id, httpStatus, text). Status 0 = network error (text = why).
     */
    private void fetchMap(final String id, final String url, final String query) {
        new Thread(() -> {
            int status = 0;
            String text;
            HttpURLConnection c = null;
            try {
                URL u = new URL(url);
                boolean allowed = false;
                for (String h : MAP_HOSTS) if (h.equals(u.getHost())) allowed = true;
                if (!allowed || !"https".equals(u.getProtocol())) throw new Exception("host not allowed");
                c = (HttpURLConnection) u.openConnection();
                c.setConnectTimeout(20000);
                c.setReadTimeout(80000);
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("User-Agent", "Realmwalk/" + versionName() + " (Android game; https://github.com/AgeMaguro/Realmwalk)");
                c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=utf-8");
                c.setRequestProperty("Accept", "application/json");
                byte[] body = ("data=" + URLEncoder.encode(query, "UTF-8")).getBytes("UTF-8");
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream os = c.getOutputStream()) { os.write(body); }
                status = c.getResponseCode();
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                if (in != null) {
                    byte[] b = new byte[65536];
                    int n;
                    while ((n = in.read(b)) > 0) buf.write(b, 0, n);
                    in.close();
                }
                text = buf.toString("UTF-8");
            } catch (Exception e) {
                status = 0;
                String m = e.getClass().getSimpleName() + (e.getMessage() != null ? ": " + e.getMessage() : "");
                text = m.length() > 160 ? m.substring(0, 160) : m;
                Log.w(TAG, "Map request failed: " + text);
            } finally {
                if (c != null) c.disconnect();
            }
            if (status != 200) Log.w(TAG, "Map server " + url + " answered " + status);
            sendToPage("window.__ovp && window.__ovp(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(text) + ")");
        }).start();
    }

    // ---------- updates ----------
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleInstallIntent(intent);
    }

    private void handleInstallIntent(Intent i) {
        if (i != null && Updater.ACTION_INSTALL_STATUS.equals(i.getAction()) && updater != null) updater.onInstallStatus(i);
    }

    /** Runs a line of JavaScript in the game page (from any thread). */
    void sendToPage(final String js) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }

    // ---------- full screen ----------
    @SuppressWarnings("deprecation")
    private void goImmersive() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) goImmersive();
    }

    private String versionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (Exception e) { return "?"; }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    /** Back button: the game decides (close a panel, go to title). On the title screen it closes the app. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("window.onBack ? onBack() : false", handled -> {
            if (!"true".equals(handled)) MainActivity.super.onBackPressed();
        });
    }

    /** Switching apps saves the game. */
    @Override
    protected void onPause() {
        if (web != null) {
            web.evaluateJavascript("window.dispatchEvent(new Event('blur'))", null);
            web.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        goImmersive();
    }
}
