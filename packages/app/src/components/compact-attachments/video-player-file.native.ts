import * as FileSystem from "expo-file-system/legacy";

function escapeHtmlAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function encodeFileSegment(segment: string): string {
  try {
    return encodeURIComponent(decodeURIComponent(segment));
  } catch {
    return encodeURIComponent(segment);
  }
}

export async function writeNativeVideoPlayerHtml(videoUri: string): Promise<string> {
  const slashIndex = videoUri.lastIndexOf("/");
  const dirUri = slashIndex > 0 ? videoUri.slice(0, slashIndex + 1) : videoUri;
  const fileName = slashIndex > 0 ? videoUri.slice(slashIndex + 1) : videoUri;
  const dotIndex = fileName.lastIndexOf(".");
  const baseName = dotIndex > 0 ? fileName.slice(0, dotIndex) : fileName;
  // Share the attachment ID prefix so local-file-attachment-store GC removes it with the video.
  const htmlUri = `${dirUri}${baseName}.player.html`;
  const safeSrc = escapeHtmlAttr(`./${encodeFileSegment(fileName)}`);

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  video { width: 100%; height: 100%; object-fit: contain; background: #000; }
</style>
</head>
<body>
  <video id="v" src="${safeSrc}" controls autoplay playsinline webkit-playsinline preload="auto"></video>
  <script>
    var v = document.getElementById("v");
    v.addEventListener("error", function () {
      var code = v.error ? v.error.code : 0;
      var msg = (v.error && v.error.message) ? v.error.message : "unknown";
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: "video_error", code: code, message: msg }));
      }
    });
    v.addEventListener("canplay", function () {
      var p = v.play();
      if (p && p.catch) p.catch(function () {});
    });
  </script>
</body>
</html>`;

  await FileSystem.writeAsStringAsync(htmlUri, html, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  return htmlUri;
}
