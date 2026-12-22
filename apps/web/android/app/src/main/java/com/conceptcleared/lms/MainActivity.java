package com.conceptcleared.lms;

import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

public class MainActivity extends BridgeActivity {
    private static final String ALLOWED_AUTH_BRIDGE_PREFIX = "https://conceptcleared.vercel.app/";
    private static final Set<String> EXTERNAL_APP_SCHEMES = new HashSet<>(
        Arrays.asList("upi", "tez", "gpay", "phonepe", "paytmmp", "bhim", "credpay", "whatsapp", "mailto", "tel")
    );

    private String pendingAuthCode = null;
    private boolean bridgeConfigured = false;

    public class NativeAuthBridge {
        @JavascriptInterface
        public void openExternalAuth(final String url) {
            if (url == null || !url.startsWith(ALLOWED_AUTH_BRIDGE_PREFIX)) {
                return;
            }
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                    Toast.makeText(MainActivity.this, "No browser app found to sign in.", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void openUpiUrl(final String url) {
            if (url == null || url.trim().isEmpty()) {
                return;
            }
            runOnUiThread(() -> launchExternalOrUpiUrl(url.trim()));
        }

        @JavascriptInterface
        public void openPdfBase64(final String base64Pdf, final String fileName) {
            if (base64Pdf == null || base64Pdf.isEmpty()) {
                return;
            }
            new Thread(() -> {
                try {
                    byte[] pdfBytes = Base64.decode(base64Pdf, Base64.DEFAULT);
                    if (pdfBytes.length < 5
                            || pdfBytes[0] != '%'
                            || pdfBytes[1] != 'P'
                            || pdfBytes[2] != 'D'
                            || pdfBytes[3] != 'F'
                            || pdfBytes[4] != '-') {
                        runOnUiThread(() ->
                            Toast.makeText(MainActivity.this, "Invalid PDF document received.", Toast.LENGTH_SHORT).show()
                        );
                        return;
                    }

                    String rawName = (fileName == null || fileName.trim().isEmpty()) ? "ConceptCleared_Notes.pdf" : fileName;
                    String safeName = rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
                    if (!safeName.toLowerCase(Locale.US).endsWith(".pdf")) {
                        safeName = safeName + ".pdf";
                    }

                    File pdfDir = new File(getCacheDir(), "pdfs");
                    if (!pdfDir.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        pdfDir.mkdirs();
                    }
                    File outFile = new File(pdfDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(pdfBytes);
                        fos.flush();
                    }

                    Uri contentUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        outFile
                    );

                    Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                    viewIntent.setDataAndType(contentUri, "application/pdf");
                    viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

                    runOnUiThread(() -> {
                        try {
                            startActivity(Intent.createChooser(viewIntent, "Open Study PDF"));
                        } catch (ActivityNotFoundException e) {
                            Toast.makeText(
                                MainActivity.this,
                                "Please install a PDF reader app (e.g., Google PDF Viewer or Adobe Acrobat) to open this file.",
                                Toast.LENGTH_LONG
                            ).show();
                        }
                    });
                } catch (Exception e) {
                    runOnUiThread(() ->
                        Toast.makeText(MainActivity.this, "Unable to open PDF on this device.", Toast.LENGTH_SHORT).show()
                    );
                }
            }).start();
        }
    }

