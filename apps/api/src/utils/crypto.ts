import crypto from 'crypto';
import { env } from '../config/env';

const KEY_BUFFER = Buffer.from(env.APP_ENCRYPTION_KEY, 'hex');

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hmacDeviceToken(rawToken: string): string {
  return crypto.createHmac('sha256', env.DEVICE_TOKEN_SECRET).update(rawToken).digest('hex');
}

export function generateRandomDeviceToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generatePdfUserPassword(length = 14): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$%';
  const bytes = crypto.randomBytes(length);
  let pwd = '';
  for (let i = 0; i < length; i++) {
    pwd += alphabet[bytes[i] % alphabet.length];
  }
  return pwd;
}

// AES-256-GCM encryption for storing recoverable individualized PDF passwords safely at rest
export function encryptSecret(plaintext: string): {
  ciphertextHex: string;
  ivHex: string;
  authTagHex: string;
  fingerprint: string;
} {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY_BUFFER, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertextHex: encrypted.toString('hex'),
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
    fingerprint: sha256Hex(plaintext),
  };
}

export function decryptSecret(ciphertextHex: string, ivHex: string, authTagHex: string): string {
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY_BUFFER, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
