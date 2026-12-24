#!/usr/bin/env node
/**
 * Applies production Android native hardening to `apps/web/android`:
 *  1. Full-lifecycle hardware FLAG_SECURE + Android 13+ setRecentsScreenshotEnabled(false)
 *     + release-mode WebView debugging lock.
 *  2. Chrome-mediated Google Sign-In bridge (`ConceptClearedNative.openExternalAuth`
 *     + `conceptcleared://auth-callback` deep link).
 *  3. Reliable UPI intent launcher (`upi://`, `tez://`, `gpay://`, `phonepe://`,
 *     `paytmmp://`, `bhim://`, `credpay://`, `intent://`), Gallery QR saver (`saveQrBase64`),
 *     and Android 11+ `<queries>` manifest declarations.
 *  4. Native FileProvider PDF opener (`ConceptClearedNative.openPdfBase64`) + DownloadManager hook
 *     so watermarked Course PDFs and Master PDFs always open cleanly inside the Android APK.
 *
 * Run via:
 *   npm --workspace=apps/web run android:secure
 */
import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'android');
if (!fs.existsSync(androidRoot)) {
  console.error('Android project folder not found at:', androidRoot);
  console.error('Run `npx cap add android` inside apps/web first, then re-run `npm run android:secure`.');
  process.exit(1);
}

