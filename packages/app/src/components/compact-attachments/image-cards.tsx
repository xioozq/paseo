import { useCallback, useMemo } from "react";
import { ActivityIndicator, Image, Pressable, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import Play from "lucide-react-native/icons/play";
import X from "lucide-react-native/icons/x";
import { useAttachmentPreviewUrl } from "@/attachments/use-attachment-preview-url";
import type { AttachmentMetadata } from "@/attachments/types";
import type { AttachmentEntry } from "./types";

const DRAFT_CARD_SIZE = 72;
const SENT_SINGLE_WIDTH = 168;
const SENT_SINGLE_HEIGHT = 124;
const SENT_MULTI_SIZE = 92;
const CARD_RADIUS = 12;

export function AttachmentImageCards({
  entries,
  disabled,
  availableWidth,
  onOpen,
}: {
  entries: readonly AttachmentEntry[];
  disabled: boolean;
  availableWidth?: number | null;
  onOpen: (entry: AttachmentEntry) => void;
}) {
  const isSingleSent = entries.length === 1 && entries[0]?.onRemove === null;
  const containerStyle = useMemo(
    () => [
      styles.grid,
      typeof availableWidth === "number" ? { maxWidth: availableWidth } : undefined,
    ],
    [availableWidth],
  );

  return (
    <View style={containerStyle} testID="attachment-image-cards">
      {entries.map((entry) => (
        <MediaCard
          key={entry.key}
          entry={entry}
          disabled={disabled}
          isSingleSent={isSingleSent}
          onOpen={onOpen}
        />
      ))}
    </View>
  );
}

function MediaCard({
  entry,
  disabled,
  isSingleSent,
  onOpen,
}: {
  entry: AttachmentEntry;
  disabled: boolean;
  isSingleSent: boolean;
  onOpen: (entry: AttachmentEntry) => void;
}) {
  const { onRemove } = entry;
  const isPendingVideo = entry.lead.type === "pending_video";
  const isDraft = onRemove !== null || isPendingVideo;
  const isVideo = entry.lead.type === "video";
  const metadata =
    entry.lead.type === "image"
      ? entry.lead.metadata
      : entry.lead.type === "video"
        ? entry.lead.posterMetadata
        : null;
  const width = isDraft
    ? DRAFT_CARD_SIZE
    : isSingleSent
      ? SENT_SINGLE_WIDTH
      : SENT_MULTI_SIZE;
  const height = isDraft
    ? DRAFT_CARD_SIZE
    : isSingleSent
      ? SENT_SINGLE_HEIGHT
      : SENT_MULTI_SIZE;
  const playCircleSize = isDraft ? 30 : isSingleSent ? 44 : 34;
  const playIconSize = isDraft ? 14 : isSingleSent ? 20 : 16;

  const handleOpen = useCallback(() => onOpen(entry), [entry, onOpen]);

  if (isPendingVideo) {
    return (
      <View
        style={[styles.cardShell, { width, height }]}
        accessibilityLabel={entry.openLabel}
        testID={entry.testID}
      >
        <View style={[styles.cardFrame, styles.pendingVideoFrame, { width, height }]}>
          <ActivityIndicator size="small" color="#71717a" />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.cardShell, { width, height }]} testID={entry.testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={entry.openLabel}
        disabled={entry.open === null || disabled}
        onPress={handleOpen}
        style={({ pressed }) => [
          styles.cardFrame,
          isVideo ? styles.videoFrame : undefined,
          { width, height },
          pressed ? styles.cardPressed : undefined,
        ]}
      >
        {metadata ? (
          <MediaCardPreview metadata={metadata} width={width} height={height} />
        ) : (
          <View style={[isVideo ? styles.videoPlaceholder : styles.placeholder, { width, height }]} />
        )}

        {isVideo ? (
          <View
            pointerEvents="none"
            style={[styles.videoOverlay, { width, height }]}
          >
            <View
              style={[
                styles.playButton,
                {
                  width: playCircleSize,
                  height: playCircleSize,
                  borderRadius: playCircleSize / 2,
                },
              ]}
            >
              <Play
                size={playIconSize}
                color="#ffffff"
                fill="#ffffff"
                style={styles.playIconNudge}
              />
            </View>
            {entry.type && !isDraft ? (
              <View style={styles.videoBadge}>
                <Text numberOfLines={1} style={styles.videoBadgeText}>
                  {entry.type}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </Pressable>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={entry.removeLabel}
          disabled={disabled}
          onPress={onRemove}
          hitSlop={6}
          style={({ pressed }) => [
            styles.removeBadge,
            pressed ? styles.removeBadgePressed : undefined,
          ]}
        >
          <X size={11} color="#ffffff" strokeWidth={2.5} />
        </Pressable>
      ) : null}
    </View>
  );
}

function MediaCardPreview({
  metadata,
  width,
  height,
}: {
  metadata: AttachmentMetadata;
  width: number;
  height: number;
}) {
  const preview = useAttachmentPreviewUrl(metadata);
  const uri = preview.status === "ready" ? preview.url : null;
  const source = useMemo(() => (uri ? { uri } : null), [uri]);

  if (!source) {
    return <View style={[styles.placeholder, { width, height }]} />;
  }

  return (
    <Image
      source={source}
      resizeMode="cover"
      style={{ width, height, borderRadius: CARD_RADIUS - 1 }}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    gap: theme.spacing[2],
    paddingTop: 2,
  },
  cardShell: {
    position: "relative",
  },
  cardFrame: {
    position: "relative",
    borderRadius: CARD_RADIUS,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface2,
    overflow: "hidden",
  },
  pendingVideoFrame: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface2,
  },
  videoFrame: {
    backgroundColor: "#18181b",
  },
  cardPressed: {
    opacity: 0.85,
  },
  placeholder: {
    backgroundColor: theme.colors.surface2,
  },
  videoPlaceholder: {
    backgroundColor: "#27272a",
  },
  videoOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.22)",
  },
  playButton: {
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderWidth: 1.25,
    borderColor: "rgba(255, 255, 255, 0.48)",
    alignItems: "center",
    justifyContent: "center",
  },
  playIconNudge: {
    marginLeft: 2,
  },
  videoBadge: {
    position: "absolute",
    left: 6,
    bottom: 6,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    backgroundColor: "rgba(0, 0, 0, 0.58)",
  },
  videoBadgeText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  removeBadge: {
    position: "absolute",
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: theme.borderRadius.full,
    backgroundColor: "#18181b",
    borderWidth: 1.5,
    borderColor: theme.colors.surface0,
    alignItems: "center",
    justifyContent: "center",
    ...theme.shadow.sm,
  },
  removeBadgePressed: {
    opacity: 0.8,
  },
}));
