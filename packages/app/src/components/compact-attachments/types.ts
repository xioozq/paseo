import type { ReactNode } from "react";
import type { AttachmentMetadata } from "@/attachments/types";

export interface VideoAttachmentSource {
  id: string;
  path: string;
  mimeType: string;
  fileName: string;
  size: number;
  serverId?: string;
}

/** What an attachment shows before its name: a pre-sized glyph, image, or video poster. */
export type AttachmentLead =
  | { type: "icon"; icon: ReactNode }
  // `metadata` is null while the host's copy of the image is still being fetched.
  | { type: "image"; metadata: AttachmentMetadata | null }
  // `posterMetadata` is null when the poster frame is unavailable or still loading.
  | { type: "video"; posterMetadata: AttachmentMetadata | null; source: VideoAttachmentSource }
  // Placeholder card shown while a video attachment is still uploading.
  | { type: "pending_video" };

/** What tapping an attachment does. Media opens in the viewer the attachment views own. */
export type AttachmentOpen =
  | { type: "image"; metadata: AttachmentMetadata }
  | { type: "video"; source: VideoAttachmentSource }
  | { type: "call"; run: () => void };

/** What the summary counts an attachment as: images together, files by type, the rest by name. */
export type AttachmentKind =
  | { type: "image" }
  | { type: "file"; fileType: string }
  | { type: "other"; name: string };

/**
 * One attachment, in the terms every compact view shares: the chip, the summary and the list
 * all draw from this, before and after a message is sent. Sent attachments have no `onRemove`.
 */
export interface AttachmentEntry {
  key: string;
  lead: AttachmentLead;
  title: string;
  /** Shown after the name, such as "CSV". Empty when the attachment has none. */
  type: string;
  /** What the list shows beneath the name when it says more than `type`, such as a file's path. */
  detail?: string;
  kind: AttachmentKind;
  open: AttachmentOpen | null;
  openLabel: string;
  onRemove: (() => void) | null;
  removeLabel: string;
  testID?: string;
}
