/** Browser-side media helpers shared by the composer and the Creator Studio. */

export const MAX_POST_IMAGES = 10;
/** Local development stores video on disk; the API rejects anything larger. */
export const MAX_LOCAL_VIDEO_BYTES = 11 * 1024 * 1024;

export async function compressImage(file: File, maxEdge = 1600): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not read that image.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });
}

export const isVideoFile = (file: File) => /^video\/(mp4|webm)$/.test(file.type);

/** Downscale a picked image and keep both the preview and the upload payload. */
export async function prepareImage(file: File) {
  const dataBase64 = await compressImage(file);
  return { dataBase64, preview: dataBase64 };
}
