import { useOverlayRegistration, type KeyboardInputEvent } from "@/keyboard";
import { Modal } from "@/components/ui/modal";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import X from "lucide-react-native/icons/x";
import { useTranslation } from "react-i18next";
import type { AttachmentMetadata } from "@/attachments/types";
import {
  type AttachmentPreviewUrl,
  useAttachmentPreviewUrl,
} from "@/attachments/use-attachment-preview-url";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { isWeb } from "@/constants/platform";
import { SPACING } from "@/styles/theme";
import { WindowChromeRootRegion } from "@/utils/desktop-window";
import { ZoomableImage } from "@/components/zoomable-viewport/image";
import type { ViewportSize } from "@/components/zoomable-viewport/geometry";
import type { ViewportPaging } from "@/components/zoomable-viewport/paging";
import type { ZoomableViewportAction } from "@/components/zoomable-viewport/types";
import { LightboxPager } from "@/components/lightbox-pager";
import { useGlobalOverlayLayer } from "@/lib/overlay-root";
import { WindowSafeArea } from "@/window-layout";

export type ImageLightboxSource =
  | { type: "attachment"; metadata: AttachmentMetadata }
  | { type: "uri"; uri: string; contentSize?: ViewportSize };

interface AttachmentLightboxProps {
  source: ImageLightboxSource | null;
  /**
   * Every image of the message the opened one belongs to, in order, the opened one among them.
   * With more than one, the viewer pages through them: a sideways swipe on a phone, the arrow keys
   * on a keyboard. Without it, or when the opened image is not among them, it shows that one.
   */
  gallery?: readonly ImageLightboxSource[];
  onClose: () => void;
}

const LIGHTBOX_FIT = { padding: SPACING[4], maxWidth: 960, maxHeight: 640 };
const PAGE_KEYS = ["Escape", "ArrowLeft", "ArrowRight"] as const;
const CLOSE_KEYS = ["Escape"] as const;
const PAGE_STEPS: Partial<Record<string, -1 | 1>> = { ArrowLeft: -1, ArrowRight: 1 };

/** Identifies an image across renders, so the page on screen survives the list changing. */
export function lightboxSourceKey(source: ImageLightboxSource): string {
  return source.type === "attachment" ? `attachment:${source.metadata.id}` : `uri:${source.uri}`;
}

/** The images to page through and where the opened one sits among them. */
export function resolveLightboxPages(
  source: ImageLightboxSource | null,
  gallery: readonly ImageLightboxSource[] | undefined,
): { pages: readonly ImageLightboxSource[]; start: number } {
  if (!source) return { pages: [], start: 0 };
  if (gallery && gallery.length > 1) {
    const key = lightboxSourceKey(source);
    const start = gallery.findIndex((item) => lightboxSourceKey(item) === key);
    if (start >= 0) return { pages: gallery, start };
  }
  return { pages: [source], start: 0 };
}

