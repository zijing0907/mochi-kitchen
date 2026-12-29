import { ClientOnly } from "@tanstack/react-router";
import { Component, Suspense, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

class Catch extends Component<{ instead: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.instead : this.props.children;
  }
}

/**
 * Where a map goes on a page. Maps are downloaded on their own and only in the browser. When that
 * fails just the map is missing: the page around it stays, with everything typed there.
 */
export function MapArea({ failed, children }: { failed: string; children: ReactNode }) {
  const { t } = useI18n();
  const box =
    "flex h-56 w-full items-center justify-center rounded-xl bg-muted px-6 text-center text-xs leading-5 text-muted-foreground";
  const loading = <div className={box}>{t("mapLoading")}</div>;
  return (
    <Catch
      instead={
        <div role="alert" data-testid="map-failed" className={box}>
          {failed}
        </div>
      }
    >
      <ClientOnly fallback={loading}>
        <Suspense fallback={loading}>{children}</Suspense>
      </ClientOnly>
    </Catch>
  );
}
