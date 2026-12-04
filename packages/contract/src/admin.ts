// Feature 004 — specs/004-account-admin-contacts/contracts/admin.openapi.yaml and changes.md,
// with the batch 2 answers (specs/contract-reviews/batch-2.md, Q4–Q5).
import { z } from "zod";

import { BlocNumber } from "./blocs";
import { DateTime, Uuid } from "./common";

/** Maximum of active guards (CDC §10; deactivated accounts do not count — [DECISION]). */
export const ACTIVE_GUARD_LIMIT = 10;

/**
 * Password rule for both roles (spec 004 Q1 [DECISION]): at least 8 characters, with at least one
 * letter and one digit. The same rule runs in both apps (instant feedback) and in the backend.
 */
export const passwordPolicy = z
  .string()
  .min(8)
  .max(128)
  .refine((p) => /\p{L}/u.test(p), { message: "At least one letter" })
  .refine((p) => /[0-9]/.test(p), { message: "At least one digit" });

/** Guard identifiers: 1–32 letters, digits, `.`, `_`, `-`, compared without case ([DECISION]). */
export const GUARD_IDENTIFIER_PATTERN = /^[A-Za-z0-9._-]{1,32}$/;

/** Spaces, dots and dashes removed; then `^\+?[0-9]{8,15}$` (research 004 D-5). */
export function normalizePhone(raw: string): string {
  return raw.replace(/[\s.-]/g, "");
}
export const PHONE_PATTERN = /^\+?[0-9]{8,15}$/;

export const ChangeOwnPasswordRequest = z.strictObject({
  currentPassword: z.string().max(256),
  newPassword: passwordPolicy,
});
export type ChangeOwnPasswordRequest = z.infer<typeof ChangeOwnPasswordRequest>;

export const CreateGuardRequest = z.strictObject({
  identifier: z.string().regex(GUARD_IDENTIFIER_PATTERN),
  initialPassword: passwordPolicy,
});
export type CreateGuardRequest = z.infer<typeof CreateGuardRequest>;

/** The reset sets mustChangePassword, revokes the guard's sessions and clears the lockout (Q5). */
export const ResetGuardPasswordRequest = z.strictObject({ newPassword: passwordPolicy });
export type ResetGuardPasswordRequest = z.infer<typeof ResetGuardPasswordRequest>;

export const GuardAccount = z.object({
  id: Uuid,
  identifier: z.string(),
  active: z.boolean(),
  mustChangePassword: z.boolean(),
  lock: z.object({
    locked: z.boolean(),
    lockedUntil: DateTime.nullable(),
    failedCount: z.int().min(0),
  }),
  createdAt: DateTime,
  deactivatedAt: DateTime.nullable(),
});
export type GuardAccount = z.infer<typeof GuardAccount>;

export const GuardList = z.object({
  activeCount: z.int().min(0),
  activeLimit: z.int(),
  items: z.array(GuardAccount),
});
export type GuardList = z.infer<typeof GuardList>;

export const UpdateBlocRequest = z
  .strictObject({
    representativeName: z.string().max(80).nullable().optional(),
    representativePhone: z
      .string()
      .refine((p) => PHONE_PATTERN.test(normalizePhone(p)), { message: "Not a phone number" })
      .nullable()
      .optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });
export type UpdateBlocRequest = z.infer<typeof UpdateBlocRequest>;

export const GuardIdParams = z.strictObject({ guardId: Uuid });
export const BlocNumberParams = z.strictObject({ number: z.coerce.number().pipe(BlocNumber) });
