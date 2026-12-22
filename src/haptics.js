// Small vibrations on phones that support them. Everything also has a visible change,
// so nothing is lost where vibration is missing or switched off.
import { WebHaptics } from "web-haptics";

const KEY = "ccr:haptics";
let engine = null;
let on = true;
try { on = localStorage.getItem(KEY) !== "off"; } catch { /* storage blocked: stay on */ }

const PATTERNS = {
  tick: [{ duration: 8, intensity: 0.4 }],
  select: [{ duration: 15, intensity: 0.6 }],
  done: "success",
  error: "error",
};

export function haptic(name) {
  if (!on || !window.matchMedia("(pointer: coarse)").matches) return;
  try {
    engine ??= new WebHaptics();
    engine.trigger(PATTERNS[name])?.catch?.(() => {});
  } catch { /* never let feedback break an action */ }
}
export const hapticsOn = () => on;
export function setHaptics(v) {
  on = v;
  try { localStorage.setItem(KEY, v ? "on" : "off"); } catch { /* not saved */ }
  if (v) haptic("select");
}
