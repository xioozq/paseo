import type { ComponentType, ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import type { ViewportFitOptions, ViewportSize } from "./geometry";
import type { ViewportPaging } from "./paging";

export interface ZoomableViewportAction {
  icon: ComponentType<{ size?: number; color?: string }>;
  label: string;
  onPress: () => void;
  testID?: string;
}

export interface ZoomableViewportProps {
  contentSize: ViewportSize;
  children: ReactNode;
  actions?: ZoomableViewportAction[];
  accessibilityLabel?: string;
  fit?: ViewportFitOptions;
  maxScale?: number;
  minScale?: number;
  onPressOutsideContent?: () => void;
  /**
   * Native only: a single tap anywhere in the viewport, content included. A double tap still
   * zooms, so the tap is reported once a second tap can no longer follow.
   */
  onPress?: () => void;
  /** Native only: while the content is at its fitted scale, a horizontal swipe turns the page. */
  paging?: ViewportPaging;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  wheelActivation?: "always" | "modifier";
}
