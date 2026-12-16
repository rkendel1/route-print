/** On the web, each screen on the stack is a history entry, so the browser's Back button goes back a screen. */
import { useEffect, useRef } from "react";

export function useHostHistory(depth: number, back: () => void): void {
  const recorded = useRef(0);
  const latest = useRef({ depth, back });
  latest.current = { depth, back };

  useEffect(() => {
    if (recorded.current === 0) {
      history.replaceState({ depth: 1 }, "");
      recorded.current = 1;
    }
    while (recorded.current < depth) history.pushState({ depth: ++recorded.current }, "");
    if (recorded.current > depth) {
      // The app's own back button: drop the entries it left behind.
      const by = depth - recorded.current;
      recorded.current = depth;
      history.go(by);
    }
  }, [depth]);

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const to = (e.state as { depth?: number } | null)?.depth ?? 1;
      if (to >= recorded.current) return;
      recorded.current = to;
      if (to < latest.current.depth) latest.current.back();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
}