function findFiles(dir, predicate, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findFiles(full, predicate, out);
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

const javaSrcRoot = path.join(androidRoot, 'app', 'src', 'main', 'java');
const mainActivities = fs.existsSync(javaSrcRoot)
  ? findFiles(javaSrcRoot, (f) => /MainActivity\.(java|kt)$/.test(f))
  : [];

if (mainActivities.length === 0) {
  console.error('Could not locate MainActivity.java or MainActivity.kt under', javaSrcRoot);
  process.exit(1);
}

for (const activityPath of mainActivities) {
  const src = fs.readFileSync(activityPath, 'utf8');

  if (activityPath.endsWith('.java')) {
    const pkgMatch = src.match(/^package\s+([^;]+);/m);
    const pkgLine = pkgMatch ? pkgMatch[0] : 'package com.conceptcleared.lms;';
    const patched = `${pkgLine}

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String PRIMARY_AUTH_BRIDGE_PREFIX = "https://conceptcleared.site/";
    private static final String[] ALLOWED_AUTH_BRIDGE_PREFIXES = new String[] {
        "https://conceptcleared.site/",
        "https://www.conceptcleared.site/",
        "https://conceptcleared.vercel.app/"
    };
    private static final Set<String> UPI_APP_SCHEMES = new HashSet<>(
        Arrays.asList("upi", "tez", "gpay", "phonepe", "paytmmp", "bhim", "credpay")
    );
    private static final Set<String> EXTERNAL_APP_SCHEMES = new HashSet<>(
        Arrays.asList("upi", "tez", "gpay", "phonepe", "paytmmp", "bhim", "credpay", "whatsapp", "mailto", "tel")
    );

    private ActivityResultLauncher<Intent> upiPaymentLauncher;
    private String pendingAuthCode = null;
    private String pendingAppLinkUrl = null;
    private String pendingUpiOrderNumber = "";
    private long pendingUpiLaunchedAtMs = 0L;
    private String pendingUpiResultJson = null;
    private boolean bridgeConfigured = false;

    public class NativeAuthBridge {
        @JavascriptInterface
        public void openExternalAuth(final String url) {
            if (!isAllowedAuthBridgeUrl(url)) {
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
            runOnUiThread(() -> launchUpiPaymentForResult(url.trim(), ""));
        }

        @JavascriptInterface
        public void openUpiPayment(final String url, final String orderNumber) {
            if (url == null || url.trim().isEmpty()) {
                return;
            }
            final String safeOrder = orderNumber != null ? orderNumber.trim() : "";
            runOnUiThread(() -> launchUpiPaymentForResult(url.trim(), safeOrder));
        }

        @JavascriptInterface
        public void saveQrBase64(final String base64Png, final String fileName) {
            if (base64Png == null || base64Png.isEmpty()) {
                return;
            }
            new Thread(() -> {
                try {
                    byte[] pngBytes = Base64.decode(base64Png, Base64.DEFAULT);
                    if (pngBytes.length < 8
                            || (pngBytes[0] & 0xFF) != 0x89
                            || pngBytes[1] != 'P'
                            || pngBytes[2] != 'N'
                            || pngBytes[3] != 'G') {
                        runOnUiThread(() ->
                            Toast.makeText(MainActivity.this, "Invalid QR image.", Toast.LENGTH_SHORT).show()
                        );
                        return;
                    }

                    String rawName = (fileName == null || fileName.trim().isEmpty()) ? "ConceptCleared_UPI_QR.png" : fileName;
                    String safeName = rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
                    if (!safeName.toLowerCase(Locale.US).endsWith(".png")) {
                        safeName = safeName + ".png";
                    }

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Images.Media.DISPLAY_NAME, safeName);
                        values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/ConceptCleared");
                        ContentResolver resolver = getContentResolver();
                        Uri imageUri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                        if (imageUri != null) {
                            try (OutputStream out = resolver.openOutputStream(imageUri)) {
                                if (out != null) {
                                    out.write(pngBytes);
                                    out.flush();
                                }
                            }
                        }
                    } else {
                        File picDir = new File(getExternalFilesDir(Environment.DIRECTORY_PICTURES), "ConceptCleared");
                        if (!picDir.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            picDir.mkdirs();
                        }
                        File outFile = new File(picDir, safeName);
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            fos.write(pngBytes);
                            fos.flush();
                        }
                    }

                    runOnUiThread(() ->
                        Toast.makeText(
                            MainActivity.this,
                            "UPI QR saved to Gallery! Open GPay/PhonePe -> Scan from Gallery.",
                            Toast.LENGTH_LONG
                        ).show()
                    );
                } catch (Exception e) {
                    runOnUiThread(() ->
                        Toast.makeText(MainActivity.this, "Could not save QR to Gallery.", Toast.LENGTH_SHORT).show()
                    );
                }
            }).start();
        }

        @JavascriptInterface
        public String getAppVersion() {
            try {
                android.content.pm.PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                        ? pInfo.getLongVersionCode()
                        : (long) pInfo.versionCode;
                JSONObject obj = new JSONObject();
                obj.put("versionCode", code);
                obj.put("versionName", pInfo.versionName != null ? pInfo.versionName : "1.0");
                return obj.toString();
            } catch (Exception e) {
                return "{\\"versionCode\\":0,\\"versionName\\":\\"0.0\\"}";
            }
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

    private void launchUpiPaymentForResult(String urlStr, String orderNumber) {
        if (urlStr == null || urlStr.isEmpty()) return;
        Uri uri = Uri.parse(urlStr);
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";

        if (!UPI_APP_SCHEMES.contains(scheme)) {
            launchExternalOrUpiUrl(urlStr);
            return;
        }

        pendingUpiOrderNumber = orderNumber != null ? orderNumber : "";
        pendingUpiLaunchedAtMs = System.currentTimeMillis();
        pendingUpiResultJson = null;

        // CRITICAL: Never set FLAG_ACTIVITY_NEW_TASK on startActivityForResult UPI intents,
        // otherwise Android cancels the result immediately before the UPI app completes.
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        try {
            if ("upi".equals(scheme)) {
                upiPaymentLauncher.launch(Intent.createChooser(intent, "Pay with UPI App"));
            } else {
                upiPaymentLauncher.launch(intent);
            }
        } catch (ActivityNotFoundException e) {
            String encodedQuery = uri.getEncodedQuery();
            if (!"upi".equals(scheme) && encodedQuery != null && encodedQuery.contains("pa=")) {
                try {
                    Intent fallbackUpi = new Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay?" + encodedQuery));
                    upiPaymentLauncher.launch(Intent.createChooser(fallbackUpi, "Pay with UPI App"));
                    return;
                } catch (ActivityNotFoundException ignored) {
                    // Fall through to toast below
                }
            }
            Toast.makeText(
                MainActivity.this,
                "No UPI app found on this device. Please install GPay, PhonePe, or Paytm.",
                Toast.LENGTH_LONG
            ).show();
        }
    }

    private void handleUpiActivityResult(int resultCode, Intent data) {
        try {
            long elapsedMs = pendingUpiLaunchedAtMs > 0 ? (System.currentTimeMillis() - pendingUpiLaunchedAtMs) : 0L;
            String rawResponse = data != null ? data.getStringExtra("response") : null;

            Map<String, String> kv = new HashMap<>();
            if (rawResponse != null && !rawResponse.trim().isEmpty()) {
                for (String pair : rawResponse.split("&")) {
                    int eq = pair.indexOf('=');
                    if (eq > 0) {
                        String k = pair.substring(0, eq).trim().toLowerCase(Locale.US);
                        String v = pair.substring(eq + 1).trim();
                        try {
                            v = URLDecoder.decode(v, "UTF-8");
                        } catch (Exception ignored) {
                            // Keep raw value
                        }
                        kv.put(k, v);
                    }
                }
            }

            String status = firstNonEmpty(
                kv.get("status"),
                data != null ? data.getStringExtra("Status") : null,
                data != null ? data.getStringExtra("status") : null
            );
            if (status.isEmpty()) {
                status = (resultCode == Activity.RESULT_CANCELED) ? "CANCELLED" : "UNKNOWN";
            }

            String responseCode = firstNonEmpty(
                kv.get("responsecode"),
                data != null ? data.getStringExtra("responseCode") : null
            );
            String txnId = firstNonEmpty(
                kv.get("txnid"),
                data != null ? data.getStringExtra("txnId") : null
            );
            String approvalRefNo = firstNonEmpty(
                kv.get("approvalrefno"),
                data != null ? data.getStringExtra("ApprovalRefNo") : null,
                kv.get("refid")
            );
            String txnRef = firstNonEmpty(
                kv.get("txnref"),
                kv.get("tr"),
                data != null ? data.getStringExtra("txnRef") : null,
                pendingUpiOrderNumber
            );

            JSONObject payload = new JSONObject();
            payload.put("orderNumber", pendingUpiOrderNumber);
            payload.put("resultCode", resultCode);
            payload.put("status", status.toUpperCase(Locale.US));
            payload.put("responseCode", responseCode);
            payload.put("txnId", txnId);
            payload.put("approvalRefNo", approvalRefNo);
            payload.put("txnRef", txnRef);
            payload.put("rawResponse", rawResponse != null ? rawResponse : "");
            payload.put("elapsedMs", elapsedMs);

            pendingUpiResultJson = payload.toString();
            deliverPendingUpiResult();
        } catch (Exception ignored) {
            // Ignore malformed intent data
        }
    }

    private String firstNonEmpty(String... values) {
        if (values == null) return "";
        for (String v : values) {
            if (v != null && !v.trim().isEmpty()) {
                return v.trim();
            }
        }
        return "";
    }

    private void deliverPendingUpiResult() {
        if (pendingUpiResultJson == null || getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final String json = pendingUpiResultJson;
        pendingUpiResultJson = null;
        final String js = "window.__conceptClearedPendingUpiResult = " + json + "; if (typeof window.__onConceptClearedUpiResult === 'function') { window.__onConceptClearedUpiResult(" + json + "); }";
        getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));
    }

    private boolean launchExternalOrUpiUrl(String urlStr) {
        if (urlStr == null || urlStr.isEmpty()) return false;
        Uri uri = Uri.parse(urlStr);
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";

        // 1. Android intent:// URIs (used by PhonePe, Google Pay, and Paytm UPI flows)
        if ("intent".equals(scheme)) {
            try {
                Intent intent = Intent.parseUri(urlStr, Intent.URI_INTENT_SCHEME);
                if (intent != null) {
                    if ("upi".equalsIgnoreCase(intent.getScheme()) && upiPaymentLauncher != null) {
                        try {
                            upiPaymentLauncher.launch(intent);
                            return true;
                        } catch (ActivityNotFoundException ignored) {
                            // Fall through to generic chooser below
                        }
                    }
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
                        if ("upi".equalsIgnoreCase(intent.getScheme()) && intent.getData() != null) {
                            Intent genericUpi = new Intent(Intent.ACTION_VIEW, intent.getData());
                            try {
                                if (upiPaymentLauncher != null) {
                                    upiPaymentLauncher.launch(Intent.createChooser(genericUpi, "Pay with UPI App"));
                                } else {
                                    genericUpi.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                    startActivity(Intent.createChooser(genericUpi, "Pay with UPI App"));
                                }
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

        // 2. Direct UPI schemes capture payment result via ActivityResultLauncher
        if (UPI_APP_SCHEMES.contains(scheme)) {
            launchUpiPaymentForResult(urlStr, pendingUpiOrderNumber);
            return true;
        }

        // 3. Other external app schemes (whatsapp://, mailto:, tel:)
        if (EXTERNAL_APP_SCHEMES.contains(scheme)) {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (ActivityNotFoundException e) {
                Toast.makeText(MainActivity.this, "No compatible app found on this device.", Toast.LENGTH_SHORT).show();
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
            return;
        }
        String urlStr = data.toString();
        if (isAllowedAuthBridgeUrl(urlStr)) {
            pendingAppLinkUrl = urlStr;
            setIntent(new Intent());
            deliverPendingAppLink();
        }
    }

    private void deliverPendingAppLink() {
        if (pendingAppLinkUrl == null || getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final String targetUrl = pendingAppLinkUrl;
        pendingAppLinkUrl = null;
        getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(targetUrl));
    }

    private boolean isAllowedAuthBridgeUrl(String url) {
        if (url == null) return false;
        for (String prefix : ALLOWED_AUTH_BRIDGE_PREFIXES) {
            if (url.startsWith(prefix)) {
                return true;
            }
        }
        return false;
    }

    private String resolveActiveAuthBridgePrefix() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            String currentUrl = getBridge().getWebView().getUrl();
            if (currentUrl != null) {
                for (String prefix : ALLOWED_AUTH_BRIDGE_PREFIXES) {
                    if (currentUrl.startsWith(prefix)) {
                        return prefix;
                    }
                }
            }
        }
        return PRIMARY_AUTH_BRIDGE_PREFIX;
    }

    private void deliverPendingAuthCode() {
        if (pendingAuthCode == null || getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final String code = pendingAuthCode;
        pendingAuthCode = null;
        final String targetUrl = resolveActiveAuthBridgePrefix() + "login?appCode=" + Uri.encode(code);
        getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(targetUrl));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        enforceScreenProtection();
        super.onCreate(savedInstanceState);
        upiPaymentLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> handleUpiActivityResult(result.getResultCode(), result.getData())
        );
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
        deliverPendingAppLink();
        deliverPendingUpiResult();
    }

    @Override
    public void onResume() {
        super.onResume();
        enforceScreenProtection();
        configureWebViewBridge();
        deliverPendingAuthCode();
        deliverPendingAppLink();
        deliverPendingUpiResult();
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
`;
    fs.writeFileSync(activityPath, patched, 'utf8');
    console.log('[OK] Patched MainActivity with FLAG_SECURE + Google Auth Bridge + UPI Intent Launcher + Native PDF Viewer:', activityPath);
  }
}

// Harden AndroidManifest.xml (allowBackup=false + auth deep link + Android 11+ UPI & PDF <queries>)
const manifestPath = path.join(androidRoot, 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  let changed = false;

  if (manifest.includes('android:allowBackup="true"')) {
    manifest = manifest.replace('android:allowBackup="true"', 'android:allowBackup="false"');
    changed = true;
  }

  if (!manifest.includes('android:scheme="conceptcleared"')) {
    const deepLinkFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="conceptcleared" android:host="auth-callback" />
            </intent-filter>

        </activity>`;
    manifest = manifest.replace(/\s*<\/activity>/, deepLinkFilter);
    changed = true;
  }

  if (!manifest.includes('android:host="conceptcleared.site"')) {
    const appLinksFilter = `
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="conceptcleared.site" android:pathPrefix="/courses" />
                <data android:scheme="https" android:host="conceptcleared.site" android:pathPrefix="/store" />
                <data android:scheme="https" android:host="conceptcleared.site" android:pathPrefix="/notes" />
                <data android:scheme="https" android:host="conceptcleared.site" android:pathPrefix="/tests" />
                <data android:scheme="https" android:host="conceptcleared.site" android:pathPrefix="/chat" />
                <data android:scheme="https" android:host="conceptcleared.site" android:pathPrefix="/dashboard" />
                <data android:scheme="https" android:host="www.conceptcleared.site" android:pathPrefix="/courses" />
                <data android:scheme="https" android:host="www.conceptcleared.site" android:pathPrefix="/store" />
            </intent-filter>

        </activity>`;
    manifest = manifest.replace(/\s*<\/activity>/, appLinksFilter);
    changed = true;
  }

  if (!manifest.includes('<queries>')) {
    const queriesBlock = `
    <queries>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="upi" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="tez" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="gpay" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="phonepe" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="paytmmp" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="bhim" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="credpay" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:mimeType="application/pdf" />
        </intent>
    </queries>

</manifest>`;
    manifest = manifest.replace(/\s*<\/manifest>/, queriesBlock);
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log('[OK] Hardened AndroidManifest.xml (allowBackup=false + deep link + UPI/PDF <queries>)');
  }
}
