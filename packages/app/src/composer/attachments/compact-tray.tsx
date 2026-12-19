import { useMemo, type ReactElement } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { AgentAttachment } from "@getpaseo/protocol/messages";
import type { AttachmentMetadata, ComposerAttachment } from "@/attachments/types";
import {
  getAgentAttachmentPillContent,
  getFilePillContent,
  getForgeItemPillContent,
  getForgeItemReference,
  getWorkspaceFilePillContent,
  type AttachmentPillContent,
} from "@/attachments/attachment-pill-content";
import { resolveVideoMimeType } from "@/attachments/file-types";
import { useDaemonUploadedImages } from "@/attachments/use-daemon-uploaded-image";
import { CompactAttachments, type AttachmentEntry } from "@/components/compact-attachments";
import {
  contentEntry,
  fileKind,
  imageEntry,
  videoEntry,
  type AttachmentEntryActions,
} from "@/components/compact-attachments/entries";
import type { VideoAttachmentSource } from "@/components/compact-attachments/types";
import { composerWorkspaceAttachment } from "@/composer/attachments/workspace";
import { getWorkspaceFileAttachmentKey } from "@/attachments/workspace-file";
import { getAttachmentKey } from "@/composer/attachments/workspace-cleanup";
import { getPluginResourcePillContent } from "@/plugins/attachments/pill";
import { useInstalledPlugins } from "@/plugins/registry";
import type { InstalledPlugin } from "@/plugins/types";
import { useHostRuntimeClient } from "@/runtime/host-runtime";

export interface ComposerPendingFile {
  id: number;
  fileName: string;
}

export interface ComposerAttachmentLabels {
  openImage: string;
  removeImage: string;
  removeFile: string;
  openGithub: (kind: string, numberLabel: string) => string;
  removeGithub: (kind: string, numberLabel: string) => string;
}

interface ComposerCompactAttachmentsProps {
  serverId: string;
  attachments: readonly ComposerAttachment[];
  pendingFiles: readonly ComposerPendingFile[];
  /** The glyph a file shows while it uploads. */
  pendingIcon: ReactElement;
  isComposerLocked: boolean;
  onOpen: (attachment: ComposerAttachment) => void;
  onRemove: (index: number) => void;
  labels: ComposerAttachmentLabels;
}

/** The composer's draft attachments on a phone: see `CompactAttachments`. */
export function ComposerCompactAttachments(props: ComposerCompactAttachmentsProps) {
  const client = useHostRuntimeClient(props.serverId);
  const entries = useComposerAttachmentEntries(props);
  return (
    <View testID="composer-attachment-tray">
      <CompactAttachments
        entries={entries}
        disabled={props.isComposerLocked}
        listPlacement="top-start"
        videoClient={client}
      />
    </View>
  );
}

type UploadedImageWire = Extract<AgentAttachment, { type: "uploaded_file" }>;

/** An image taken back from a queued message, which the host still holds. */
function restoredUploadedImage(attachment: ComposerAttachment): UploadedImageWire | null {
  if (attachment.kind !== "agent_attachment") return null;
  const wire = attachment.attachment;
  return wire.type === "uploaded_file" && wire.role === "image" ? wire : null;
}

function draftVideoUpload(attachment: ComposerAttachment): UploadedImageWire | null {
  if (attachment.kind === "file") {
    const mime = resolveVideoMimeType({
      mimeType: attachment.attachment.mimeType,
      path: attachment.attachment.fileName,
    });
    return mime ? attachment.attachment : null;
  }
  if (attachment.kind === "agent_attachment" && attachment.attachment.type === "uploaded_file") {
    const mime = resolveVideoMimeType({
      mimeType: attachment.attachment.mimeType,
      path: attachment.attachment.fileName,
    });
    return mime ? attachment.attachment : null;
  }
  return null;
}

