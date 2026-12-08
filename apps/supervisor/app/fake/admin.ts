// Fake data for the administration screens of feature 004 (task 004:T005), shaped like
// specs/004-account-admin-contacts/contracts/admin.openapi.yaml (draft 1.3.0) and enforcing its
// rules, so the screens' error paths can be tried before the contract mock exists. The Zod
// schemas arrive with 004:T001; until then the types below mirror the draft.
import { checkPasswordRules } from "@visiteurs/mobile-core";

/** Error codes of the draft that the admin screens handle (open enum, 002 D-8). */
export type AdminErrorCode =
  | "IDENTIFIER_TAKEN"
  | "ACTIVE_GUARD_LIMIT"
  | "GUARD_NOT_FOUND"
  | "PASSWORD_POLICY"
  | "PHONE_INVALID"
  | "CURRENT_PASSWORD_WRONG"
  | "PASSWORD_UNCHANGED"
  | "VALIDATION_FAILED";

export class AdminError extends Error {
  constructor(readonly code: AdminErrorCode) {
    super(code);
    this.name = "AdminError";
  }
}

export interface GuardAccount {
  id: string;
  identifier: string;
  active: boolean;
  mustChangePassword: boolean;
  lock: { locked: boolean; lockedUntil: string | null; failedCount: number };
  createdAt: string;
  deactivatedAt: string | null;
}

export interface GuardList {
  activeCount: number;
  /** CDC §10: 10 active guards at most. */
  activeLimit: number;
  items: GuardAccount[];
}

export interface BlocContact {
  number: number;
  representativeName: string | null;
  representativePhone: string | null;
}

export interface BlocPatch {
  representativeName?: string | null;
  representativePhone?: string | null;
}

export interface AdminSource {
  listGuards: () => Promise<GuardList>;
  createGuard: (input: { identifier: string; initialPassword: string }) => Promise<GuardAccount>;
  setGuardPassword: (guardId: string, newPassword: string) => Promise<void>;
  deactivateGuard: (guardId: string) => Promise<void>;
  reactivateGuard: (guardId: string) => Promise<void>;
  unlockGuard: (guardId: string) => Promise<void>;
  /** The Responsable's own password (004:T022); the other sessions of the account end. */
  changeOwnPassword: (input: { currentPassword: string; newPassword: string }) => Promise<void>;
  listBlocs: () => Promise<BlocContact[]>;
  updateBloc: (number: number, patch: BlocPatch) => Promise<BlocContact>;
}

export const ACTIVE_GUARD_LIMIT = 10;
export const IDENTIFIER_PATTERN = /^[A-Za-z0-9._-]{1,32}$/;
const PHONE_PATTERN = /^\+?[0-9]{8,15}$/;
export const NAME_MAX = 80;

/** Spaces, dots and dashes removed, then `^\+?[0-9]{8,15}$`; null when it is not a phone number. */
export function normalizePhone(text: string): string | null {
  const digits = text.replace(/[\s.-]/g, "");
  return PHONE_PATTERN.test(digits) ? digits : null;
}

const guardId = (n: number) => `00000000-0000-4000-8000-0000000d${String(n).padStart(4, "0")}`;
const MINUTE = 60_000;

