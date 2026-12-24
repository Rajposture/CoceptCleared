'use client';

import React from 'react';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#f8fafc',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          color: '#0f172a',
          padding: '20px',
        }}
      >
        <div
          style={{
            maxWidth: '420px',
            width: '100%',
            backgroundColor: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '16px',
            padding: '28px',
            textAlign: 'center',
          }}
        >
          <h1 style={{ margin: '0 0 8px 0', fontSize: '20px', fontWeight: 700 }}>ConceptCleared</h1>
          <p style={{ margin: '0 0 20px 0', fontSize: '14px', color: '#475569', lineHeight: 1.55 }}>
            Something unexpected happened while loading the app. Tap below to reload cleanly.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              backgroundColor: '#0284c7',
              color: '#ffffff',
              border: 'none',
              borderRadius: '10px',
              padding: '10px 20px',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reload App
          </button>
        </div>
      </body>
    </html>
  );
}
