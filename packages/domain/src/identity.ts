/**
 * RFC 9562 UUIDv7 generator (Spec §25.2) with strictly monotonic counter (RFC 9562 §6.2 Method 1).
 * Uses standard Web Crypto `globalThis.crypto.getRandomValues` — zero framework/Node fs deps.
 */
let lastTimestampMs = -1;
let sequenceCounter = 0;

export function generateUuidV7(nowMs: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let ts = Math.floor(nowMs);
  if (ts > lastTimestampMs) {
    lastTimestampMs = ts;
    // Seed 12-bit rand_a with top bit 0 (0..2047) to leave generous headroom for same-ms bursts
    sequenceCounter = ((bytes[6]! & 0x07) << 8) | bytes[7]!;
  } else {
    sequenceCounter += 1;
    if (sequenceCounter > 0x0fff) {
      lastTimestampMs += 1;
      sequenceCounter = 0;
    }
    ts = lastTimestampMs;
  }

  // 48-bit big-endian Unix timestamp in milliseconds
  bytes[0] = Math.floor(ts / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(ts / 2 ** 32) & 0xff;
  bytes[2] = Math.floor(ts / 2 ** 24) & 0xff;
  bytes[3] = Math.floor(ts / 2 ** 16) & 0xff;
  bytes[4] = Math.floor(ts / 2 ** 8) & 0xff;
  bytes[5] = ts & 0xff;

  // Version 7 (0111) + 12-bit monotonic sequenceCounter
  bytes[6] = 0x70 | ((sequenceCounter >> 8) & 0x0f);
  bytes[7] = sequenceCounter & 0xff;

  // Variant RFC 4122 (10xxxxxx)
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
