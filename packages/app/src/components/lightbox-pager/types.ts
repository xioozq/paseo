import type { ReactNode } from "react";
import type { ViewportPaging } from "@/components/zoomable-viewport/paging";

export interface LightboxPagerProps {
  count: number;
  index: number;
  onIndexChange: (index: number) => void;
  /**
   * Draws one page. `paging` is given to the page on screen only, so its viewport can hand a
   * swipe to the pager; it is undefined on web, where pages turn with the arrow keys.
   */
  renderPage: (index: number, paging: ViewportPaging | undefined) => ReactNode;
}
