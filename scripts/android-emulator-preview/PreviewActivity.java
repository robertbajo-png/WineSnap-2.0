package se.boleoai.winesnap.emulator;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.util.Collections;

public final class PreviewActivity extends Activity {
    private static final String PREVIEW = "http://10.0.2.2:5328/login";

    private static boolean ownedPreview(Uri uri) {
        return "http".equals(uri.getScheme()) && "10.0.2.2".equals(uri.getHost())
            && uri.getPort() == 5328 && uri.getUserInfo() == null;
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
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
                return !ownedPreview(request.getUrl());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView web, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (ownedPreview(url) || "data".equals(url.getScheme()) || "blob".equals(url.getScheme())) return null;
                return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        setContentView(view);
        view.loadUrl(PREVIEW);
    }
}
