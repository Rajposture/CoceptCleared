'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FlaskConical,
  Mail,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';

export interface IndependentGatewayStatus {
  gatewayMode: 'INDEPENDENT_UPI';
  upiConfigured: boolean;
  merchantUpiId: string;
  merchantName: string;
  bridgeWebhookUrl: string;
  bridgePingUrl?: string;
  bridgeSecret: string;
  bridgeSecretSource: 'ENV' | 'DATABASE';
  bridgeConnected?: boolean;
  lastBridgeHeartbeatAt?: string | null;
  lastBridgeSource?: string | null;
}

interface TestAlertResult {
  isCredit: boolean;
  amountInr: number | null;
  orderNumber: string | null;
  bankReference: string | null;
  reason?: string;
}

function buildGmailAppsScript(webhookUrl: string, pingUrl: string, secret: string): string {
  return `// ConceptCleared Independent UPI Auto-Verify (Google Apps Script — 100% Free, 24/7)
// Setup: https://script.google.com -> New Project -> Paste -> Triggers -> Add Trigger -> checkBankCreditEmails -> Time-driven -> Every minute

var WEBHOOK_URL = ${JSON.stringify(webhookUrl)};
var PING_URL = ${JSON.stringify(pingUrl)};
var BRIDGE_SECRET = ${JSON.stringify(secret)};

function checkBankCreditEmails() {
  // 1. Send live heartbeat so Admin Panel confirms auto-unlock bridge is active
  try {
    UrlFetchApp.fetch(PING_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-conceptcleared-secret': BRIDGE_SECRET },
      payload: JSON.stringify({ source: 'GMAIL_APPS_SCRIPT' }),
      muteHttpExceptions: true
    });
  } catch (e) {}

  var props = PropertiesService.getScriptProperties();
  var seenRaw = props.getProperty('CC_SEEN_MSG_IDS') || '[]';
  var seenList = [];
  try { seenList = JSON.parse(seenRaw); } catch (e) { seenList = []; }
  var seenMap = {};
  for (var k = 0; k < seenList.length; k++) { seenMap[seenList[k]] = true; }

  // 2. Tracks individual message IDs (not threads!) so repeated bank alerts with identical subjects are never skipped
  var query = '(credited OR "payment received" OR "received Rs" OR "received INR" OR "UPI") newer_than:2d';
  var threads = GmailApp.search(query, 0, 20);
  var changed = false;

  for (var i = 0; i < threads.length; i++) {
    var messages = threads[i].getMessages();
    for (var j = 0; j < messages.length; j++) {
      var msg = messages[j];
      var msgId = msg.getId();
      if (seenMap[msgId]) continue;

      var subject = msg.getSubject() || '';
      var body = (msg.getPlainBody() || '').slice(0, 3000);

      var resp = UrlFetchApp.fetch(WEBHOOK_URL, {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-conceptcleared-secret': BRIDGE_SECRET },
        payload: JSON.stringify({
          title: subject,
          text: body,
          source: 'GMAIL_APPS_SCRIPT'
        }),
        muteHttpExceptions: true
      });

      if (resp.getResponseCode() >= 200 && resp.getResponseCode() < 300) {
        seenMap[msgId] = true;
        seenList.push(msgId);
        changed = true;
      }
    }
  }

  if (changed) {
    if (seenList.length > 250) {
      seenList = seenList.slice(seenList.length - 250);
    }
    props.setProperty('CC_SEEN_MSG_IDS', JSON.stringify(seenList));
  }
}`;
}

