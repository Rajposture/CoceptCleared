'use client';

import React from 'react';
import Script from 'next/script';
import { usePathname } from 'next/navigation';

const GA_ID = (process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || '').trim();
const CLARITY_ID = (process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID || '').trim();

const VALID_GA = /^G-[A-Z0-9]{4,20}$/i.test(GA_ID);
const VALID_CLARITY = /^[a-z0-9]{6,20}$/i.test(CLARITY_ID);

export function AnalyticsScripts() {
  const pathname = usePathname() || '/';

  // Never load third-party analytics inside admin panel or protected PDF viewer
  const isPrivateScreen = pathname.startsWith('/admin') || pathname.startsWith('/viewer');
  if (isPrivateScreen || (!VALID_GA && !VALID_CLARITY)) {
    return null;
  }

  return (
    <>
      {VALID_GA && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`}
            strategy="afterInteractive"
          />
          <Script id="cc-ga4-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID}',{anonymize_ip:true});`}
          </Script>
        </>
      )}

      {VALID_CLARITY && (
        <Script id="cc-clarity-init" strategy="afterInteractive">
          {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${CLARITY_ID}");`}
        </Script>
      )}
    </>
  );
}
