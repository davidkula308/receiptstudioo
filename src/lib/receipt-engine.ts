// Receipt Studio core: OCR items, their current values, and canvas drawing.
// Each item has ONE current value (`value`). `text` is what OCR read and never changes.

export type FieldType = "amount" | "balance" | "address" | "txid" | "date" | "network" | "other";
export const FIELD_TYPES: FieldType[] = ["amount", "balance", "address", "txid", "date", "network", "other"];
export const FIELD_LABELS: Record<FieldType, string> = {
  amount: "Amount",
  balance: "Balance",
  address: "Wallet address",
  txid: "Transaction reference",
  date: "Date / time",
  network: "Network",
  other: "Other text",
};
export const RANDOMIZABLE: FieldType[] = ["amount", "balance", "address", "txid", "date", "network"];

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface TextStyle {
  fontSize: number;
  fontWeight: number;
  color: string;
  align: "left" | "center" | "right";
}
export interface OcrItem {
  text: string;
  value: string;
  box: Box | null;
  style: TextStyle;
  type: FieldType;
}
export interface Marker {
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Template {
  id: string;
  name: string;
  imageData: string;
  fields: Marker[];
  ocrItems: OcrItem[];
  updatedAt: number;
}

const DEFAULT_STYLE: TextStyle = { fontSize: 18, fontWeight: 600, color: "#172033", align: "left" };

export const isModified = (it: OcrItem) => it.value !== it.text;
export const canRandomize = (it: OcrItem) => RANDOMIZABLE.includes(it.type);

/** Reads saved items, including ones saved by earlier versions (replacement / edited). */
export function normalizeItems(raw: unknown): OcrItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): OcrItem[] => {
    if (!r || typeof r !== "object") return [];
    const o = r as Record<string, unknown>;
    const text = typeof o["text"] === "string" ? o["text"] : "";
    if (!text) return [];
    const legacy = o["edited"] && typeof o["replacement"] === "string" && o["replacement"] ? o["replacement"] : null;
    const value = typeof o["value"] === "string" && o["value"] ? o["value"] : (legacy ?? text);
    const type = FIELD_TYPES.includes(o["type"] as FieldType) ? (o["type"] as FieldType) : "other";
    return [
      {
        text,
        value,
        type,
        box: (o["box"] as Box | null) ?? null,
        style: { ...DEFAULT_STYLE, ...((o["style"] as Partial<TextStyle> | undefined) ?? {}) },
      },
    ];
  });
}

export function setItemValue(items: OcrItem[], index: number, value: string): OcrItem[] {
  const v = value.trim();
  if (!v) return items;
  return items.map((it, i) => (i === index ? { ...it, value: v } : it));
}

export function setItemType(items: OcrItem[], index: number, type: FieldType): OcrItem[] {
  return items.map((it, i) => (i === index ? { ...it, type } : it));
}

function replaceNumber(original: string, make: (decimals: number) => string): string | null {
  const m = original.match(/-?\d[\d,]*(?:\.\d+)?/);
  if (!m) return null;
  const old = m[0];
  const decimals = (old.split(".")[1] ?? "").length;
  let n = make(decimals);
  if (old.includes(",")) {
    const [int = "", frac] = n.split(".");
    n = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac !== undefined ? `.${frac}` : "");
  }
  if (old.startsWith("-")) n = `-${n}`;
  return original.replace(old, n);
}

/** A new demonstration value in the format of the text OCR read for this field. */
export function randomFor(it: OcrItem, rnd: () => number = Math.random): string {
  const code = (len: number) => {
    let s = "";
    while (s.length < len) s += rnd().toString(36).slice(2);
    return s.slice(0, len).toUpperCase();
  };
  switch (it.type) {
    case "amount":
    case "balance":
      return (
        replaceNumber(it.text, (d) => (rnd() * 900 + 10).toFixed(d)) ?? (rnd() * 900 + 10).toFixed(2)
      );
    case "date":
      return new Date(Date.now() - Math.floor(rnd() * 30) * 86_400_000).toLocaleDateString();
    case "address":
      return code(16);
    case "txid":
      return code(24);
    case "network":
      return ["TRON", "Ethereum", "BSC"][Math.floor(rnd() * 3)] ?? "TRON";
    default:
      return `Preview ${code(5)}`;
  }
}

export function randomizeItem(items: OcrItem[], index: number, rnd?: () => number): OcrItem[] {
  return items.map((it, i) => (i === index ? { ...it, value: randomFor(it, rnd) } : it));
}

export function randomizeAll(items: OcrItem[], rnd?: () => number): { items: OcrItem[]; count: number } {
  let count = 0;
  const next = items.map((it) => {
    if (!canRandomize(it)) return it;
    count++;
    return { ...it, value: randomFor(it, rnd) };
  });
  return { items: next, count };
}

