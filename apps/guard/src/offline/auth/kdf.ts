// Key derivation for the offline sign-in verifier (005 research D-4). The logic only knows this
// interface; the phone implementation is quickCryptoKdf.ts. Jest uses Node's scrypt.

export interface ScryptParams {
  /** CPU/memory cost (power of two). Tuned on a low-end phone to about 300 ms (D-4). */
  N: number;
  r: number;
  p: number;
  /** Length of the derived key in bytes. */
  keyLength: number;
}

/** Settled at the sign-off 005:T012: 192 ms and 64 MB on a Redmi Note 10S (spike-offline.md §3.6). */
export const DEFAULT_SCRYPT_PARAMS: ScryptParams = { N: 65536, r: 8, p: 1, keyLength: 32 };

export interface Kdf {
  /** A fresh random salt, hex encoded (16 bytes). */
  randomSalt(): string;
  /** scrypt(password, salt) as a hex string. */
  derive(password: string, saltHex: string, params: ScryptParams): Promise<string>;
}

/** Compares two hex strings without stopping at the first difference. */
export function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
