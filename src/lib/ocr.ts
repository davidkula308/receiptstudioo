// Background text detection (browser only). The recognition library is loaded on first use.
import { buildItems, ensureFonts, imageCanvas, styleItems, type Box, type OcrItem, type RawWord } from "./receipt-engine";

interface OcrWord {
  text?: string;
  bbox?: Box;
}
interface OcrData {
  lines?: { text?: string; bbox?: Box; words?: OcrWord[] }[];
}
interface TesseractWorker {
  recognize: (image: HTMLCanvasElement) => Promise<{ data?: OcrData }>;
  terminate: () => Promise<unknown>;
}
interface TesseractGlobal {
  createWorker: (lang: string) => Promise<TesseractWorker>;
}
declare global {
  interface Window {
    Tesseract?: TesseractGlobal;
  }
}

function loadTesseract(): Promise<void> {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((ok, no) => {
    const sc = document.createElement("script");
    sc.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
    sc.onload = () => ok();
    sc.onerror = () => no(new Error("Could not load the text scanner. Check your internet connection."));
    document.head.appendChild(sc);
    setTimeout(() => no(new Error("The text scanner took too long to load.")), 30000);
  });
}

/** Reads every piece of text in the image and returns it as fixed labels and editable values. */
export async function scanImage(image: HTMLImageElement): Promise<OcrItem[]> {
  await Promise.all([loadTesseract(), ensureFonts()]);
  if (!window.Tesseract) throw new Error("The text scanner is unavailable.");
  // Small screenshots are read at double size: thin lettering is recognised far more reliably.
  const scale = image.naturalWidth < 1100 ? 2 : 1;
  const worker = await window.Tesseract.createWorker("eng");
  try {
    const { data } = await worker.recognize(imageCanvas(image, scale));
    const unscale = (b: Box): Box => ({ x0: b.x0 / scale, y0: b.y0 / scale, x1: b.x1 / scale, y1: b.y1 / scale });
    const lines: RawWord[][] = (data?.lines ?? []).map((l) => {
      const words = (l.words ?? []).flatMap((w): RawWord[] =>
        w.text?.trim() && w.bbox ? [{ text: w.text.trim(), box: unscale(w.bbox) }] : [],
      );
      if (words.length) return words;
      return l.text?.trim() && l.bbox ? [{ text: l.text.trim(), box: unscale(l.bbox) }] : [];
    });
    return styleItems(buildItems(lines), image);
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}
