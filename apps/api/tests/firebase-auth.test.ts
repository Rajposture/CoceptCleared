import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { verifyFirebaseIdToken } from '../src/utils/firebaseAuth';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function signTestJwt(header: Record<string, unknown>, payload: Record<string, unknown>): string {
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${h}.${p}`);
  signer.end();
  const sig = signer.sign(privateKey).toString('base64url');
  return `${h}.${p}.${sig}`;
}

describe('Firebase ID Token cryptographic verification', () => {
  const projectId = 'conceptcleared-prod';
  const nowSec = Math.floor(Date.now() / 1000);
  const certLoader = async () => ({ 'test-kid-1': publicKey });

  it('verifies a valid RS256 Google Firebase ID token', async () => {
    const token = signTestJwt(
      { alg: 'RS256', kid: 'test-kid-1', typ: 'JWT' },
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'firebase-uid-12345',
        iat: nowSec - 10,
        auth_time: nowSec - 10,
        exp: nowSec + 3600,
        email: 'Student.Test@Gmail.com',
        email_verified: true,
        name: 'Aarav Kulkarni',
        picture: 'https://lh3.googleusercontent.com/a/example',
        firebase: { sign_in_provider: 'google.com' },
      }
    );

    const verified = await verifyFirebaseIdToken(token, projectId, { certLoader });
    expect(verified.uid).toBe('firebase-uid-12345');
    expect(verified.email).toBe('student.test@gmail.com');
    expect(verified.emailVerified).toBe(true);
    expect(verified.fullName).toBe('Aarav Kulkarni');
    expect(verified.avatarUrl).toBe('https://lh3.googleusercontent.com/a/example');
    expect(verified.signInProvider).toBe('google.com');
  });

  it('extracts email from firebase.identities.email when top-level email is omitted', async () => {
    const token = signTestJwt(
      { alg: 'RS256', kid: 'test-kid-1' },
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'firebase-uid-ident',
        iat: nowSec - 10,
        exp: nowSec + 3600,
        name: 'Raj Posture',
        firebase: {
          sign_in_provider: 'google.com',
          identities: {
            'google.com': ['1099887766'],
            email: ['rajposture16@gmail.com'],
          },
        },
      }
    );

    const verified = await verifyFirebaseIdToken(token, projectId, { certLoader });
    expect(verified.email).toBe('rajposture16@gmail.com');
    expect(verified.fullName).toBe('Raj Posture');
  });

  it('cross-verifies Google userinfo when Firebase multi-account mode omits email from JWT', async () => {
    const token = signTestJwt(
      { alg: 'RS256', kid: 'test-kid-1' },
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'firebase-uid-multi',
        iat: nowSec - 10,
        exp: nowSec + 3600,
        firebase: {
          sign_in_provider: 'google.com',
          identities: {
            'google.com': ['google-sub-999'],
          },
        },
      }
    );

    const verified = await verifyFirebaseIdToken(token, projectId, {
      certLoader,
      googleAccessToken: 'ya29.test-google-access-token',
      userInfoLoader: async () => ({
        sub: 'google-sub-999',
        email: 'multi.account@gmail.com',
        email_verified: true,
        name: 'Multi Account Student',
      }),
    });

    expect(verified.email).toBe('multi.account@gmail.com');
    expect(verified.fullName).toBe('Multi Account Student');

    // Spoofed/mismatched Google sub must still be rejected
    await expect(
      verifyFirebaseIdToken(token, projectId, {
        certLoader,
        googleAccessToken: 'ya29.spoofed',
        userInfoLoader: async () => ({
          sub: 'different-google-sub',
          email: 'victim@gmail.com',
          email_verified: true,
        }),
      })
    ).rejects.toThrow(/valid email/i);
  });

  it('rejects a tampered token signature', async () => {
    const token = signTestJwt(
      { alg: 'RS256', kid: 'test-kid-1' },
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'uid-1',
        iat: nowSec - 5,
        exp: nowSec + 600,
        email: 'student@gmail.com',
        email_verified: true,
      }
    );
    const [h, , s] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'uid-1',
        iat: nowSec - 5,
        exp: nowSec + 600,
        email: 'admin@gmail.com',
        email_verified: true,
      })
    ).toString('base64url');

    await expect(verifyFirebaseIdToken(`${h}.${forgedPayload}.${s}`, projectId, { certLoader })).rejects.toThrow(
      /signature verification failed/i
    );
  });

  it('rejects wrong Firebase project audience/issuer', async () => {
    const token = signTestJwt(
      { alg: 'RS256', kid: 'test-kid-1' },
      {
        iss: 'https://securetoken.google.com/other-project',
        aud: 'other-project',
        sub: 'uid-2',
        iat: nowSec - 5,
        exp: nowSec + 600,
        email: 'student@gmail.com',
        email_verified: true,
      }
    );

    await expect(verifyFirebaseIdToken(token, projectId, { certLoader })).rejects.toThrow(/project mismatch/i);
  });

  it('rejects expired tokens', async () => {
    const token = signTestJwt(
      { alg: 'RS256', kid: 'test-kid-1' },
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'uid-3',
        iat: nowSec - 7200,
        exp: nowSec - 60,
        email: 'student@gmail.com',
        email_verified: true,
      }
    );

    await expect(verifyFirebaseIdToken(token, projectId, { certLoader })).rejects.toThrow(/expired/i);
  });

  it('blocks unverified emails to prevent account takeover', async () => {
    const token = signTestJwt(
      { alg: 'RS256', kid: 'test-kid-1' },
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'uid-4',
        iat: nowSec - 5,
        exp: nowSec + 600,
        email: 'unverified@gmail.com',
        email_verified: false,
      }
    );

    await expect(verifyFirebaseIdToken(token, projectId, { certLoader })).rejects.toThrow(/verified email/i);
  });

  it('rejects malformed or unknown Android app Google handoff codes', async () => {
    const app = createApp();
    const badFormat = await request(app).post('/api/v1/auth/firebase/app-exchange').send({ code: 'short' });
    expect(badFormat.status).toBe(422);

    const unknown = await request(app)
      .post('/api/v1/auth/firebase/app-exchange')
      .send({ code: 'unknown_handoff_code_1234567890_abcdef' });
    expect(unknown.status).toBe(401);
  });
});