/** In-memory `AdminSource` with the accounts of the quickstart (g01, g02, glocked) plus extras. */
export function createFakeAdmin(now: () => number = Date.now): AdminSource {
  const iso = (ms: number) => new Date(ms).toISOString();
  const unlocked = { locked: false, lockedUntil: null, failedCount: 0 };
  let next = 5;
  const guards: GuardAccount[] = [
    {
      id: "00000000-0000-4000-8000-0000000000a1", // same as fake/monitoring.ts
      identifier: "g01",
      active: true,
      mustChangePassword: false,
      lock: unlocked,
      createdAt: iso(now() - 90 * 24 * 60 * MINUTE),
      deactivatedAt: null,
    },
    {
      id: "00000000-0000-4000-8000-0000000000a2", // same as fake/monitoring.ts
      identifier: "g02",
      active: true,
      mustChangePassword: false,
      lock: { locked: false, lockedUntil: null, failedCount: 4 },
      createdAt: iso(now() - 90 * 24 * 60 * MINUTE),
      deactivatedAt: null,
    },
    {
      id: guardId(3),
      identifier: "glocked",
      active: true,
      mustChangePassword: false,
      lock: { locked: true, lockedUntil: iso(now() + 15 * MINUTE), failedCount: 5 },
      createdAt: iso(now() - 30 * 24 * 60 * MINUTE),
      deactivatedAt: null,
    },
    {
      id: guardId(4),
      identifier: "g04",
      active: false,
      mustChangePassword: false,
      lock: unlocked,
      createdAt: iso(now() - 200 * 24 * 60 * MINUTE),
      deactivatedAt: iso(now() - 10 * 24 * 60 * MINUTE),
    },
  ];
  const blocs: BlocContact[] = Array.from({ length: 11 }, (_, i) => ({
    number: i + 1,
    representativeName: `Représentant bloc ${String(i + 1).padStart(2, "0")}`,
    representativePhone: `055512${String(3400 + i)}`,
  }));
  blocs[6] = { number: 7, representativeName: null, representativePhone: null };
  blocs[8] = { number: 9, representativeName: "Mme Benali", representativePhone: null };

  let ownPassword = "Responsable01";
  const activeCount = () => guards.filter((g) => g.active).length;
  const clone = <T>(v: T): T => structuredClone(v);

  return {
    listGuards: () =>
      Promise.resolve({
        activeCount: activeCount(),
        activeLimit: ACTIVE_GUARD_LIMIT,
        items: clone(guards),
      }),
    createGuard: ({ identifier, initialPassword }) => {
      if (!IDENTIFIER_PATTERN.test(identifier))
        return Promise.reject(new AdminError("VALIDATION_FAILED"));
      if (!checkPasswordRules(initialPassword).ok)
        return Promise.reject(new AdminError("PASSWORD_POLICY"));
      if (guards.some((g) => g.identifier.toLowerCase() === identifier.toLowerCase()))
        return Promise.reject(new AdminError("IDENTIFIER_TAKEN"));
      if (activeCount() >= ACTIVE_GUARD_LIMIT)
        return Promise.reject(new AdminError("ACTIVE_GUARD_LIMIT"));
      const created: GuardAccount = {
        id: guardId(next),
        identifier,
        active: true,
        // The new guard must change the initial password at first login (spec 004 Q2).
        mustChangePassword: true,
        lock: unlocked,
        createdAt: iso(now()),
        deactivatedAt: null,
      };
      next += 1;
      guards.push(created);
      return Promise.resolve(clone(created));
    },
    setGuardPassword: (id, newPassword) => {
      const g = guards.find((x) => x.id === id);
      if (!g) return Promise.reject(new AdminError("GUARD_NOT_FOUND"));
      if (!checkPasswordRules(newPassword).ok)
        return Promise.reject(new AdminError("PASSWORD_POLICY"));
      // Treated like an initial password: must change at next login; lockout cleared (Q5).
      g.mustChangePassword = true;
      g.lock = unlocked;
      return Promise.resolve();
    },
    deactivateGuard: (id) => {
      const g = guards.find((x) => x.id === id);
      if (!g) return Promise.reject(new AdminError("GUARD_NOT_FOUND"));
      if (g.active) {
        g.active = false;
        g.deactivatedAt = iso(now());
      }
      return Promise.resolve();
    },
    reactivateGuard: (id) => {
      const g = guards.find((x) => x.id === id);
      if (!g) return Promise.reject(new AdminError("GUARD_NOT_FOUND"));
      if (!g.active) {
        if (activeCount() >= ACTIVE_GUARD_LIMIT)
          return Promise.reject(new AdminError("ACTIVE_GUARD_LIMIT"));
        g.active = true;
        g.deactivatedAt = null;
      }
      return Promise.resolve();
    },
    unlockGuard: (id) => {
      const g = guards.find((x) => x.id === id);
      if (!g) return Promise.reject(new AdminError("GUARD_NOT_FOUND"));
      g.lock = unlocked;
      return Promise.resolve();
    },
    changeOwnPassword: ({ currentPassword, newPassword }) => {
      if (!checkPasswordRules(newPassword).ok)
        return Promise.reject(new AdminError("PASSWORD_POLICY"));
      if (currentPassword !== ownPassword)
        return Promise.reject(new AdminError("CURRENT_PASSWORD_WRONG"));
      if (newPassword === ownPassword) return Promise.reject(new AdminError("PASSWORD_UNCHANGED"));
      ownPassword = newPassword;
      return Promise.resolve();
    },
    listBlocs: () => Promise.resolve(clone(blocs)),
    updateBloc: (number, patch) => {
      const bloc = blocs.find((b) => b.number === number);
      if (!bloc || Object.keys(patch).length === 0)
        return Promise.reject(new AdminError("VALIDATION_FAILED"));
      let phone = bloc.representativePhone;
      if (patch.representativePhone !== undefined) {
        if (patch.representativePhone === null) phone = null;
        else {
          const normalized = normalizePhone(patch.representativePhone);
          if (!normalized) return Promise.reject(new AdminError("PHONE_INVALID"));
          phone = normalized;
        }
      }
      if (patch.representativeName && patch.representativeName.length > NAME_MAX)
        return Promise.reject(new AdminError("VALIDATION_FAILED"));
      bloc.representativePhone = phone;
      if (patch.representativeName !== undefined)
        bloc.representativeName = patch.representativeName;
      return Promise.resolve(clone(bloc));
    },
  };
}