/** Puts a typed amount into the first amount field, keeping that field's wording. */
export function applyAmount(items: OcrItem[], amount: string): OcrItem[] {
  const num = Number(amount);
  const index = items.findIndex((it) => it.type === "amount");
  const target = items[index];
  if (!amount.trim() || !Number.isFinite(num) || !target) return items;
  const value = replaceNumber(target.text, (d) => Math.abs(num).toFixed(d));
  return value ? setItemValue(items, index, value) : items;
}

export function amountFrom(text: string): string {
  for (const l of text.split(/\n/)) {
    if (/amount|withdraw|received|sent|total|value/i.test(l)) {
      const m = l.match(/(?:[$€£]\s*)?(\d[\d,]*(?:\.\d{1,8})?)/);
      if (m?.[1]) return m[1].replace(/,/g, "");
    }
  }
  const m = text.match(/\b(\d[\d,]*\.\d{2,8})\s*(?:USDT|USD|USDC)?\b/i);
  return m?.[1] ? m[1].replace(/,/g, "") : "";
}

export function classify(t: string): FieldType {
  if (/(amount|withdraw|received|sent|total|value)/i.test(t) && /\d/.test(t)) return "amount";
  if (/(0x[a-f0-9]{20,}|T[1-9A-HJ-NP-Za-km-z]{25,}|address)/i.test(t)) return "address";
  if (/(txid|transaction.?id|hash)/i.test(t) || /\b[a-f0-9]{40,}\b/i.test(t)) return "txid";
  if (/(date|time|20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})/i.test(t)) return "date";
  if (/(network|tron|trc.?20|erc.?20|ethereum|bitcoin)/i.test(t)) return "network";
  return "other";
}

export function estimateStyle(box: Box | null, image: HTMLImageElement | null): TextStyle {
  if (!box || !image) return DEFAULT_STYLE;
  const h = Math.max(10, box.y1 - box.y0);
  const x0 = Math.max(0, Math.floor(box.x0));
  const y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(image.width, Math.ceil(box.x1));
  const y1 = Math.min(image.height, Math.ceil(box.y1));
  let data: Uint8ClampedArray | undefined;
  try {
    const c = document.createElement("canvas");
    c.width = Math.max(1, x1 - x0);
    c.height = Math.max(1, y1 - y0);
    const cx = c.getContext("2d");
    if (cx) {
      cx.drawImage(image, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
      data = cx.getImageData(0, 0, c.width, c.height).data;
    }
  } catch {
    // Reading pixels can fail on some images; fall back to the default colour.
  }
  let rr = 0;
  let gg = 0;
  let bb = 0;
  let n = 0;
  let dark = 0;
  if (data) {
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const bright = (r + g + b) / 3;
      if (bright < 155) {
        rr += r;
        gg += g;
        bb += b;
        n++;
        if (bright < 95) dark++;
      }
    }
  }
  const color = n ? `rgb(${Math.round(rr / n)},${Math.round(gg / n)},${Math.round(bb / n)})` : "#172033";
  const density = n ? dark / n : 0.4;
  const cx = (box.x0 + box.x1) / 2;
  const align =
    Math.abs(cx - image.width / 2) < image.width * 0.1 ? "center" : cx > image.width * 0.58 ? "right" : "left";
  return { fontSize: Math.max(11, Math.min(96, h * 0.92)), fontWeight: density > 0.42 ? 700 : 500, color, align };
}

interface OcrData {
  text?: string;
  lines?: { text?: string; bbox?: Box }[];
  words?: { text?: string; bbox?: Box }[];
}

export function collectOCRItems(data: OcrData, image: HTMLImageElement | null): OcrItem[] {
  let raw: { text: string; box: Box | null }[] = [];
  if (Array.isArray(data.lines) && data.lines.length) {
    raw = data.lines.map((l) => ({ text: (l.text ?? "").trim(), box: l.bbox ?? null }));
  } else if (Array.isArray(data.words) && data.words.length) {
    raw = data.words.map((w) => ({ text: (w.text ?? "").trim(), box: w.bbox ?? null }));
  } else if (data.text) {
    raw = data.text.split(/\n+/).map((t) => ({ text: t.trim(), box: null }));
  }
  return raw
    .filter((x) => x.text)
    .map((x) => ({
      text: x.text,
      value: x.text,
      box: x.box,
      style: estimateStyle(x.box, image),
      type: classify(x.text),
    }));
}

export function addMarker(markers: Marker[], type: string, x: number, y: number, w = 0.26, h = 0.05): Marker[] {
  const f = { type, x: Math.max(0, Math.min(x, 1 - w)), y: Math.max(0, Math.min(y, 1 - h)), w, h };
  const i = markers.findIndex((v) => v.type === type && Math.abs(v.y - y) < 0.025);
  return i < 0 ? [...markers, f] : markers.map((m, k) => (k === i ? f : m));
}