function useComposerAttachmentEntries({
  serverId,
  attachments,
  pendingFiles,
  pendingIcon,
  onOpen,
  onRemove,
  labels,
}: ComposerCompactAttachmentsProps): AttachmentEntry[] {
  const { t } = useTranslation();
  const plugins = useInstalledPlugins();
  const client = useHostRuntimeClient(serverId);
  const restoredUploads = useMemo(
    () => attachments.flatMap((attachment) => restoredUploadedImage(attachment) ?? []),
    [attachments],
  );
  const restoredImages = useMemo(
    () =>
      restoredUploads.map((upload) => ({
        id: upload.id,
        fileName: upload.fileName,
        mimeType: upload.mimeType,
        size: upload.size,
        path: upload.path,
        storageType: "daemon-upload" as const,
      })),
    [restoredUploads],
  );
  const restoredMetadata = useDaemonUploadedImages({ images: restoredImages, client, serverId });
  const draftVideos = useMemo(
    () => attachments.flatMap((attachment) => draftVideoUpload(attachment) ?? []),
    [attachments],
  );
  const videoPosterRequests = useMemo(
    () =>
      draftVideos.map((video) => ({
        id: `${video.id}.poster`,
        fileName: `${video.fileName}.poster.jpg`,
        mimeType: "image/jpeg",
        size: 0,
        path: `${video.path}.poster.jpg`,
        storageType: "daemon-upload" as const,
      })),
    [draftVideos],
  );
  const videoPosters = useDaemonUploadedImages({
    images: videoPosterRequests,
    client,
    serverId,
  });

  return useMemo(() => {
    const downloaded = new Map(
      restoredUploads.map((upload, i) => [upload.id, restoredMetadata[i]]),
    );
    const posterByVideoId = new Map(
      draftVideos.map((video, i) => [video.id, videoPosters[i] ?? null]),
    );
    const drafts = attachments.map((attachment, index) => {
      const upload = restoredUploadedImage(attachment);
      const video = draftVideoUpload(attachment);
      return describeComposerAttachment({
        serverId,
        attachment,
        downloadedImage: upload ? (downloaded.get(upload.id) ?? null) : null,
        videoPoster: video ? (posterByVideoId.get(video.id) ?? null) : null,
        plugins,
        labels,
        t,
        index,
        open: () => onOpen(attachment),
        remove: () => onRemove(index),
      });
    });
    const uploading = pendingFiles.map(
      (file): AttachmentEntry => {
        const isVideo = resolveVideoMimeType({ path: file.fileName }) !== null;
        return {
          key: `pending:${file.id}`,
          lead: isVideo ? { type: "pending_video" } : { type: "icon", icon: pendingIcon },
          title: file.fileName,
          type: "",
          kind: fileKind(file.fileName),
          open: null,
          openLabel: file.fileName,
          onRemove: null,
          removeLabel: "",
          testID: isVideo ? "composer-pending-video-card" : "composer-pending-file-attachment",
        };
      },
    );
    // A sent message lists its media before its other attachments, so a draft does too.
    const isMedia = (entry: AttachmentEntry) =>
      entry.lead.type === "image" ||
      entry.lead.type === "video" ||
      entry.lead.type === "pending_video";
    const pendingMedia = uploading.filter(isMedia);
    const pendingOther = uploading.filter((entry) => !isMedia(entry));
    return [
      ...drafts.filter(isMedia),
      ...pendingMedia,
      ...drafts.filter((entry) => !isMedia(entry)),
      ...pendingOther,
    ];
  }, [
    attachments,
    draftVideos,
    labels,
    onOpen,
    onRemove,
    pendingFiles,
    pendingIcon,
    plugins,
    restoredMetadata,
    restoredUploads,
    serverId,
    t,
    videoPosters,
  ]);
}

interface DescribeComposerAttachmentInput {
  serverId: string;
  attachment: ComposerAttachment;
  /** The host's copy of a restored image, once downloaded. */
  downloadedImage: AttachmentMetadata | null;
  /** Poster frame for a draft video attachment, once downloaded. */
  videoPoster: AttachmentMetadata | null;
  plugins: readonly InstalledPlugin[];
  labels: ComposerAttachmentLabels;
  t: TFunction;
  index: number;
  open: () => void;
  remove: () => void;
}

