import type { SharedValue } from "react-native-reanimated";

/**
 * Lets a viewport that shows one page of several hand a horizontal swipe to its pager while its
 * content sits at the fitted scale. The pager owns both values: `index` is the page on screen and
 * `offset` how far the strip of pages is dragged from it. The viewport writes them on the UI
 * thread, so the strip follows the finger without a round trip through React.
 */
export interface ViewportPaging {
  index: SharedValue<number>;
  offset: SharedValue<number>;
  count: number;
  /** Called on the JS thread once a swipe has settled on another page. */
  onIndexChange: (index: number) => void;
}

/** How far a release must have dragged, as a share of the page width, to turn the page. */
export const PAGE_TURN_DISTANCE = 0.2;
/** A flick this fast (points per second) turns the page whatever the distance. */
export const PAGE_TURN_VELOCITY = 600;
/** Past the first or last page the strip moves this share of the finger's distance. */
export const PAGE_EDGE_RESISTANCE = 0.3;

/** Where the strip sits while the finger drags it: with resistance where there is no page. */
export function pagingDragOffset(
  translationX: number,
  index: number,
  count: number,
  width: number,
): number {
  "worklet";
  const pullsPastFirst = translationX > 0 && index <= 0;
  const pullsPastLast = translationX < 0 && index >= count - 1;
  const offset =
    pullsPastFirst || pullsPastLast ? translationX * PAGE_EDGE_RESISTANCE : translationX;
  return Math.max(-width, Math.min(width, offset));
}

/** Which way a released swipe turns: -1 to the previous page, 1 to the next, 0 to stay. */
export function pagingSettleDelta(
  translationX: number,
  velocityX: number,
  index: number,
  count: number,
  width: number,
): -1 | 0 | 1 {
  "worklet";
  if (width <= 0 || count <= 1) return 0;
  const farEnough = Math.abs(translationX) > width * PAGE_TURN_DISTANCE;
  const fastEnough = Math.abs(velocityX) > PAGE_TURN_VELOCITY;
  if (!farEnough && !fastEnough) return 0;
  // A flick against the drag (dragged left, flicked back right) keeps the page.
  const direction = fastEnough ? Math.sign(velocityX) : Math.sign(translationX);
  if (direction === 0 || (farEnough && Math.sign(translationX) !== direction)) return 0;
  if (direction < 0 && index < count - 1) return 1;
  if (direction > 0 && index > 0) return -1;
  return 0;
}
