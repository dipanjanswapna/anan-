/**
 * Browser-side image preparation for product image uploads.
 *
 * JPEG files up to 4 MB go as they are; other images are downscaled in the
 * browser and encoded as JPEG. Returns raw bytes (a Blob), so the upload path
 * never uses base64. The server still verifies the magic bytes.
 */
export async function prepareImageBlob(file: File, maxEdge = 1600): Promise<{ blob: Blob; contentType: string; sizeBytes: number }> {
  if (file.type === "image/jpeg" && file.size <= 4 * 1024 * 1024) {
    return { blob: file, contentType: file.type, sizeBytes: file.size };
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("This browser cannot process images.");
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("This browser cannot process images."))), "image/jpeg", 0.87);
  });
  return { blob, contentType: "image/jpeg", sizeBytes: blob.size };
}
