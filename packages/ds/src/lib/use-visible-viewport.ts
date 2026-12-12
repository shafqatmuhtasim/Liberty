import { useEffect, useState } from "react";

export interface VisibleViewport {
  /** True when the on-screen keyboard has shrunk the visual viewport on a phone or touch screen. */
  readonly keyboardOpen: boolean;
}

const KEYBOARD_THRESHOLD_PX = 120;

/**
 * Tracks the visible viewport (`window.visualViewport`) so phone keyboards on iOS Safari and Android
 * never cover a pinned composer or sheet. Writes `--app-height` and `--app-top` onto `:root`, ignoring
 * pinch-zoom so zoomed pages do not thrash layout.
 */
export function useVisibleViewport(): VisibleViewport {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    if (!vv) {
      root.style.setProperty("--app-height", "100dvh");
      root.style.setProperty("--app-top", "0px");
      return;
    }

    const sync = () => {
      // Ignore pinch-zoom gestures; only track keyboard/browser-bar viewport resizes.
      if (vv.scale > 1.01) return;
      const height = Math.round(vv.height);
      const top = Math.max(0, Math.round(vv.offsetTop));
      root.style.setProperty("--app-height", `${String(height)}px`);
      root.style.setProperty("--app-top", `${String(top)}px`);
      const shrunk = window.innerHeight - vv.height > KEYBOARD_THRESHOLD_PX;
      setKeyboardOpen(shrunk);
    };

    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    window.addEventListener("orientationchange", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      window.removeEventListener("orientationchange", sync);
      root.style.removeProperty("--app-height");
      root.style.removeProperty("--app-top");
    };
  }, []);

  return { keyboardOpen };
}
