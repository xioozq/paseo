import type { LightboxPagerProps } from "./types";

export type { LightboxPagerProps } from "./types";

/** On web only the page on screen is drawn; the lightbox turns pages with the arrow keys. */
export function LightboxPager({ index, renderPage }: LightboxPagerProps) {
  return <>{renderPage(index, undefined)}</>;
}
