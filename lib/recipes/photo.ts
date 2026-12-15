// A base64 string grows by a third. Leave room for the action envelope
// and use the same small payload for import, draft, edit and completion.
export const MAX_PHOTO_BYTES = 570_000;
export async function preparePhoto(file: File) {
  if (file.size > 32 * 1024 * 1024) throw new Error("Choose a photo smaller than 32 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error("This browser couldn't read that photo. Try JPEG, PNG or WebP.");
    }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx || !image.naturalWidth || !image.naturalHeight)
      throw new Error("That photo couldn't be resized.");
    for (const edge of [1800, 1440, 1200, 960, 720]) {
      const ratio = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.88, 0.76, 0.65]) {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        const base64 = dataUrl.split(",")[1];
        if (base64 && base64.length <= (MAX_PHOTO_BYTES * 4) / 3) {
          return { base64, dataUrl, contentType: "image/jpeg" as const, filename: "recipe.jpg" };
        }
      }
    }
    throw new Error("Couldn’t resize that photo enough. Try cropping it.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
