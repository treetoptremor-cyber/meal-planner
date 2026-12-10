// Shrinks a photo on the phone before it is sent. This also drops the file's hidden
// details such as location. The same photo always gives the same bytes in one browser,
// which is what lets a repeat upload be answered from the cache.
const MAX_EDGE = 1600;

export async function shrinkPhoto(file: File): Promise<Blob> {
  const problem = () => new Error(`Couldn't read ${file.name || "that photo"}. Try a JPEG or PNG.`);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw problem();
  });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw problem();
  // Transparent areas would otherwise turn black.
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw problem();
  return blob;
}
