import { useEffect, type RefObject } from "react";

/**
 * Tells `page` how much of itself can be seen, as `--visible-height` and `--visible-top`. A tablet
 * lays its on-screen keyboard over the page and only reports it here. When it opens, `keep` and the
 * field being typed in are brought into what is left.
 */
export function useVisibleArea(
  page: RefObject<HTMLElement | null>,
  keep: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => {
      const style = page.current?.style;
      // Zooming in with two fingers shows less as well, but then nothing is covered.
      const zoomed = view.scale > 1.01;
      style?.setProperty("--visible-height", `${Math.round(view.height * view.scale)}px`);
      style?.setProperty("--visible-top", `${zoomed ? 0 : Math.round(view.offsetTop)}px`);
      return zoomed;
    };
    const resized = () => {
      const typing = document.activeElement;
      if (fit() || !(typing instanceof HTMLInputElement)) return;
      keep.current?.scrollIntoView({ block: "nearest" });
      typing.scrollIntoView({ block: "nearest" });
    };
    fit();
    view.addEventListener("resize", resized);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", resized);
      view.removeEventListener("scroll", fit);
    };
  }, [page, keep]);
}
