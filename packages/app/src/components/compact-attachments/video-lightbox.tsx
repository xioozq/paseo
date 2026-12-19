import { createElement, useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import X from "lucide-react-native/icons/x";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { Modal } from "@/components/ui/modal";
import { findExistingAttachment, persistAttachmentFromBytes } from "@/attachments/service";
import { retainPinnedUploadAttachmentId } from "@/attachments/gc-retention";
import { useAttachmentPreviewUrl } from "@/attachments/use-attachment-preview-url";
import type { AttachmentMetadata } from "@/attachments/types";
import { buildDaemonUploadAttachmentId } from "@/attachments/utils";
import { resolveFilePreviewReadTarget } from "@/file-explorer/preview-target";
import { isWeb } from "@/constants/platform";
import { WindowSafeArea } from "@/window-layout";
import type { VideoAttachmentSource } from "./types";
import { writeNativeVideoPlayerHtml } from "./video-player-file";

function getParentFileUri(uri: string): string {
  const index = uri.lastIndexOf("/");
  return index > 0 ? uri.slice(0, index + 1) : uri;
}

export function VideoLightbox({
  source,
  client,
  onClose,
}: {
  source: VideoAttachmentSource | null;
  client?: Pick<DaemonClient, "readFile"> | null;
  onClose: () => void;
}) {
  const [metadata, setMetadata] = useState<AttachmentMetadata | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playerHtmlUri, setPlayerHtmlUri] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  useEffect(() => {
    if (!source) {
      setMetadata(null);
      setLoading(false);
      setError(null);
      setPlayerHtmlUri(null);
      setPlaybackError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setMetadata(null);
    setPlayerHtmlUri(null);
    setPlaybackError(null);

    const load = async () => {
      const localId = buildDaemonUploadAttachmentId(source.serverId, source.id);
      const existing = await findExistingAttachment({
        id: localId,
        mimeType: source.mimeType,
        fileName: source.fileName,
      });
      if (
        existing &&
        (source.size <= 0 || existing.byteSize == null || existing.byteSize === source.size)
      ) {
        void retainPinnedUploadAttachmentId(existing.id);
        return existing;
      }
      if (!client) {
        throw new Error("未连接到主机，无法加载视频。");
      }
      const target = resolveFilePreviewReadTarget({ path: source.path });
      if (!target) {
        throw new Error("视频路径无效。");
      }
      const file = await client.readFile(target.cwd, target.path);
      const persisted = await persistAttachmentFromBytes({
        id: localId,
        bytes: file.bytes,
        mimeType: source.mimeType || file.mime,
        fileName: source.fileName,
      });
      void retainPinnedUploadAttachmentId(persisted.id);
      return persisted;
    };

    void load()
      .then((result) => {
        if (!cancelled) {
          setMetadata(result);
          setLoading(false);
        }
        return undefined;
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "视频加载失败");
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, source]);

  const preview = useAttachmentPreviewUrl(metadata);
  const url = preview.status === "ready" ? preview.url : null;

  useEffect(() => {
    if (isWeb || !url) {
      setPlayerHtmlUri(null);
      return;
    }
    let cancelled = false;
    setPlayerHtmlUri(null);
    setPlaybackError(null);
    void writeNativeVideoPlayerHtml(url)
      .then((htmlUri) => {
        if (!cancelled) {
          setPlayerHtmlUri(htmlUri);
        }
        return undefined;
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPlaybackError(err instanceof Error ? err.message : "播放器初始化失败");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  const handleWebViewMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        code?: number;
        message?: string;
      };
      if (payload.type === "video_error") {
        setPlaybackError(
          `视频播放失败（code ${payload.code ?? 0}${payload.message ? `: ${payload.message}` : ""}）`,
        );
      }
    } catch {
      // Ignore malformed messages from WebView.
    }
  }, []);

  if (!source) return null;

  const displayError = error ?? playbackError ?? (preview.status === "failed" ? "视频加载失败" : null);
  const nativeReady = !isWeb && Boolean(playerHtmlUri) && Boolean(url);
  const waitingForPlayer = !isWeb && Boolean(url) && !playerHtmlUri && !displayError;

  return (
    <Modal transparent animationType="fade" statusBarTranslucent visible onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <WindowSafeArea>
          <VideoLightboxContent
            fileName={source.fileName}
            loading={loading || waitingForPlayer || (!displayError && !url)}
            error={displayError}
            url={url}
            playerHtmlUri={nativeReady ? playerHtmlUri : null}
            onClose={handleClose}
            onWebViewMessage={handleWebViewMessage}
          />
        </WindowSafeArea>
      </View>
    </Modal>
  );
}

function VideoLightboxContent({
  fileName,
  loading,
  error,
  url,
  playerHtmlUri,
  onClose,
  onWebViewMessage,
}: {
  fileName: string;
  loading: boolean;
  error: string | null;
  url: string | null;
  playerHtmlUri: string | null;
  onClose: () => void;
  onWebViewMessage: (event: WebViewMessageEvent) => void;
}) {
  const insets = useSafeAreaInsets();
  const readAccessUri = url ? getParentFileUri(url) : undefined;

  return (
    <View style={styles.contentRoot}>
      <View
        style={[
          styles.header,
          {
            paddingTop: Math.max(insets.top, 12),
            paddingLeft: Math.max(insets.left, 16),
            paddingRight: Math.max(insets.right, 16),
          },
        ]}
      >
        <Text numberOfLines={1} style={styles.title}>
          {fileName}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭视频"
          onPress={onClose}
          hitSlop={10}
          style={({ pressed }) => [styles.closeButton, pressed ? styles.closePressed : undefined]}
        >
          <X size={20} color="#ffffff" />
        </Pressable>
      </View>

      <View style={[styles.stage, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        {error ? (
          <View style={styles.center}>
            <Text style={styles.hint}>{error}</Text>
          </View>
        ) : loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#ffffff" />
            <Text style={styles.hint}>正在加载视频...</Text>
          </View>
        ) : isWeb && url ? (
          <View style={styles.webVideoWrap}>
            {createElement("video", {
              src: url,
              controls: true,
              autoPlay: true,
              playsInline: true,
              style: {
                maxWidth: "100%",
                maxHeight: "75vh",
                borderRadius: 12,
                backgroundColor: "#000000",
                outline: "none",
              },
            })}
          </View>
        ) : playerHtmlUri && readAccessUri ? (
          <WebView
            key={playerHtmlUri}
            source={{ uri: playerHtmlUri }}
            originWhitelist={["*"]}
            allowingReadAccessToURL={readAccessUri}
            allowFileAccess
            allowFileAccessFromFileURLs
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction={false}
            onMessage={onWebViewMessage}
            style={styles.nativeWebView}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create(() => ({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.94)",
  },
  contentRoot: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingBottom: 12,
  },
  title: {
    flex: 1,
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "500",
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  closePressed: {
    opacity: 0.72,
  },
  stage: {
    flex: 1,
    minHeight: 0,
    justifyContent: "center",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  hint: {
    color: "rgba(255, 255, 255, 0.85)",
    fontSize: 14,
  },
  webVideoWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  nativeWebView: {
    flex: 1,
    backgroundColor: "#000000",
  },
}));
