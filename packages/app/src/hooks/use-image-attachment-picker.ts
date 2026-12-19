import { useCallback, useRef } from "react";
import { Alert, Platform } from "react-native";
import { File as ExpoFile } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { useTranslation } from "react-i18next";
import { resolveVideoMimeType } from "@/attachments/file-types";
import { selectedFileFromWebFile, type SelectedFile } from "@/attachments/selected-file";
import { FILE_UPLOAD_MAX_BYTES } from "@/attachments/upload-limit";
import { getFileNameFromPath } from "@/attachments/utils";
import { getDesktopHost, isElectronRuntime } from "@/desktop/host";
import {
  normalizePickedImageAssets,
  pickImagesWithDesktopDialog,
  type PickedImageAttachmentInput,
} from "@/hooks/image-attachment-picker";
import { isWeb } from "@/constants/platform";

export interface PickedMediaResult {
  images: PickedImageAttachmentInput[];
  videos: SelectedFile[];
}

interface UseImageAttachmentPickerResult {
  pickImages: () => Promise<PickedImageAttachmentInput[] | null>;
  pickMedia: () => Promise<PickedMediaResult | null>;
}

function isVideoPickerAsset(asset: ImagePicker.ImagePickerAsset): boolean {
  if (asset.type === "video") return true;
  return (
    resolveVideoMimeType({
      mimeType: asset.mimeType,
      path: asset.fileName ?? asset.uri,
    }) !== null
  );
}

function videoExtensionForMimeType(mimeType: string): string {
  if (mimeType === "video/quicktime") return "mov";
  if (mimeType === "video/webm") return "webm";
  if (mimeType === "video/x-m4v") return "m4v";
  return "mp4";
}

function selectedFileFromVideoAsset(
  asset: ImagePicker.ImagePickerAsset,
  index: number,
  fileTooLargeMessage: (fileName: string) => string,
): SelectedFile {
  const webFile = (asset as { file?: File | null }).file;
  if (isWeb && webFile instanceof Blob && typeof (webFile as File).name === "string") {
    const file = webFile as File;
    const base = selectedFileFromWebFile(file);
    return {
      ...base,
      readBytes: async () => {
        if (file.size > FILE_UPLOAD_MAX_BYTES) {
          throw new Error(fileTooLargeMessage(base.fileName));
        }
        return await base.readBytes();
      },
    };
  }

  const mimeType =
    resolveVideoMimeType({ mimeType: asset.mimeType, path: asset.fileName ?? asset.uri }) ??
    "video/mp4";
  const fileName =
    asset.fileName?.trim() ||
    getFileNameFromPath(asset.uri) ||
    `video_${Date.now()}_${index + 1}.${videoExtensionForMimeType(mimeType)}`;

  return {
    fileName,
    mimeType,
    readBytes: async () => {
      if (isWeb) {
        if (asset.fileSize && asset.fileSize > FILE_UPLOAD_MAX_BYTES) {
          throw new Error(fileTooLargeMessage(fileName));
        }
        const response = await fetch(asset.uri);
        if (!response.ok) {
          throw new Error(`Failed to read picked video from '${asset.uri}'.`);
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength > FILE_UPLOAD_MAX_BYTES) {
          throw new Error(fileTooLargeMessage(fileName));
        }
        return bytes;
      }

      const nativeFile = new ExpoFile(asset.uri);
      const size = asset.fileSize || nativeFile.size;
      if (size > FILE_UPLOAD_MAX_BYTES) {
        throw new Error(fileTooLargeMessage(fileName));
      }
      return await nativeFile.bytes();
    },
  };
}

export function useImageAttachmentPicker(): UseImageAttachmentPickerResult {
  const { t } = useTranslation();
  const [mediaPermission, requestMediaPermission] = ImagePicker.useMediaLibraryPermissions();
  const isPickingRef = useRef(false);

  const ensurePermission = useCallback(async () => {
    let currentPermission = mediaPermission;

    if (
      !currentPermission ||
      currentPermission.status === ImagePicker.PermissionStatus.UNDETERMINED
    ) {
      currentPermission = await requestMediaPermission();
    } else if (!currentPermission.granted) {
      currentPermission = await requestMediaPermission();
    }

    if (!currentPermission?.granted) {
      Alert.alert(
        t("imageAttachmentPicker.permissionTitle"),
        t("imageAttachmentPicker.permissionMessage"),
      );
      return false;
    }

    return true;
  }, [mediaPermission, requestMediaPermission, t]);

  const partitionAndNormalizeAssets = useCallback(
    async (assets: readonly ImagePicker.ImagePickerAsset[]): Promise<PickedMediaResult> => {
      const imageAssets: ImagePicker.ImagePickerAsset[] = [];
      const videoAssets: ImagePicker.ImagePickerAsset[] = [];

      for (const asset of assets) {
        if (isVideoPickerAsset(asset)) {
          videoAssets.push(asset);
        } else {
          imageAssets.push(asset);
        }
      }

      const images =
        imageAssets.length > 0 ? await normalizePickedImageAssets(imageAssets) : [];
      const videos = videoAssets.map((asset, index) =>
        selectedFileFromVideoAsset(asset, index, (fileName) =>
          t("composer.errors.fileTooLarge", { size: "50MB", fileName }),
        ),
      );

      return { images, videos };
    },
    [t],
  );

  const pickMedia = useCallback(async (): Promise<PickedMediaResult | null> => {
    if (isPickingRef.current) {
      return null;
    }

    isPickingRef.current = true;

    try {
      if (isWeb && isElectronRuntime()) {
        const selectedImages = await pickImagesWithDesktopDialog(getDesktopHost()?.dialog);
        if (selectedImages.length === 0) {
          return null;
        }
        return { images: selectedImages, videos: [] };
      }

      const hasPermission = await ensurePermission();
      if (!hasPermission) {
        return null;
      }

      const pendingResult = await ImagePicker.getPendingResultAsync();
      if (pendingResult && "canceled" in pendingResult && !pendingResult.canceled) {
        return await partitionAndNormalizeAssets(pendingResult.assets);
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"] as ImagePicker.MediaType[],
        allowsMultipleSelection: true,
        quality: 1,
        ...(Platform.OS === "ios"
          ? { videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720 }
          : {}),
      });

      if (result.canceled) {
        return null;
      }

      return await partitionAndNormalizeAssets(result.assets);
    } catch (error) {
      console.error("[ImageAttachmentPicker] Failed to pick media:", error);
      Alert.alert(t("imageAttachmentPicker.errorTitle"), t("imageAttachmentPicker.failedToSelect"));
      return null;
    } finally {
      isPickingRef.current = false;
    }
  }, [ensurePermission, partitionAndNormalizeAssets, t]);

  const pickImages = useCallback(async (): Promise<PickedImageAttachmentInput[] | null> => {
    const media = await pickMedia();
    if (!media || media.images.length === 0) {
      return null;
    }
    return media.images;
  }, [pickMedia]);

  return { pickImages, pickMedia };
}
