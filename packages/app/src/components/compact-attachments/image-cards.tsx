import { useCallback, useMemo } from "react";
import { Image, Pressable, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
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
        <ImageCard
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

function ImageCard({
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
  const isDraft = onRemove !== null;
  const metadata = entry.lead.type === "image" ? entry.lead.metadata : null;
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

  const handleOpen = useCallback(() => onOpen(entry), [entry, onOpen]);

  return (
    <View style={[styles.cardShell, { width, height }]} testID={entry.testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={entry.openLabel}
        disabled={entry.open === null || disabled}
        onPress={handleOpen}
        style={({ pressed }) => [
          styles.cardFrame,
          { width, height },
          pressed ? styles.cardPressed : undefined,
        ]}
      >
        {metadata ? (
          <ImageCardPreview metadata={metadata} width={width} height={height} />
        ) : (
          <View style={[styles.placeholder, { width, height }]} />
        )}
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

function ImageCardPreview({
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
    borderRadius: CARD_RADIUS,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface2,
    overflow: "hidden",
  },
  cardPressed: {
    opacity: 0.85,
  },
  placeholder: {
    backgroundColor: theme.colors.surface2,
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
