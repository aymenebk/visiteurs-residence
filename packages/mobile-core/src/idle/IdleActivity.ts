import { createContext, useContext } from "react";

const noop = (): void => undefined;

/** Provided by `IdleGuard`; call it for user activity that is not a touch on the guarded view. */
export const IdleActivityContext = createContext<() => void>(noop);

/**
 * Returns the function that records user activity with the nearest `IdleGuard` (a no-op outside
 * one). Soft-keyboard typing does not produce touches on the app's views, so inputs must call it.
 */
export function useIdleActivity(): () => void {
  return useContext(IdleActivityContext);
}
