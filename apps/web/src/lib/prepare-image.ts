/**
 * Downscales a product photo in the browser and returns a JPEG data URL.
 *
 * Phone photos are several megabytes; the local media driver accepts base64, so
 * resizing here keeps the request small. The server still verifies the magic
 * bytes before writing anything to disk.
 */
export async function prepareImage(file: File, maxEdge = 1600): Promise<{ dataUrl: string; contentType: string; sizeBytes: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot process images.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.87);
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return { dataUrl, contentType: "image/jpeg", sizeBytes: Math.floor((base64.length * 3) / 4) };
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}
