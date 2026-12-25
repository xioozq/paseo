import { useCallback, useEffect, useMemo, useState } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { StyleSheet } from "react-native-unistyles";
import type { ViewportPaging } from "@/components/zoomable-viewport/paging";
import type { LightboxPagerProps } from "./types";

export type { LightboxPagerProps } from "./types";

/**
 * Several images side by side, one page wide each, like a photo album. The page on screen and its
 * neighbours are drawn; the page's own viewport moves the strip while a finger drags its fitted
 * content sideways (see `ViewportPaging`), and settles it on the next page or back.
 */
export function LightboxPager({ count, index, onIndexChange, renderPage }: LightboxPagerProps) {
  const [width, setWidth] = useState(0);
  const pageIndex = useSharedValue(index);
  const offset = useSharedValue(0);

  // A swipe has already moved the shared index by the time React hears of it. Any other change,
  // such as the image list growing while open, moves the strip here.
  useEffect(() => {
    if (pageIndex.value === index) return;
    pageIndex.value = index;
    offset.value = 0;
  }, [index, offset, pageIndex]);

  const paging = useMemo<ViewportPaging>(
    () => ({ index: pageIndex, offset, count, onIndexChange }),
    [count, offset, onIndexChange, pageIndex],
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    if (next > 0) setWidth(next);
  }, []);

  const stripStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -pageIndex.value * width + offset.value }],
  }));

  const pages: number[] = [];
  for (let page = Math.max(0, index - 1); page <= Math.min(count - 1, index + 1); page += 1) {
    pages.push(page);
  }

  return (
    <View onLayout={handleLayout} style={styles.root} testID="lightbox-pager">
      {width > 0 ? (
        // As wide as every page together: Android only delivers touches inside a view's bounds.
        <Animated.View style={[styles.strip, { width: count * width }, stripStyle]}>
          {pages.map((page) => (
            <View
              key={page}
              pointerEvents={page === index ? "box-none" : "none"}
              style={[styles.page, { left: page * width, width }]}
            >
              {renderPage(page, page === index ? paging : undefined)}
            </View>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create(() => ({
  root: { flex: 1, alignSelf: "stretch", overflow: "hidden" },
  strip: { position: "absolute", top: 0, bottom: 0, left: 0 },
  page: {
    position: "absolute",
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
}));
