// Key derivation for the offline sign-in verifier (005 research D-4). The logic only knows this
// interface; the phone implementation (react-native-quick-crypto scrypt) is chosen and timed by the
// spike 005:T002 and wired in T019. Jest uses Node's scrypt.

export interface ScryptParams {
  /** CPU/memory cost (power of two). Tuned on a low-end phone to about 300 ms (D-4). */
  N: number;
  r: number;
  p: number;
  /** Length of the derived key in bytes. */
  keyLength: number;
}

/** Starting point, before the spike times it on the phone. */
export const DEFAULT_SCRYPT_PARAMS: ScryptParams = { N: 16384, r: 8, p: 1, keyLength: 32 };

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
