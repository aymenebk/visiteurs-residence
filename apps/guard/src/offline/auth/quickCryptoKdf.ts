// `Kdf` on react-native-quick-crypto (native scrypt, 005 research D-4). Measured on the phone by the
// spike 005:T002 (Redmi Note 10S): N = 16384 → 47 ms, N = 32768 → 95 ms, N = 65536 → 192 ms. The
// parameters used are stored with each verifier, so changing the default later does not lock anyone out.
import { randomBytes, scrypt } from "react-native-quick-crypto";

import type { Kdf, ScryptParams } from "./kdf";

const toHex = (bytes: ArrayLike<number>): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

export const quickCryptoKdf: Kdf = {
  randomSalt: () => toHex(randomBytes(16)),
  derive: (password: string, saltHex: string, params: ScryptParams) =>
    new Promise<string>((resolve, reject) => {
      scrypt(
        password,
        fromHex(saltHex),
        params.keyLength,
        // maxmem: Node's default (32 MB) is below what N = 65536 needs (64 MB).
        { N: params.N, r: params.r, p: params.p, maxmem: 256 * 1024 * 1024 },
        (error, key) =>
          error || !key ? reject(error ?? new Error("scrypt failed")) : resolve(toHex(key)),
      );
    }),
};
