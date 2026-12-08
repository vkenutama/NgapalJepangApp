/**
 * Preprocesses a screenshot DataURL on an HTML5 Canvas to dramatically improve
 * Tesseract Kanji/Kana OCR accuracy and speed:
 * 1. Upscales small screenshots (2x-3x) so Kanji strokes have sufficient pixel height.
 * 2. Detects dark-mode screenshots (dark background, light text) and inverts them
 *    into black-text-on-white-background, which Tesseract's LSTM expects.
 * 3. Applies grayscale + contrast stretching to sharpen Kanji radicals.
 */
export async function preprocessScreenshotForOcr(
  dataUrl: string,
  options: { enhanceContrast?: boolean } = {}
): Promise<string> {
  const { enhanceContrast = true } = options;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const origW = img.naturalWidth || img.width;
      const origH = img.naturalHeight || img.height;
      if (!origW || !origH) {
        resolve(dataUrl);
        return;
      }

      // Upscale small screenshots up to 2.5x (capped at 2400px) for crisp Kanji strokes
      const maxDim = Math.max(origW, origH);
      let scale = 1;
      if (maxDim < 900) scale = 2.5;
      else if (maxDim < 1500) scale = 1.8;

      const targetW = Math.min(2400, Math.round(origW * scale));
      const targetH = Math.min(2400, Math.round(origH * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, targetW, targetH);

      if (enhanceContrast) {
        const imgData = ctx.getImageData(0, 0, targetW, targetH);
        const d = imgData.data;

        // Sample average luminance to detect dark-mode screenshots
        let lumSum = 0;
        const step = Math.max(1, Math.floor(d.length / (4 * 4000)));
        let count = 0;
        for (let i = 0; i < d.length; i += 4 * step) {
          lumSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          count++;
        }
        const isDarkBg = count > 0 && lumSum / count < 120;

        for (let i = 0; i < d.length; i += 4) {
          let lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (isDarkBg) lum = 255 - lum;

          // Contrast stretch around midpoint 140
          const contrasted = Math.min(
            255,
            Math.max(0, (lum - 135) * 1.65 + 135)
          );
          d[i] = contrasted;
          d[i + 1] = contrasted;
          d[i + 2] = contrasted;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
