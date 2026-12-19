import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { AgentAttachment } from "@getpaseo/protocol/messages";
import { getAgentAttachmentPillContent } from "@/attachments/attachment-pill-content";
import { resolveVideoMimeType } from "@/attachments/file-types";
import { getSentWorkspaceFileSubtitle } from "@/attachments/workspace-file";
import { useDaemonUploadedImages } from "@/attachments/use-daemon-uploaded-image";
import { CompactAttachments, type AttachmentEntry } from "@/components/compact-attachments";
import {
  contentEntry,
  fileKind,
  imageEntry,
  videoEntry,
} from "@/components/compact-attachments/entries";
import type { VideoAttachmentSource } from "@/components/compact-attachments/types";
import type { DaemonUploadedImageAttachment, UserMessageImageAttachment } from "@/types/stream";

type UploadedFileWire = Extract<AgentAttachment, { type: "uploaded_file" }>;

function isDaemonUpload(image: UserMessageImageAttachment): image is DaemonUploadedImageAttachment {
  return image.storageType === "daemon-upload";
}

function asVideoUpload(attachment: AgentAttachment): UploadedFileWire | null {
  if (attachment.type !== "uploaded_file") return null;
  const mime = resolveVideoMimeType({ mimeType: attachment.mimeType, path: attachment.fileName });
  return mime ? attachment : null;
}

/** A sent message's images and attachments: see `CompactAttachments`. */
export function CompactMessageAttachments({
  images,
  attachments,
  client,
  serverId,
  availableWidth,
}: {
  images: readonly UserMessageImageAttachment[];
  attachments: readonly AgentAttachment[];
  client?: DaemonClient | null;
  serverId?: string;
  /** The room the line has inside the message's bubble; null until it is measured. */
  availableWidth: number | null;
}) {
  const { t } = useTranslation();
  const uploads = useMemo(() => images.filter(isDaemonUpload), [images]);
  const videoUploads = useMemo(
    () => attachments.flatMap((attachment) => asVideoUpload(attachment) ?? []),
    [attachments],
  );
  const videoPosterRequests = useMemo<DaemonUploadedImageAttachment[]>(
    () =>
      videoUploads.map((video) => ({
        id: `${video.id}.poster`,
        fileName: `${video.fileName}.poster.jpg`,
        mimeType: "image/jpeg",
        size: 0,
        path: `${video.path}.poster.jpg`,
        storageType: "daemon-upload" as const,
      })),
    [videoUploads],
  );
  const downloaded = useDaemonUploadedImages({ images: uploads, client, serverId });
  const downloadedPosters = useDaemonUploadedImages({
    images: videoPosterRequests,
    client,
    serverId,
  });
  const entries = useMemo(() => {
    const downloadedById = new Map(uploads.map((upload, i) => [upload.id, downloaded[i]]));
    const posterByVideoId = new Map(
      videoUploads.map((video, i) => [video.id, downloadedPosters[i] ?? null]),
    );
    const openLabel = t("composer.attachments.openImage");
    const untitled = t("composer.attachments.untitledImage");
    const imageEntries = images.map((image): AttachmentEntry => {
      const metadata = isDaemonUpload(image) ? (downloadedById.get(image.id) ?? null) : image;
      return imageEntry({
        key: `image:${image.id}`,
        metadata,
        fileName: image.fileName,
        mimeType: image.mimeType,
        untitled,
        open: metadata ? { type: "image", metadata } : null,
        openLabel,
        onRemove: null,
        removeLabel: "",
      });
    });
    const attachmentEntries = attachments.map((attachment, index) => {
      const video = asVideoUpload(attachment);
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
          posterMetadata: posterByVideoId.get(video.id) ?? null,
          source,
          open: { type: "video", source },
          openLabel: video.fileName,
          onRemove: null,
          removeLabel: "",
        });
      }
      return sentAttachmentEntry(attachment, index, t);
    });
    return [...imageEntries, ...attachmentEntries];
  }, [attachments, downloaded, downloadedPosters, images, serverId, t, uploads, videoUploads]);
  return (
    <CompactAttachments
      entries={entries}
      availableWidth={availableWidth}
      videoClient={client}
    />
  );
}

function sentAttachmentEntry(
  attachment: AgentAttachment,
  index: number,
  t: TFunction,
): AttachmentEntry {
  const pill = getAgentAttachmentPillContent(attachment, t);
  const key = `${attachment.type}:${"number" in attachment ? attachment.number : index}`;
  const closed = { open: null, openLabel: pill.title, onRemove: null, removeLabel: "" };
  // A workspace file reads as it did in the draft: its type, with its path for the list.
  const path = attachment.type === "text" ? getSentWorkspaceFileSubtitle(attachment) : null;
  if (path) {
    const kind = fileKind(pill.title);
    const type = kind.type === "file" ? kind.fileType : "";
    return contentEntry({ key, content: { ...pill, subtitle: path }, type, kind, ...closed });
  }
  if (attachment.type === "text") {
    const type = attachment.externalResource?.identifier.trim();
    return contentEntry({ key, content: pill, type, ...closed });
  }
  const kind =
    attachment.type === "uploaded_file"
      ? fileKind(pill.title, pill.subtitle)
      : { type: "other" as const, name: pill.title };
  return contentEntry({ key, content: pill, kind, ...closed });
}