export function AttachmentLightbox({ source, gallery, onClose }: AttachmentLightboxProps) {
  const { t } = useTranslation();
  const panelActive = useRetainedPanelActive();
  const open = source !== null && panelActive;
  const modalLayer = useGlobalOverlayLayer("modal", open);
  const { pages, start } = useMemo(() => resolveLightboxPages(source, gallery), [gallery, source]);
  const openedKey = source ? lightboxSourceKey(source) : null;
  // The page on screen, held by its image so it stays put when images before it arrive late.
  const [viewed, setViewed] = useState<{ opened: string | null; page: string | null }>({
    opened: openedKey,
    page: null,
  });
  if (viewed.opened !== openedKey) setViewed({ opened: openedKey, page: null });
  const viewedIndex =
    viewed.page === null ? -1 : pages.findIndex((page) => lightboxSourceKey(page) === viewed.page);
  const index = viewedIndex >= 0 ? viewedIndex : start;
  const paged = pages.length > 1;

  const showPage = useCallback(
    (next: number) => {
      const page = pages[next];
      if (!page) return;
      setViewed({ opened: openedKey, page: lightboxSourceKey(page) });
    },
    [openedKey, pages],
  );

  // The image belongs to the panel that opened it and closes for good when that panel leaves the
  // screen. On web the Modal portals out of the hidden panel, and the hidden chat is frozen on the
  // next commit, so the lightbox must also unmount in this inactive commit (see MenuSurface).
  useEffect(() => {
    if (source !== null && !panelActive) onClose();
  }, [onClose, panelActive, source]);

  const handleOverlayKeyDown = useCallback(
    (event: KeyboardInputEvent) => {
      const step = PAGE_STEPS[event.key] ?? 0;
      if (event.key !== "Escape" && (step === 0 || !paged)) return false;
      event.preventDefault();
      event.stopPropagation();
      if (step === 0) onClose();
      else showPage(index + step);
      return true;
    },
    [index, onClose, paged, showPage],
  );
  const overlayHandle = useOverlayRegistration({
    keys: paged ? PAGE_KEYS : CLOSE_KEYS,
    active: open,
    layer: modalLayer,
    onKeyDown: handleOverlayKeyDown,
  });

  const actions = useMemo(
    () => [
      {
        icon: X,
        label: t("message.attachments.closeImage"),
        onPress: onClose,
        testID: "attachment-lightbox-close",
      },
    ],
    [onClose, t],
  );

  const renderPage = useCallback(
    (page: number, paging: ViewportPaging | undefined) => {
      const pageSource = pages[page];
      if (!pageSource) return null;
      return (
        <LightboxPage
          actions={actions}
          onClose={onClose}
          paging={paging}
          source={pageSource}
          testID={page === index ? "attachment-lightbox" : `attachment-lightbox-page-${page}`}
        />
      );
    },
    [actions, index, onClose, pages],
  );

  if (!open) {
    return null;
  }

  return (
    <Modal transparent animationType="fade" statusBarTranslucent visible onRequestClose={onClose}>
      <View style={styles.root}>
        {/* The modal draws over the whole window: its insets are the window's, not the ones left
            where the image was opened (inside a sheet tab, the bottom one is already spent). */}
        <WindowSafeArea>
          <WindowChromeRootRegion corners="both">
            <View ref={overlayHandle.ref} tabIndex={isWeb ? -1 : undefined} style={styles.root}>
              <Pressable
                testID="attachment-lightbox-backdrop"
                tabIndex={isWeb ? -1 : undefined}
                accessibilityRole="button"
                accessibilityLabel={t("message.attachments.dismissImage")}
                onPress={onClose}
                style={styles.backdrop}
              />
              <LightboxImageArea counter={paged ? `${index + 1} / ${pages.length}` : null}>
                {paged ? (
                  <LightboxPager
                    count={pages.length}
                    index={index}
                    onIndexChange={showPage}
                    renderPage={renderPage}
                  />
                ) : (
                  renderPage(0, undefined)
                )}
              </LightboxImageArea>
            </View>
          </WindowChromeRootRegion>
        </WindowSafeArea>
      </View>
    </Modal>
  );
}

/** One image of the viewer: resolves where it is stored, then shows it or why it cannot. */
function LightboxPage({
  source,
  actions,
  onClose,
  paging,
  testID,
}: {
  source: ImageLightboxSource;
  actions: ZoomableViewportAction[];
  onClose: () => void;
  paging: ViewportPaging | undefined;
  testID: string;
}) {
  const { t } = useTranslation();
  const metadata = source.type === "attachment" ? source.metadata : null;
  const attachmentPreview = useAttachmentPreviewUrl(metadata);
  const image: AttachmentPreviewUrl =
    source.type === "uri" ? { status: "ready", url: source.uri } : attachmentPreview;
  const url = image.status === "ready" ? image.url : null;
  const contentSize = source.type === "uri" ? source.contentSize : undefined;
  const [errored, setErrored] = useState(false);
  const failed = errored || image.status === "failed";

  useEffect(() => {
    setErrored(false);
  }, [metadata?.id, url]);

  const handleImageError = useCallback(() => setErrored(true), []);

  if (failed) {
    return <Text style={styles.errorText}>{t("message.attachments.imageLoadFailed")}</Text>;
  }
  if (!url) return null;
  return (
    <ZoomableImage
      accessibilityLabel={t("composer.attachments.openImage")}
      actions={actions}
      contentSize={contentSize}
      fit={LIGHTBOX_FIT}
      onError={handleImageError}
      // On a phone a single tap anywhere closes the image, as in a photo album; a double tap
      // zooms. On web a click on the image is left for dragging it.
      onPress={isWeb ? undefined : onClose}
      onPressOutsideContent={onClose}
      paging={paging}
      style={styles.imageViewport}
      testID={testID}
      uri={url}
    />
  );
}

function LightboxImageArea({
  children,
  counter,
}: {
  children: ReactNode;
  /** Which image of how many, shown in the top-left corner while paging. */
  counter: string | null;
}) {
  const insets = useSafeAreaInsets();
  const style = useMemo(
    () => [
      styles.contentLayer,
      {
        paddingTop: insets.top,
        paddingRight: insets.right,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
      },
    ],
    [insets.bottom, insets.left, insets.right, insets.top],
  );
  return (
    <View pointerEvents="box-none" style={style}>
      <View pointerEvents="box-none" style={styles.imageArea}>
        {children}
      </View>
      {counter ? (
        <View
          pointerEvents="none"
          style={[styles.counter, { top: insets.top + SPACING[2], left: insets.left + SPACING[2] }]}
          testID="attachment-lightbox-counter"
        >
          <Text style={styles.counterText}>{counter}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.9)",
  },
  contentLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  imageArea: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  imageViewport: {
    flex: 1,
    width: "100%",
    alignSelf: "center",
  },
  counter: {
    position: "absolute",
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface2,
  },
  counterText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  errorText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
}));
