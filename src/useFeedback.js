import { useCallback, useState } from "react";

const PATTERN = { tick: 8, cross: 24, done: [14, 60, 14], fail: [18, 50, 18, 50, 18] };

/**
 * A vibration and its visible partner. `cue(kind)` is a class name that alternates, so the
 * same animation starts again each time. The switch turns off vibration, never the cue.
 */
export function useFeedback(vibrate) {
  const [n, setN] = useState({ tick: 0, cross: 0, done: 0, fail: 0 });
  const fire = useCallback((kind) => {
    try { if (vibrate) navigator.vibrate?.(PATTERN[kind]); } catch { /* the cue still shows */ }
    setN((old) => ({ ...old, [kind]: old[kind] + 1 }));
  }, [vibrate]);
  return { fire, cue: (kind) => (n[kind] ? kind + (n[kind] % 2) : "") };
}
