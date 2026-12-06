package se.boleoai.winesnap.emulator;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.util.Collections;

public final class PreviewActivity extends Activity {
    private static final String PREVIEW = "http://10.0.2.2:5328/login";

    private static boolean isOrigin(Uri uri, String host, int port) {
        return "http".equals(uri.getScheme()) && host.equals(uri.getHost())
            && uri.getPort() == port && uri.getUserInfo() == null;
    }

    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        final boolean isolated = "se.boleoai.winesnap.dev11probe".equals(getPackageName())
            || "se.boleoai.winesnap.emulatordemo".equals(getPackageName());
        if (isolated) {
            WebView.setWebContentsDebuggingEnabled(true);
            ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
                @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                    return blocked();
                }
            });
        }
        WebView view = new WebView(this);
        view.setBackgroundColor(Color.rgb(17, 17, 19));
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView web, WebResourceRequest request) {
                return !pageOrigin(request.getUrl());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView web, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (pageOrigin(url) || (isolated && !request.isForMainFrame() && isOrigin(url, "127.0.0.1", 54323))
                    || "data".equals(url.getScheme()) || "blob".equals(url.getScheme())) return null;
                return blocked();
            }

            private boolean pageOrigin(Uri url) {
                return isolated ? isOrigin(url, "127.0.0.1", 5329) : isOrigin(url, "10.0.2.2", 5328);
            }
        });
        setContentView(view);
        view.loadUrl(isolated ? "about:blank" : PREVIEW);
    }
}
