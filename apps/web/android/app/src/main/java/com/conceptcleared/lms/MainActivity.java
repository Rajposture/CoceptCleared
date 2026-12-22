package com.conceptcleared.lms;

import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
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
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        enforceScreenProtection();
        super.onCreate(savedInstanceState);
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
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        enforceScreenProtection();
    }
}