export function drawOriginal(canvas: HTMLCanvasElement, image: HTMLImageElement, markers: Marker[]) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  ctx.drawImage(image, 0, 0);
  for (const f of markers) {
    const x = f.x * image.width;
    const y = f.y * image.height;
    const w = (f.w || 0.26) * image.width;
    const h = (f.h || 0.05) * image.height;
    ctx.save();
    ctx.strokeStyle = "#1760dc";
    ctx.lineWidth = Math.max(2, image.width / 700);
    ctx.setLineDash([8, 5]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    ctx.fillStyle = "#1747a3";
    ctx.font = `bold ${Math.max(12, image.width * 0.014)}px Arial`;
    ctx.fillText(f.type.toUpperCase(), x, Math.max(14, y - 5));
    ctx.restore();
  }
}

// The watermark is part of every generated image, exported or not. It is not optional
// and must stay across the whole image: see the project memory before changing it.
function drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number, edited: Box[]) {
  const label = "DEMO";
  const fs = Math.max(18, w * 0.07);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 6);
  ctx.font = `bold ${fs}px Arial`;
  ctx.fillStyle = "rgba(200,30,30,0.2)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const reach = Math.hypot(w, h);
  const stepX = ctx.measureText(label).width * 1.5;
  const stepY = fs * 1.9;
  let row = 0;
  for (let y = -reach; y <= reach; y += stepY, row++) {
    for (let x = -reach + (row % 2 ? stepX / 2 : 0); x <= reach; x += stepX) ctx.fillText(label, x, y);
  }
  ctx.restore();

  // Each edited field also carries its own stamp, so no edited value sits in a gap.
  for (const b of edited) {
    const bh = Math.max(16, b.y1 - b.y0);
    ctx.save();
    ctx.font = `bold ${Math.max(10, bh * 0.9)}px Arial`;
    ctx.fillStyle = "rgba(200,30,30,0.3)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
    ctx.restore();
  }

  // The small red corner badge from the original app.
  const bfs = Math.max(9, Math.min(12, w * 0.01));
  const pad = 4;
  ctx.save();
  ctx.font = `bold ${bfs}px Arial`;
  const bw = ctx.measureText(label).width + pad * 2;
  const bh = bfs + pad * 2;
  ctx.fillStyle = "#a61f1f";
  ctx.fillRect(w - bw - 8, 8, bw, bh);
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.fillText(label, w - bw - 8 + pad, 8 + bh / 2);
  ctx.restore();
}

export function drawGenerated(canvas: HTMLCanvasElement, image: HTMLImageElement, items: OcrItem[]) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  ctx.drawImage(image, 0, 0);
  const edited: Box[] = [];
  for (const it of items) {
    if (!isModified(it) || !it.box) continue;
    const b = it.box;
    const st = it.style;
    const x = Math.max(0, b.x0);
    const y = Math.max(0, b.y0);
    const w = Math.max(24, b.x1 - b.x0);
    const h = Math.max(16, b.y1 - b.y0);
    ctx.save();
    ctx.fillStyle = "#fff";
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = st.color || "#172033";
    ctx.font = `${st.fontWeight || 600} ${Math.max(11, st.fontSize || h * 0.82)}px Arial`;
    ctx.textBaseline = "middle";
    ctx.textAlign = st.align || "left";
    const tx = st.align === "right" ? x + w - 2 : st.align === "center" ? x + w / 2 : x + 2;
    ctx.fillText(it.value, tx, y + h / 2, Math.max(20, w - 4));
    ctx.restore();
    edited.push(b);
  }
  drawWatermark(ctx, image.width, image.height, edited);
}

// Template storage: same browser database as earlier versions, so saved templates keep loading.
const DB = "ReceiptStudioDemoDB";
const STORE = "templates";

function openDB(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}

export async function allTemplates(): Promise<Template[]> {
  const d = await openDB();
  const rows = await new Promise<unknown[]>((ok, no) => {
    const r = d.transaction(STORE).objectStore(STORE).getAll();
    r.onsuccess = () => ok(r.result as unknown[]);
    r.onerror = () => no(r.error);
  });
  return rows
    .map((row) => {
      const t = row as Partial<Template>;
      return {
        id: String(t.id ?? ""),
        name: String(t.name ?? "Untitled"),
        imageData: String(t.imageData ?? ""),
        fields: Array.isArray(t.fields) ? t.fields : [],
        ocrItems: normalizeItems(t.ocrItems),
        updatedAt: Number(t.updatedAt ?? 0),
      };
    })
    .filter((t) => t.id && t.imageData)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function putTemplate(t: Template): Promise<void> {
  const d = await openDB();
  await new Promise<void>((ok, no) => {
    const r = d.transaction(STORE, "readwrite").objectStore(STORE).put(t);
    r.onsuccess = () => ok();
    r.onerror = () => no(r.error);
  });
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => no(new Error("Could not load image"));
    im.src = src;
  });
}
