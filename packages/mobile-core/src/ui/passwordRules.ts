// Password rules for instant feedback (spec 004 Q1 / FR-009). The rule itself is the contract's
// `passwordPolicy` (shared with the backend, which stays the authority); the three flags only say
// which part is missing so the hint can show it.
import { passwordPolicy } from "@visiteurs/contract";

export const PASSWORD_MIN_LENGTH = 8;

export interface PasswordRuleResult {
  length: boolean;
  letter: boolean;
  digit: boolean;
  /** All rules met, as decided by the contract's `passwordPolicy`. */
  ok: boolean;
}

export function checkPasswordRules(password: string): PasswordRuleResult {
  return {
    length: password.length >= PASSWORD_MIN_LENGTH,
    letter: /\p{L}/u.test(password),
    digit: /[0-9]/.test(password),
    ok: passwordPolicy.safeParse(password).success,
  };
}
