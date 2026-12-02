import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { AppState, Keyboard, View, type StyleProp, type ViewStyle } from "react-native";
import { IdleActivityContext } from "./IdleActivity";
import { IdleTimer } from "./IdleTimer";

export interface IdleGuardProps {
  /** Inactivity delay in seconds; the timer is off while `undefined`. */
  timeoutSeconds: number | undefined;
  onIdle: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Wraps the signed-in UI. Activity resets the idle countdown when it is:
 * - a touch anywhere in the subtree (capture phase);
 * - the soft keyboard opening or closing;
 * - typing in a `TextField` (through `useIdleActivity`).
 * When the app returns to the foreground the elapsed time is checked at once, because JS timers
 * do not run reliably in the background.
 */
export function IdleGuard({ timeoutSeconds, onIdle, children, style, testID }: IdleGuardProps) {
  const onIdleRef = useRef(onIdle);
  onIdleRef.current = onIdle;
  const timerRef = useRef<IdleTimer | null>(null);
  const touch = useCallback(() => timerRef.current?.touch(), []);

  useEffect(() => {
    if (timeoutSeconds === undefined) return undefined;
    const timer = new IdleTimer({
      timeoutMs: timeoutSeconds * 1000,
      onIdle: () => onIdleRef.current(),
    });
    timerRef.current = timer;
    timer.start();

    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") timer.check();
    });
    const keyboardShow = Keyboard.addListener("keyboardDidShow", () => timer.touch());
    const keyboardHide = Keyboard.addListener("keyboardDidHide", () => timer.touch());

    return () => {
      appState.remove();
      keyboardShow.remove();
      keyboardHide.remove();
      timer.stop();
      timerRef.current = null;
    };
  }, [timeoutSeconds]);

  return (
    <IdleActivityContext.Provider value={touch}>
      <View testID={testID} style={[{ flex: 1 }, style]} onTouchStartCapture={touch}>
        {children}
      </View>
    </IdleActivityContext.Provider>
  );
}
