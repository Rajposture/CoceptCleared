#!/usr/bin/env node
/**
 * Applies maximum hardware-level Android OS screenshot, screen-recording,
 * App-Switcher Recents, and release WebView debugging prevention
 * (FLAG_SECURE + setRecentsScreenshotEnabled(false) + WebView hardening)
 * across EVERY lifecycle state in the Capacitor Android project (`apps/web/android`).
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

import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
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

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        enforceScreenProtection();
        super.onCreate(savedInstanceState);
        enforceScreenProtection();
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
    }

    @Override
    public void onResume() {
        super.onResume();
        enforceScreenProtection();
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
    console.log('[OK] Patched Java MainActivity with full-lifecycle FLAG_SECURE + Recents + WebView lock:', activityPath);
  } else {
    const pkgMatch = src.match(/^package\s+([^\r\n]+)/m);
    const pkgLine = pkgMatch ? pkgMatch[0] : 'package com.conceptcleared.lms';
    const patched = `${pkgLine}

import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.webkit.WebView
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private fun enforceScreenProtection() {
        window?.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )
        window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            setRecentsScreenshotEnabled(false)
        }
        val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        if (!isDebuggable) {
            WebView.setWebContentsDebuggingEnabled(false)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enforceScreenProtection()
        super.onCreate(savedInstanceState)
        enforceScreenProtection()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        enforceScreenProtection()
    }

    override fun onStart() {
        super.onStart()
        enforceScreenProtection()
    }

    override fun onResume() {
        super.onResume()
        enforceScreenProtection()
    }

    override fun onPostResume() {
        super.onPostResume()
        enforceScreenProtection()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        enforceScreenProtection()
    }
}
`;
    fs.writeFileSync(activityPath, patched, 'utf8');
    console.log('[OK] Patched Kotlin MainActivity with full-lifecycle FLAG_SECURE + Recents + WebView lock:', activityPath);
  }
}

// Harden AndroidManifest.xml (disable ADB backup extraction)
const manifestPath = path.join(androidRoot, 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  if (manifest.includes('android:allowBackup="true"')) {
    manifest = manifest.replace('android:allowBackup="true"', 'android:allowBackup="false"');
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log('[OK] Hardened AndroidManifest.xml (android:allowBackup="false")');
  }
}
