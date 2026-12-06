import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  bytesToHex,
  hexToBytes,
  constantTimeEqual,
  generateRandomHex,
  generateTrackingCode,
  hashPasswordPBKDF2,
  verifyPasswordPBKDF2,
  computeCoinSignatureHMAC,
  verifyCoinSignatureHMAC,
} from './crypto';

describe('Cloudflare Workers Web Standard Crypto (_lib/crypto.ts)', () => {
  it('converts bytes <-> hex accurately', () => {
    const raw = new Uint8Array([0, 15, 16, 171, 255]);
    const hex = bytesToHex(raw);
    assert.equal(hex, '000f10abff');
    assert.deepEqual(hexToBytes(hex), raw);
  });

  it('compares strings in constant time', () => {
    assert.equal(constantTimeEqual('abc123', 'abc123'), true);
    assert.equal(constantTimeEqual('abc123', 'abc124'), false);
    assert.equal(constantTimeEqual('abc123', 'abc1234'), false);
    assert.equal(constantTimeEqual('', ''), true);
  });

  it('hashes and verifies passwords with PBKDF2-SHA256 (16-byte random salt, 100k iterations)', async () => {
    const first = await hashPasswordPBKDF2('SuperSecret!2026');
    const second = await hashPasswordPBKDF2('SuperSecret!2026');

    assert.equal(first.salt.length, 32); // 16 bytes = 32 hex chars
    assert.equal(first.hash.length, 64); // 256 bits = 64 hex chars
    assert.notEqual(first.salt, second.salt);
    assert.notEqual(first.hash, second.hash);

    assert.equal(await verifyPasswordPBKDF2('SuperSecret!2026', first.salt, first.hash), true);
    assert.equal(await verifyPasswordPBKDF2('WrongPassword!', first.salt, first.hash), false);
    assert.equal(await verifyPasswordPBKDF2('', first.salt, first.hash), false);
  });

  it('computes and verifies HMAC-SHA256 coin wallet integrity signatures', async () => {
    const secret = 'test-coin-hmac-secret-key-2026';
    const sig = await computeCoinSignatureHMAC('usr_42', 15, secret);

    assert.equal(sig.length, 64);
    assert.equal(await verifyCoinSignatureHMAC('usr_42', 15, sig, secret), true);
    // Tampered balance must fail
    assert.equal(await verifyCoinSignatureHMAC('usr_42', 16, sig, secret), false);
    // Tampered userId must fail
    assert.equal(await verifyCoinSignatureHMAC('usr_99', 15, sig, secret), false);
    // Wrong secret must fail
    assert.equal(await verifyCoinSignatureHMAC('usr_42', 15, sig, 'wrong-secret'), false);
    // Missing signature must fail
    assert.equal(await verifyCoinSignatureHMAC('usr_42', 15, null, secret), false);
  });

  it('generates cryptographically random tokens and 6-digit tracking codes', () => {
    const t1 = generateRandomHex(32);
    const t2 = generateRandomHex(32);
    assert.equal(t1.length, 64);
    assert.notEqual(t1, t2);

    const code = generateTrackingCode('PAY');
    assert.match(code, /^PAY-\d{6}$/);
  });
});