export function IndependentUpiSetupCard({
  status,
  onReload,
}: {
  status: IndependentGatewayStatus | null;
  onReload: () => Promise<void>;
}) {
  const [upiId, setUpiId] = useState(status?.merchantUpiId || '');
  const [merchantName, setMerchantName] = useState(status?.merchantName || 'ConceptCleared Education');
  const [savingUpi, setSavingUpi] = useState(false);
  const [rotatingSecret, setRotatingSecret] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [setupOpen, setSetupOpen] = useState(true);
  const [bridgeTab, setBridgeTab] = useState<'gmail' | 'android' | 'test'>('gmail');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [sampleAlert, setSampleAlert] = useState(
    'Dear Customer, your A/C X1234 is credited by Rs. 499.00 on 23-12-26 by UPI Ref No 435612987654. Avl Bal Rs. 25,400.00'
  );
  const [testingAlert, setTestingAlert] = useState(false);
  const [testResult, setTestResult] = useState<TestAlertResult | null>(null);

  useEffect(() => {
    if (status) {
      setUpiId(status.merchantUpiId || '');
      setMerchantName(status.merchantName || 'ConceptCleared Education');
      if (status.bridgeConnected) {
        setSetupOpen(false);
      }
    }
  }, [status]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
    } catch {
      setErrMsg('Could not copy to clipboard — please select and copy manually.');
    }
  };

  const handleSaveUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUpi(true);
    setFeedback(null);
    setErrMsg(null);
    try {
      await apiRequest('/admin/settings/upi_config', {
        method: 'PUT',
        auth: true,
        body: {
          value: {
            upiId: upiId.trim(),
            merchantName: merchantName.trim() || 'ConceptCleared Education',
          },
          description: 'Independent ConceptCleared Pay Merchant UPI configuration',
        },
      });
      setFeedback('Merchant UPI ID saved! ConceptCleared Pay is live.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof ApiClientError ? err.message : 'Failed to save UPI ID');
    } finally {
      setSavingUpi(false);
    }
  };

  const handleRotateSecret = async () => {
    setRotatingSecret(true);
    setFeedback(null);
    setErrMsg(null);
    try {
      await apiRequest('/admin/payment-gateway/rotate-secret', {
        method: 'POST',
        auth: true,
      });
      setFeedback('Private bridge secret rotated! Update it in your Gmail Script or Android forwarder.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof ApiClientError ? err.message : 'Could not rotate bridge secret');
    } finally {
      setRotatingSecret(false);
    }
  };

  const handleTestAlert = async () => {
    setTestingAlert(true);
    setErrMsg(null);
    setTestResult(null);
    try {
      const res = await apiRequest<TestAlertResult>('/admin/payment-gateway/test-alert', {
        method: 'POST',
        auth: true,
        body: { text: sampleAlert },
      });
      setTestResult(res.data);
    } catch (err) {
      setErrMsg(err instanceof ApiClientError ? err.message : 'Test failed');
    } finally {
      setTestingAlert(false);
    }
  };

  const configured = Boolean(status?.upiConfigured);
  const bridgeConnected = Boolean(status?.bridgeConnected);
  const fullyLive = configured && bridgeConnected;
  const webhookUrl = status?.bridgeWebhookUrl || 'https://conceptcleared-api.onrender.com/api/v1/payments/independent/bank-alert';
  const pingUrl = status?.bridgePingUrl || 'https://conceptcleared-api.onrender.com/api/v1/payments/independent/ping';
  const bridgeSecret = status?.bridgeSecret || '';
  const gmailScript = buildGmailAppsScript(webhookUrl, pingUrl, bridgeSecret);

  return (
    <div
      className={`rounded-2xl border p-4 transition ${
        fullyLive
          ? 'border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20'
          : 'border-amber-200/80 bg-amber-50/60 dark:border-amber-900/50 dark:bg-amber-950/20'
      }`}
    >
      {/* Top Status Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`flex items-center gap-2 text-xs font-bold ${
            fullyLive ? 'text-emerald-800 dark:text-emerald-300' : 'text-amber-900 dark:text-amber-300'
          }`}
        >
          <ShieldCheck className="h-4 w-4 shrink-0" />
          {!configured
            ? 'Step 1 Required: Enter Your Own Merchant UPI ID Below'
            : !bridgeConnected
              ? `Step 2 Required: Connect Bank Auto-Verify Bridge for ${status?.merchantUpiId}`
              : `ConceptCleared Pay Live (${status?.merchantUpiId} • Bridge Synced ${
                  status?.lastBridgeHeartbeatAt
                    ? new Date(status.lastBridgeHeartbeatAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : 'Now'
                })`}
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold text-white ${
            fullyLive ? 'bg-emerald-600' : 'bg-amber-600'
          }`}
        >
          {fullyLive ? 'AUTO-UNLOCK LIVE • 0% FEE' : 'BRIDGE NOT CONNECTED YET'}
        </span>
      </div>

      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
        {fullyLive
          ? 'Zero external gateways, 0% fees, and 100% full course price. QR scans and Android APK UPI payments unlock automatically and redirect students straight into their unlocked course.'
          : 'IMPORTANT: Because you are running 100% independently without Cashfree/Razorpay, students who scan your QR code stay waiting until you connect the 2-minute Free Gmail Script (or Android Bridge) below so your server knows when money lands in your bank.'}
      </p>

      {feedback && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-100/70 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
          {feedback}
        </div>
      )}
      {errMsg && (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {errMsg}
        </div>
      )}

      {/* Merchant UPI ID Form */}
      <form onSubmit={handleSaveUpi} className="mt-3 grid gap-2.5 sm:grid-cols-12">
        <div className="sm:col-span-5">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Your Own Merchant UPI ID
          </label>
          <input
            type="text"
            required
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
            placeholder="e.g. yourname@okaxis or business@ybl"
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>
        <div className="sm:col-span-4">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Display Name in UPI App
          </label>
          <input
            type="text"
            required
            value={merchantName}
            onChange={(e) => setMerchantName(e.target.value)}
            placeholder="ConceptCleared Education"
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>
        <div className="flex items-end sm:col-span-3">
          <button
            type="submit"
            disabled={savingUpi}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {savingUpi ? 'Saving...' : 'Save UPI ID'}
          </button>
        </div>
      </form>

      <p className="mt-2 text-[10px] text-slate-500 dark:text-slate-400">
        Tip: Use a free Google Pay Business / PhonePe Business / Paytm Business UPI ID so 1-tap intent buttons work on
        all student phones (live QR &amp; Save QR to Gallery work with any personal or business UPI ID).
      </p>

      {/* Auto-Verify Bridge Setup Accordion */}
      <div className="mt-3 border-t border-slate-200/70 pt-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setSetupOpen((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-xs font-bold text-slate-800 dark:text-slate-200"
        >
          <span>2-Minute Auto-Verify Bridge Setup (100% Free Gmail Script or Android Bridge)</span>
          {setupOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {setupOpen && (
          <div className="mt-3 space-y-3">
            {/* Endpoint + Secret Credentials */}
            <div className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-2">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase text-slate-400">Private Auto-Verify URL</div>
                <div className="mt-1 flex items-center gap-1.5">
                  <code className="truncate rounded-lg bg-slate-100 px-2 py-1 text-[11px] dark:bg-slate-800">
                    {webhookUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyText('url', webhookUrl)}
                    className="shrink-0 rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    title="Copy URL"
                  >
                    {copiedKey === 'url' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="min-w-0">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Header: x-conceptcleared-secret
                  </span>
                  {status?.bridgeSecretSource !== 'ENV' && (
                    <button
                      type="button"
                      disabled={rotatingSecret || !bridgeSecret}
                      onClick={() => void handleRotateSecret()}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-baby-600 hover:underline disabled:opacity-50 dark:text-baby-400"
                    >
                      <RefreshCw className={`h-3 w-3 ${rotatingSecret ? 'animate-spin' : ''}`} />
                      Rotate
                    </button>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <code className="truncate rounded-lg bg-slate-100 px-2 py-1 text-[11px] dark:bg-slate-800">
                    {!bridgeSecret
                      ? 'Loading secret...'
                      : showSecret
                        ? bridgeSecret
                        : '••••••••••••••••••••••••••••••••'}
                  </code>
                  <button
                    type="button"
                    disabled={!bridgeSecret}
                    onClick={() => setShowSecret((prev) => !prev)}
                    className="shrink-0 rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    title={showSecret ? 'Hide secret' : 'Show secret'}
                  >
                    {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    disabled={!bridgeSecret}
                    onClick={() => void copyText('secret', bridgeSecret)}
                    className="shrink-0 rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    title="Copy secret"
                  >
                    {copiedKey === 'secret' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Mode Switcher */}
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'gmail' as const, label: 'Option 1: Free Gmail Script (24/7)', icon: Mail },
                { id: 'android' as const, label: 'Option 2: Android Instant Bridge (3s)', icon: Smartphone },
                { id: 'test' as const, label: 'Test Bank Alert Parser', icon: FlaskConical },
              ].map((item) => {
                const Icon = item.icon;
                const active = bridgeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setBridgeTab(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
                      active
                        ? 'bg-slate-900 text-white dark:bg-emerald-600'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            {bridgeTab === 'gmail' && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    Runs free on your own Google account every 1 minute — works even when your phone is off:
                  </p>
                  <button
                    type="button"
                    disabled={!bridgeSecret}
                    onClick={() => void copyText('script', gmailScript)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {copiedKey === 'script' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {!bridgeSecret ? 'Loading Script...' : copiedKey === 'script' ? 'Script Copied!' : 'Copy Ready-to-Paste Script'}
                  </button>
                </div>
                <ol className="list-inside list-decimal space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <li>Open <strong>script.google.com</strong> (signed into the Gmail that receives your bank credit emails).</li>
                  <li>Click <strong>New Project</strong>, delete default code, paste the copied script, and Save.</li>
                  <li>Click <strong>Triggers</strong> (clock icon on left) → <strong>Add Trigger</strong> → Function: <code>checkBankCreditEmails</code> → <strong>Time-driven</strong> → <strong>Minutes timer</strong> → <strong>Every minute</strong>.</li>
                  <li>Click Save &amp; grant Gmail permission once. Done forever!</li>
                </ol>
              </div>
            )}

            {bridgeTab === 'android' && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  For instant 3-second unlocks using MacroDroid / SMS Forwarder on your Android phone:
                </p>
                <ol className="list-inside list-decimal space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <li>Trigger: <strong>Notification Received</strong> (GPay Business / PhonePe Business / Paytm Business / Bank SMS).</li>
                  <li>Action: <strong>HTTP POST</strong> to the Private Auto-Verify URL above.</li>
                  <li>Header: <code>x-conceptcleared-secret: &lt;your secret&gt;</code> and <code>Content-Type: application/json</code>.</li>
                  <li>JSON Body: <code>{`{"title": "[not_title]", "text": "[not_text]", "source": "ANDROID_BRIDGE"}`}</code></li>
                </ol>
              </div>
            )}

            {bridgeTab === 'test' && (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Paste any real bank credit SMS or email below to verify that ConceptCleared extracts the exact rupees,
                  paise, and bank reference cleanly (dry-run — never unlocks any order):
                </p>
                <textarea
                  rows={3}
                  value={sampleAlert}
                  onChange={(e) => setSampleAlert(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={testingAlert}
                    onClick={() => void handleTestAlert()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700"
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    {testingAlert ? 'Testing...' : 'Test Parser Now'}
                  </button>
                  {testResult && (
                    <span
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        testResult.isCredit
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {testResult.isCredit
                        ? `Matched Credit: ₹${testResult.amountInr?.toFixed(2)}${testResult.bankReference ? ` • Ref: ${testResult.bankReference}` : ''}${testResult.orderNumber ? ` • ${testResult.orderNumber}` : ''}`
                        : `Ignored: ${testResult.reason || 'Not a credit alert'}`}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
