#!/usr/bin/env node
/**
 * Applies hardware-level Android OS screenshot & screen-recording prevention (FLAG_SECURE)
 * to the generated Capacitor Android project (`apps/web/android`).
 *
 * Run once after `npx cap add android` (and automatically via `npm run android:sync`):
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
  let src = fs.readFileSync(activityPath, 'utf8');
  if (src.includes('FLAG_SECURE')) {
    console.log('[OK] FLAG_SECURE already enabled in', activityPath);
    continue;
  }

  if (activityPath.endsWith('.java')) {
    const pkgMatch = src.match(/^package\s+([^;]+);/m);
    const pkgLine = pkgMatch ? pkgMatch[0] : 'package com.conceptcleared.lms;';
    const patched = `${pkgLine}

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Hardware-level Android anti-screenshot, anti-screen-recording & recents preview protection
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        );
    }
}
`;
    fs.writeFileSync(activityPath, patched, 'utf8');
    console.log('[OK] Patched Java MainActivity with FLAG_SECURE:', activityPath);
  } else {
    const pkgMatch = src.match(/^package\s+([^\r\n]+)/m);
    const pkgLine = pkgMatch ? pkgMatch[0] : 'package com.conceptcleared.lms';
    const patched = `${pkgLine}

import android.os.Bundle
import android.view.WindowManager
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Hardware-level Android anti-screenshot, anti-screen-recording & recents preview protection
        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )
    }
}
`;
    fs.writeFileSync(activityPath, patched, 'utf8');
    console.log('[OK] Patched Kotlin MainActivity with FLAG_SECURE:', activityPath);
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
