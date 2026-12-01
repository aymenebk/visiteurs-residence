import { useEffect, useRef, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { IdleTimer } from "./IdleTimer";

export interface IdleGuardProps {
  /** Inactivity delay in seconds; the timer is off while `undefined`. */
  timeoutSeconds: number | undefined;
  onIdle: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Wraps the signed-in UI: every user touch (capture phase) resets the idle countdown. */
export function IdleGuard({ timeoutSeconds, onIdle, children, style, testID }: IdleGuardProps) {
  const onIdleRef = useRef(onIdle);
  onIdleRef.current = onIdle;
  const timerRef = useRef<IdleTimer | null>(null);

  useEffect(() => {
    if (timeoutSeconds === undefined) return undefined;
    const timer = new IdleTimer({
      timeoutMs: timeoutSeconds * 1000,
      onIdle: () => onIdleRef.current(),
    });
    timerRef.current = timer;
    timer.start();
    return () => {
      timer.stop();
      timerRef.current = null;
    };
  }, [timeoutSeconds]);

  return (
    <View
      testID={testID}
      style={[{ flex: 1 }, style]}
      onTouchStartCapture={() => timerRef.current?.touch()}
    >
      {children}
    </View>
  );
}