function describeComposerAttachment(input: DescribeComposerAttachmentInput): AttachmentEntry {
  const {
    serverId,
    attachment,
    downloadedImage,
    videoPoster,
    plugins,
    labels,
    t,
    index,
    open,
    remove,
  } = input;
  const call = { type: "call", run: open } as const;

  if (attachment.kind === "image") {
    const { metadata } = attachment;
    return imageEntry({
      key: `image:${metadata.id}`,
      metadata,
      fileName: metadata.fileName,
      mimeType: metadata.mimeType,
      untitled: t("composer.attachments.untitledImage"),
      open: { type: "image", metadata },
      openLabel: labels.openImage,
      onRemove: remove,
      removeLabel: labels.removeImage,
      testID: "composer-image-attachment-pill",
    });
  }
  if (attachment.kind === "file") {
    const video = draftVideoUpload(attachment);
    if (video) {
      const source: VideoAttachmentSource = {
        id: video.id,
        path: video.path,
        mimeType:
          resolveVideoMimeType({ mimeType: video.mimeType, path: video.fileName }) ??
          video.mimeType,
        fileName: video.fileName,
        size: video.size,
        serverId,
      };
      return videoEntry({
        key: `video:${video.id}`,
        posterMetadata: videoPoster,
        source,
        open: { type: "video", source },
        openLabel: video.fileName,
        onRemove: remove,
        removeLabel: labels.removeFile,
        testID: "composer-video-attachment-card",
      });
    }
    const content = getFilePillContent(attachment.attachment.fileName, t);
    return contentEntry({
      key: `file:${attachment.attachment.id}`,
      content,
      kind: fileKind(content.title, content.subtitle),
      open: null,
      openLabel: content.title,
      onRemove: remove,
      removeLabel: labels.removeFile,
      testID: "composer-file-attachment-pill",
    });
  }
  if (attachment.kind === "workspace_file") {
    const content = getWorkspaceFilePillContent(attachment);
    const kind = fileKind(content.title);
    const key = `workspace-file:${getWorkspaceFileAttachmentKey(attachment)}`;
    return contentEntry({
      key,
      content,
      // The path is for the list; beside the name a chip shows only what kind of file it is.
      type: kind.type === "file" ? kind.fileType : "",
      kind,
      open: null,
      openLabel: content.title,
      onRemove: remove,
      removeLabel: labels.removeFile,
      testID: "composer-workspace-file-attachment-pill",
    });
  }
  if (composerWorkspaceAttachment.is(attachment)) {
    const { content, openLabel, removeLabel, testID } = composerWorkspaceAttachment.describe(
      attachment,
      t,
    );
    return contentEntry({
      key: `workspace:${getAttachmentKey(attachment)}`,
      content,
      open: call,
      openLabel,
      onRemove: remove,
      removeLabel,
      testID,
    });
  }
  if (attachment.kind === "agent_attachment") {
    const wire = attachment.attachment;
    if (restoredUploadedImage(attachment)) {
      const upload = wire as UploadedImageWire;
      return imageEntry({
        key: `restored:${upload.id}`,
        metadata: downloadedImage,
        fileName: upload.fileName,
        mimeType: upload.mimeType,
        untitled: t("composer.attachments.untitledImage"),
        open: downloadedImage ? { type: "image", metadata: downloadedImage } : null,
        openLabel: labels.openImage,
        onRemove: remove,
        removeLabel: labels.removeImage,
        testID: "composer-image-attachment-pill",
      });
    }
    const restoredVideo = draftVideoUpload(attachment);
    if (restoredVideo) {
      const source: VideoAttachmentSource = {
        id: restoredVideo.id,
        path: restoredVideo.path,
        mimeType:
          resolveVideoMimeType({ mimeType: restoredVideo.mimeType, path: restoredVideo.fileName }) ??
          restoredVideo.mimeType,
        fileName: restoredVideo.fileName,
        size: restoredVideo.size,
        serverId,
      };
      return videoEntry({
        key: `restored-video:${restoredVideo.id}`,
        posterMetadata: videoPoster,
        source,
        open: { type: "video", source },
        openLabel: restoredVideo.fileName,
        onRemove: remove,
        removeLabel: labels.removeFile,
        testID: "composer-video-attachment-card",
      });
    }
    const content = getAgentAttachmentPillContent(wire, t);
    return contentEntry({
      key: `restored:${wire.type}:${index}`,
      content,
      open: call,
      openLabel: content.title,
      onRemove: remove,
      removeLabel: t("composer.attachments.removeAttachment"),
      testID: "composer-restored-attachment-pill",
    });
  }
  if (attachment.kind === "plugin_resource") {
    const plugin =
      plugins.find(
        (candidate) => candidate.serverId === serverId && candidate.id === attachment.pluginId,
      ) ?? null;
    return pluginEntry({ attachment, plugin, labels, open: call, remove });
  }
  const { kindLabel, numberLabel } = getForgeItemReference(attachment.item);
  return contentEntry({
    key: `${attachment.item.kind}:${attachment.item.number}`,
    content: getForgeItemPillContent(attachment.item),
    open: call,
    openLabel: labels.openGithub(kindLabel, numberLabel),
    onRemove: remove,
    removeLabel: labels.removeGithub(kindLabel, numberLabel),
    testID: "composer-github-attachment-pill",
  });
}

function pluginEntry(input: {
  attachment: Extract<ComposerAttachment, { kind: "plugin_resource" }>;
  plugin: InstalledPlugin | null;
  labels: ComposerAttachmentLabels;
  open: AttachmentEntryActions["open"];
  remove: () => void;
}): AttachmentEntry {
  const { attachment, plugin, labels, open, remove } = input;
  const content: AttachmentPillContent & { sourceTitle: string } = getPluginResourcePillContent(
    attachment,
    plugin,
  );
  return contentEntry({
    key: `${attachment.pluginId}:${attachment.sourceId}:${attachment.item.id}`,
    content,
    // The chip names the item and its identifier; the source's title is in the list's detail.
    type: attachment.item.identifier.trim(),
    open,
    openLabel: labels.openGithub(content.sourceTitle, attachment.item.identifier),
    onRemove: remove,
    removeLabel: labels.removeGithub(content.sourceTitle, attachment.item.identifier),
    testID: "composer-plugin-resource-attachment-pill",
  });
}
