// TEMPORARY local copy of the password policy (spec 004 Q1 / FR-009): at least 8 characters, with
// at least one letter and one digit. Task 004:T010 replaces it with `passwordPolicy` from
// `@visiteurs/contract`; the server remains the authority either way.

export const PASSWORD_MIN_LENGTH = 8;

export interface PasswordRuleResult {
  length: boolean;
  letter: boolean;
  digit: boolean;
  /** All rules met. */
  ok: boolean;
}

export function checkPasswordRules(password: string): PasswordRuleResult {
  const length = password.length >= PASSWORD_MIN_LENGTH;
  const letter = /\p{L}/u.test(password);
  const digit = /\p{Nd}/u.test(password);
  return { length, letter, digit, ok: length && letter && digit };
}
