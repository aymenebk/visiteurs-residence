// Signed export download links — like photo links (003 research D-3): `GET /v1/export-files/{id}
// ?exp=…&sig=…` takes no bearer token, the signature is the credential, issued only in supervisor
// responses and valid 10 minutes. The job row is still checked, so a deleted export's link dies.
import { createHmac, timingSafeEqual } from "node:crypto";

export const EXPORT_URL_TTL_SECONDS = 600;

const nowSeconds = () => Math.floor(Date.now() / 1000);

function mac(secret: string, exportId: string, exp: number): Buffer {
  // A distinct label, so a photo signature can never be replayed as an export signature.
  return createHmac("sha256", secret).update(`export.${exportId}.${exp}`).digest();
}

export function signedExportPath(
  secret: string,
  exportId: string,
  now: number = nowSeconds(),
): { url: string; exp: number } {
  const exp = now + EXPORT_URL_TTL_SECONDS;
  const sig = mac(secret, exportId, exp).toString("hex");
  return { url: `/v1/export-files/${exportId}?exp=${exp}&sig=${sig}`, exp };
}

export type ExportSignatureCheck =
  { ok: true } | { ok: false; reason: "malformed" | "expired" | "bad" };

/** Checks the raw query values. `exp` is valid up to and including its second. */
export function verifyExportSignature(
  secret: string,
  exportId: string,
  query: { exp?: unknown; sig?: unknown },
  now: number = nowSeconds(),
): ExportSignatureCheck {
  const { exp, sig } = query;
  if (typeof exp !== "string" || !/^\d{1,12}$/.test(exp)) return { ok: false, reason: "malformed" };
  if (typeof sig !== "string" || !/^[0-9a-f]+$/.test(sig))
    return { ok: false, reason: "malformed" };
  const expected = mac(secret, exportId, Number(exp));
  const given = Buffer.from(sig, "hex");
  // Signature before expiry, so an expired link does not reveal whether it was genuine.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: "bad" };
  }
  return Number(exp) < now ? { ok: false, reason: "expired" } : { ok: true };
}
