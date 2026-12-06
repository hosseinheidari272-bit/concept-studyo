/**
 * Pure Web Standard Cryptography for Cloudflare Workers Runtime
 * Uses ONLY globalThis.crypto.subtle and globalThis.crypto.getRandomValues.
 * ZERO Node.js built-ins (no node:crypto, no Buffer).
 */

const textEncoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0) {
    throw new Error('Invalid hex string length');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      throw new Error('Invalid hex character');
    }
    out[i] = byte;
  }
  return out;
}

/**
 * Constant-time equality comparison for strings / hex digests
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aBytes = textEncoder.encode(a);
  const bBytes = textEncoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

/**
 * Generate cryptographically secure random hex token
 */
export function generateRandomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/**
 * Generate unique prefixed ID using Web Crypto
 */
export function generateId(prefix: string): string {
  const rand = generateRandomHex(6);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * Generate human-readable numeric tracking code (6 digits)
 */
export function generateTrackingCode(prefix = ''): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const num = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  const code = String(100000 + (num % 900000));
  return prefix ? `${prefix}-${code}` : code;
}

/**
 * PBKDF2-SHA256 Password Hashing (16-byte random salt, 100,000 iterations)
 */
export async function hashPasswordPBKDF2(
  password: string,
  existingSaltHex?: string
): Promise<{ salt: string; hash: string }> {
  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : (() => {
        const s = new Uint8Array(16);
        crypto.getRandomValues(s);
        return s;
      })();

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as unknown as BufferSource,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return {
    salt: bytesToHex(saltBytes),
    hash: bytesToHex(new Uint8Array(derivedBits)),
  };
}

/**
 * Constant-time PBKDF2-SHA256 Password Verification
 */
export async function verifyPasswordPBKDF2(
  password: string,
  saltHex: string,
  expectedHashHex: string
): Promise<boolean> {
  if (!password || !saltHex || !expectedHashHex) return false;
  try {
    const { hash } = await hashPasswordPBKDF2(password, saltHex);
    return constantTimeEqual(hash, expectedHashHex.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Compute HMAC-SHA256 anti-tamper signature for Coin Wallet balance
 */
export async function computeCoinSignatureHMAC(
  userId: string,
  coins: number,
  hmacSecret: string
): Promise<string> {
  const safeCoins = Math.max(0, Math.floor(Number(coins) || 0));
  const message = `${userId}:${safeCoins}:studio_coin_v2`;
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(hmacSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign('HMAC', key, textEncoder.encode(message));
  return bytesToHex(new Uint8Array(sigBuffer));
}

/**
 * Verify Coin Wallet HMAC-SHA256 anti-tamper signature in constant time
 */
export async function verifyCoinSignatureHMAC(
  userId: string,
  coins: number,
  signature: string | null | undefined,
  hmacSecret: string
): Promise<boolean> {
  if (!signature || !hmacSecret) return false;
  try {
    const expected = await computeCoinSignatureHMAC(userId, coins, hmacSecret);
    return constantTimeEqual(expected, signature.toLowerCase());
  } catch {
    return false;
  }
}
