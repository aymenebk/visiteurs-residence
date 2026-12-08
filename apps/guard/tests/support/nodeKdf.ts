// scrypt through Node's crypto, for Jest. The phone uses react-native-quick-crypto (spike T002).
import { randomBytes, scrypt } from "node:crypto";

import type { Kdf, ScryptParams } from "../../src/offline/auth/kdf";

/** Cheap parameters: the tests check the logic, not the cost. */
export const TEST_SCRYPT_PARAMS: ScryptParams = { N: 1024, r: 8, p: 1, keyLength: 32 };

export const nodeKdf: Kdf = {
  randomSalt: () => randomBytes(16).toString("hex"),
  derive: (password, saltHex, params) =>
    new Promise((resolve, reject) => {
      scrypt(
        password,
        Buffer.from(saltHex, "hex"),
        params.keyLength,
        { N: params.N, r: params.r, p: params.p },
        (error, key) => (error ? reject(error) : resolve(key.toString("hex"))),
      );
    }),
};