    private boolean launchExternalOrUpiUrl(String urlStr) {
        if (urlStr == null || urlStr.isEmpty()) return false;
        Uri uri = Uri.parse(urlStr);
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";

        // 1. Android intent:// URIs (used by Cashfree, PhonePe, Google Pay, and Paytm web checkouts)
        if ("intent".equals(scheme)) {
            try {
                Intent intent = Intent.parseUri(urlStr, Intent.URI_INTENT_SCHEME);
                if (intent != null) {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    try {
                        startActivity(intent);
                        return true;
                    } catch (ActivityNotFoundException notInstalled) {
                        String fallbackUrl = intent.getStringExtra("browser_fallback_url");
                        if (fallbackUrl != null && !fallbackUrl.isEmpty() && getBridge() != null && getBridge().getWebView() != null) {
                            getBridge().getWebView().loadUrl(fallbackUrl);
                            return true;
                        }
                        // Try generic UPI chooser if the specific requested UPI package is not installed
                        if ("upi".equalsIgnoreCase(intent.getScheme()) && intent.getData() != null) {
                            Intent genericUpi = new Intent(Intent.ACTION_VIEW, intent.getData());
                            genericUpi.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            try {
                                startActivity(Intent.createChooser(genericUpi, "Pay with UPI App"));
                                return true;
                            } catch (ActivityNotFoundException ignored) {
                                // Fall through to toast below
                            }
                        }
                        Toast.makeText(
                            MainActivity.this,
                            "Selected UPI app is not installed. Please choose another UPI app or scan the QR.",
                            Toast.LENGTH_LONG
                        ).show();
                        return true;
                    }
                }
            } catch (Exception ignored) {
                return true;
            }
        }

        // 2. Direct UPI & external app schemes (upi://, tez://, gpay://, phonepe://, paytmmp://, bhim://, credpay://)
        if (EXTERNAL_APP_SCHEMES.contains(scheme)) {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if ("upi".equals(scheme)) {
                    startActivity(Intent.createChooser(intent, "Pay with UPI App"));
                } else {
                    startActivity(intent);
                }
            } catch (ActivityNotFoundException e) {
                Toast.makeText(
                    MainActivity.this,
                    "No UPI app found on this device. Please install GPay, PhonePe, or Paytm.",
                    Toast.LENGTH_LONG
                ).show();
            }
            return true;
        }

        return false;
    }

    private void enforceScreenProtection() {
        if (getWindow() != null) {
            getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE
            );
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            setRecentsScreenshotEnabled(false);
        }
        boolean isDebuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (!isDebuggable) {
            WebView.setWebContentsDebuggingEnabled(false);
        }
    }

    private void configureWebViewBridge() {
        if (bridgeConfigured || getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        WebView webView = getBridge().getWebView();
        webView.addJavascriptInterface(new NativeAuthBridge(), "ConceptClearedNative");

        // Wrap Capacitor's BridgeWebViewClient so intent:// and upi:// links always open UPI apps reliably
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request != null && request.getUrl() != null) {
                    if (launchExternalOrUpiUrl(request.getUrl().toString())) {
                        return true;
                    }
                }
                return super.shouldOverrideUrlLoading(view, request);
            }
        });

        // Support direct HTTPS PDF / file downloads (e.g. Supabase signed watermarked PDF links)
        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url == null || !url.startsWith("https://")) {
                return;
            }
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                String fileName = URLUtil.guessFileName(url, contentDisposition, mimetype);
                req.setMimeType(mimetype);
                req.addRequestHeader("User-Agent", userAgent);
                req.setTitle(fileName);
                req.setDescription("Downloading ConceptCleared Study Material");
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm != null) {
                    dm.enqueue(req);
                    Toast.makeText(MainActivity.this, "Downloading " + fileName + "...", Toast.LENGTH_SHORT).show();
                }
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                } catch (Exception ignored) {
                    // Ignore
                }
            }
        });

        bridgeConfigured = true;
    }

    private void captureAuthDeepLink(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        if ("conceptcleared".equalsIgnoreCase(data.getScheme()) && "auth-callback".equalsIgnoreCase(data.getHost())) {
            String code = data.getQueryParameter("code");
            if (code != null && code.matches("^[A-Za-z0-9_-]{20,160}$")) {
                pendingAuthCode = code;
                setIntent(new Intent());
                deliverPendingAuthCode();
            }
        }
    }

    private void deliverPendingAuthCode() {
        if (pendingAuthCode == null || getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final String code = pendingAuthCode;
        pendingAuthCode = null;
        final String targetUrl = ALLOWED_AUTH_BRIDGE_PREFIX + "login?appCode=" + Uri.encode(code);
        getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(targetUrl));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        enforceScreenProtection();
        super.onCreate(savedInstanceState);
        enforceScreenProtection();
        configureWebViewBridge();
        captureAuthDeepLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        enforceScreenProtection();
        captureAuthDeepLink(intent);
    }

    @Override
    public void onAttachedToWindow() {
        super.onAttachedToWindow();
        enforceScreenProtection();
    }

    @Override
    public void onStart() {
        super.onStart();
        enforceScreenProtection();
        configureWebViewBridge();
        deliverPendingAuthCode();
    }

    @Override
    public void onResume() {
        super.onResume();
        enforceScreenProtection();
        configureWebViewBridge();
        deliverPendingAuthCode();
    }

    @Override
    protected void onPostResume() {
        super.onPostResume();
        enforceScreenProtection();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        enforceScreenProtection();
    }
}
