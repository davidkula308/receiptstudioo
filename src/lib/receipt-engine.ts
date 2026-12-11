// Receipt Studio core: detected text items, their current values, and canvas drawing.
// Each item has ONE current value (`value`). `text` is what OCR read and never changes.
// `locked` items are fixed labels (headings such as "Withdrawal address"): never edited or randomized.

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
export const RANDOMIZABLE: FieldType[] = ["amount", "balance", "address", "txid", "date"];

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
  fontFamily?: string;
  /** Horizontal stretch that makes the drawing font as wide as the original lettering. */
  scaleX?: number;
  /** Background colour sampled around the text; used to cover the original lettering. */
  bg?: string;
}
export interface OcrItem {
  text: string;
  value: string;
  box: Box | null;
  style: TextStyle;
  type: FieldType;
  locked: boolean;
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

// One font the app always has; its width is fitted to each piece of text with `scaleX`.
export const DEFAULT_FAMILY = 'Inter, "Helvetica Neue", Arial, sans-serif';
const DEFAULT_STYLE: TextStyle = { fontSize: 18, fontWeight: 600, color: "#172033", align: "left" };

export const isModified = (it: OcrItem) => it.value !== it.text;
export const canRandomize = (it: OcrItem) => !it.locked && RANDOMIZABLE.includes(it.type);

/** Reads saved items, including ones saved by earlier versions (replacement / edited, no `locked`). */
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
    const locked = o["locked"] === true;
    return [
      {
        text,
        value: locked ? text : value,
        type,
        locked,
        box: (o["box"] as Box | null) ?? null,
        style: { ...DEFAULT_STYLE, ...((o["style"] as Partial<TextStyle> | undefined) ?? {}) },
      },
    ];
  });
}

export function setItemValue(items: OcrItem[], index: number, value: string): OcrItem[] {
  const v = value.trim();
  if (!v) return items;
  return items.map((it, i) => (i === index && !it.locked ? { ...it, value: v } : it));
}

export function setItemType(items: OcrItem[], index: number, type: FieldType): OcrItem[] {
  return items.map((it, i) => (i === index ? { ...it, type } : it));
}

/** A fixed label always shows what the image shows, so locking also drops any edit. */
export function setItemLocked(items: OcrItem[], index: number, locked: boolean): OcrItem[] {
  return items.map((it, i) => (i === index ? { ...it, locked, value: locked ? it.text : it.value } : it));
}

export function resetItem(items: OcrItem[], index: number): OcrItem[] {
  return items.map((it, i) => (i === index ? { ...it, value: it.text } : it));
}

export const resetAll = (items: OcrItem[]): OcrItem[] => items.map((it) => ({ ...it, value: it.text }));

// ---- Randomizing: every new value keeps the shape of the text the image shows. ----

const pick = (chars: string, rnd: () => number) => chars[Math.floor(rnd() * chars.length)] ?? chars[0] ?? "";

/** Same length, same grouping and decimals; only the digits change. */
function randomNumberLike(original: string, rnd: () => number): string | null {
  const m = original.match(/\d[\d,]*(?:\.\d+)?/);
  if (!m) return null;
  const old = m[0];
  const keepZero = /^0(?:\.|$)/.test(old);
  let first = true;
  const next = old.replace(/\d/g, () => {
    if (first) {
      first = false;
      return keepZero ? "0" : pick("123456789", rnd);
    }
    return pick("0123456789", rnd);
  });
  return original.replace(old, next);
}

/** Letters stay letters, digits stay digits, and the leading network prefix is kept. */
function randomCodeLike(original: string, rnd: () => number): string {
  const hex = /^(0x)?[0-9a-f.…\s]+$/i.test(original);
  const prefix = original.match(/^(0x|bc1|T|[13])/)?.[0].length ?? 0;
  return [...original]
    .map((ch, i) => {
      if (i < prefix) return ch;
      if (/\d/.test(ch)) return pick(hex ? "0123456789" : "123456789", rnd);
      if (/[a-z]/.test(ch)) return pick(hex ? "abcdef" : "abcdefghijkmnopqrstuvwxyz", rnd);
      if (/[A-Z]/.test(ch)) return pick(hex ? "ABCDEF" : "ABCDEFGHJKLMNPQRSTUVWXYZ", rnd);
      return ch;
    })
    .join("");
}

/** A date and time within the last 30 days, written the way the original is written. */
function randomDateLike(original: string, rnd: () => number, now: number): string {
  const d = new Date(now - Math.floor(rnd() * 30) * 86_400_000);
  const pad = (n: number, like: string) => (like.length >= 2 ? String(n).padStart(2, "0") : String(n));
  let out = original.replace(
    /(\d{4})([-/.])(\d{1,2})\2(\d{1,2})/,
    (_m, _y: string, s: string, mo: string, da: string) =>
      `${d.getFullYear()}${s}${pad(d.getMonth() + 1, mo)}${s}${pad(d.getDate(), da)}`,
  );
  if (out === original) {
    out = original.replace(
      /(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})/,
      (_m, a: string, s: string, b: string, y: string) =>
        `${pad(d.getDate(), a)}${s}${pad(d.getMonth() + 1, b)}${s}${String(d.getFullYear()).slice(-y.length)}`,
    );
  }
  const twelve = /\b(am|pm)\b/i.test(original);
  return out.replace(/(\d{1,2}):(\d{2})(?::(\d{2}))?/, (_m, h: string, _mi: string, s: string | undefined) => {
    const hour = twelve ? 1 + Math.floor(rnd() * 12) : Math.floor(rnd() * 24);
    const two = () => String(Math.floor(rnd() * 60)).padStart(2, "0");
    return `${pad(hour, h)}:${two()}${s !== undefined ? `:${two()}` : ""}`;
  });
}

/** A new demonstration value in the format of the text OCR read for this field. */
export function randomFor(it: OcrItem, rnd: () => number = Math.random, now: number = Date.now()): string {
  switch (it.type) {
    case "amount":
    case "balance":
      return randomNumberLike(it.text, rnd) ?? it.value;
    case "date":
      return randomDateLike(it.text, rnd, now);
    case "address":
    case "txid":
      return randomCodeLike(it.text, rnd);
    default:
      return it.value;
  }
}

export function randomizeItem(items: OcrItem[], index: number, rnd?: () => number): OcrItem[] {
  return items.map((it, i) => (i === index && canRandomize(it) ? { ...it, value: randomFor(it, rnd) } : it));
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

// ---- Turning OCR words into fixed labels and editable values. ----

export interface RawWord {
  text: string;
  box: Box;
}
export interface RawItem {
  text: string;
  box: Box;
  type: FieldType;
  locked: boolean;
  /** "right" when the text is the last of several pieces on its row (a value in a right-hand column). */
  side: "left" | "right" | "alone";
}

const LABEL_RE =
  /\b(amount|address|txid|tx\s?id|tx\s?hash|hash|time|date|network|chain|fee|status|coin|asset|currency|type|wallet|withdraw(al)?|deposit|total|balance|memo|tag|reference|order|account|confirmations?|source|remarks?|note|quantity|received|sent|arrival|transfer|details|transaction|from|to)\b/i;

export function looksLikeLabel(text: string): boolean {
  const t = text.trim();
  if (!t || /\d/.test(t) || t.split(/\s+/).length > 5) return false;
  return /[:：]$/.test(t) || LABEL_RE.test(t);
}

function labelType(label: string): FieldType | null {
  if (/balance/i.test(label)) return "balance";
  if (/\bfee\b/i.test(label)) return "amount";
  if (/\b(time|date|arrival)\b/i.test(label)) return "date";
  if (/\b(network|chain)\b/i.test(label)) return "network";
  if (/(tx|hash|transaction|reference|order)/i.test(label)) return "txid";
  if (/(address|wallet|account|\bfrom\b|\bto\b)/i.test(label)) return "address";
  if (/(amount|total|fee|quantity|received|sent|withdraw|deposit)/i.test(label)) return "amount";
  return null;
}

export function contentType(text: string): FieldType {
  const t = text.trim();
  const s = t.replace(/\s/g, "");
  if (/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b|\b\d{1,2}:\d{2}\b/.test(t)) return "date";
  if (/^(0x)?[a-f0-9]{24,}$/i.test(s)) return s.length >= 60 ? "txid" : "address";
  if (/^(T[1-9A-HJ-NP-Za-km-z]{20,}|bc1[a-z0-9]{20,}|[13][1-9A-HJ-NP-Za-km-z]{24,})$/.test(s)) return "address";
  if (/^[A-Za-z0-9]{4,}(\.{2,}|…)[A-Za-z0-9]{4,}$/.test(s) && /\d/.test(s)) return "address";
  if (/^[-+]?[$€£]?\d[\d,]*(\.\d+)?[A-Za-z]{0,6}$/.test(s)) return "amount";
  // A long unbroken code of letters and digits, even when a character or two was misread.
  if (!/\s/.test(t) && /^[A-Za-z0-9]{16,}$/.test(t) && /\d/.test(t) && /[A-Za-z]/.test(t)) {
    return t.length >= 60 ? "txid" : "address";
  }
  return "other";
}

const joinWords = (ws: RawWord[]) => ws.map((w) => w.text).join(" ");
const unionBox = (ws: RawWord[]): Box => ({
  x0: Math.min(...ws.map((w) => w.box.x0)),
  y0: Math.min(...ws.map((w) => w.box.y0)),
  x1: Math.max(...ws.map((w) => w.box.x1)),
  y1: Math.max(...ws.map((w) => w.box.y1)),
});

/** "Amount 1,250.00 USDT" or "Network: TRON" written as one run still splits into label and value. */
function splitLabelPrefix(ws: RawWord[]): RawWord[][] {
  if (ws.length < 2) return [ws];
  const colon = ws.findIndex((w, i) => i < ws.length - 1 && /[:：]$/.test(w.text));
  if (colon >= 0) return [ws.slice(0, colon + 1), ws.slice(colon + 1)];
  for (let k = Math.min(3, ws.length - 1); k >= 1; k--) {
    const head = joinWords(ws.slice(0, k));
    const tail = joinWords(ws.slice(k));
    if (looksLikeLabel(head) && !looksLikeLabel(tail) && (ws.length <= 4 || /\d/.test(tail))) {
      return [ws.slice(0, k), ws.slice(k)];
    }
  }
  return [ws];
}

function splitRow(words: RawWord[]): RawWord[][] {
  const h = Math.max(...words.map((w) => w.box.y1 - w.box.y0));
  const groups: RawWord[][] = [];
  let cur: RawWord[] = [];
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (prev && w.box.x0 - prev.box.x1 > h * 1.1) {
      groups.push(cur);
      cur = [];
    }
    cur.push(w);
  });
  groups.push(cur);
  return groups.flatMap(splitLabelPrefix);
}

/** One entry per piece of text: labels are locked, the values that belong to them are editable. */
export function buildItems(lines: RawWord[][]): RawItem[] {
  const out: RawItem[] = [];
  let prevLast: RawItem | null = null;
  let prevCount = 0;
  for (const line of lines) {
    const words = line.filter((w) => w.text.trim());
    if (!words.length) continue;
    const groups = splitRow(words);
    let rowLabel: string | null = null;
    let last: RawItem | null = null;
    groups.forEach((g, j) => {
      const text = joinWords(g).trim();
      const side = groups.length === 1 ? "alone" : j === groups.length - 1 ? "right" : "left";
      let item: RawItem;
      // In a row of several pieces, the first one is the heading even when its word is unusual or misread.
      const heading = j === 0 && groups.length > 1 && !/\d/.test(text) && g.length <= 5;
      if (looksLikeLabel(text) || heading) {
        rowLabel = text;
        item = { text, box: unionBox(g), type: labelType(text) ?? "other", locked: true, side };
      } else {
        let ctx: FieldType | null | undefined = rowLabel === null ? undefined : labelType(rowLabel);
        if (ctx === undefined && groups.length === 1 && prevLast) {
          // A value under its label, or the second line of a long address or reference.
          if (prevLast.locked && prevCount === 1) ctx = labelType(prevLast.text);
          else if (
            !prevLast.locked &&
            (prevLast.type === "address" || prevLast.type === "txid") &&
            /^[A-Za-z0-9.…]+$/.test(text) &&
            /\d/.test(text)
          )
            ctx = prevLast.type;
        }
        const type = ctx ?? contentType(text);
        // Text beside or under a heading is its value; text on its own with no recognisable format stays fixed.
        item = { text, box: unionBox(g), type, locked: type === "other" && ctx === undefined, side };
      }
      out.push(item);
      last = item;
    });
    prevLast = last;
    prevCount = groups.length;
  }
  return out;
}

// ---- Matching the look of the original lettering (browser only). ----

interface Ink {
  w: number;
  asc: number;
  desc: number;
  left: number;
  right: number;
}

function ink(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string): Ink {
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(text);
  return {
    w: Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight),
    asc: m.actualBoundingBoxAscent,
    desc: m.actualBoundingBoxDescent,
    left: m.actualBoundingBoxLeft,
    right: m.actualBoundingBoxRight,
  };
}

/** Loads the weights the canvas draws with, so measuring and drawing use the real font. */
export async function ensureFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await Promise.all([400, 500, 600, 700].map((w) => document.fonts.load(`${w} 20px Inter`)));
  } catch {
    // The fallback fonts in the stack are used instead.
  }
}

export function imageCanvas(image: HTMLImageElement, scale = 1): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.round(image.naturalWidth * scale);
  c.height = Math.round(image.naturalHeight * scale);
  c.getContext("2d", { willReadFrequently: true })?.drawImage(image, 0, 0, c.width, c.height);
  return c;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/**
 * Size, weight, colour, width and background for one piece of text, measured from the image,
 * with the box tightened to the lettering itself: the size that makes the same words as tall
 * as the original, the stretch that makes them as wide, the weight whose ink coverage is
 * closest, the colour of the strokes and the colour around them.
 */
export function estimateStyle(
  source: HTMLCanvasElement,
  ocrBox: Box,
  text: string,
  side: RawItem["side"],
): { style: TextStyle; box: Box } {
  const W = source.width;
  const H = source.height;
  const alignOf = (b: Box): TextStyle["align"] => {
    const cx = (b.x0 + b.x1) / 2;
    return side === "right" ? "right" : side === "alone" && Math.abs(cx - W / 2) < W * 0.04 ? "center" : "left";
  };
  const fallback = {
    style: {
      ...DEFAULT_STYLE,
      fontSize: Math.max(8, (ocrBox.y1 - ocrBox.y0) * 1.1),
      align: alignOf(ocrBox),
      fontFamily: DEFAULT_FAMILY,
    },
    box: ocrBox,
  };
  try {
    const sctx = source.getContext("2d", { willReadFrequently: true });
    const scratch = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!sctx || !scratch) return fallback;
    const pad = 3;
    const x0 = Math.max(0, Math.floor(ocrBox.x0) - pad);
    const y0 = Math.max(0, Math.floor(ocrBox.y0) - pad);
    const x1 = Math.min(W, Math.ceil(ocrBox.x1) + pad);
    const y1 = Math.min(H, Math.ceil(ocrBox.y1) + pad);
    const rw = x1 - x0;
    const rh = y1 - y0;
    if (rw < 3 || rh < 3) return fallback;
    const px = sctx.getImageData(x0, y0, rw, rh).data;
    const at = (x: number, y: number) => {
      const i = (y * rw + x) * 4;
      return [px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0] as const;
    };

    // Background: the median of the ring just outside the text.
    const ring: [number[], number[], number[]] = [[], [], []];
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        if (x < 2 || y < 2 || x >= rw - 2 || y >= rh - 2) {
          const p = at(x, y);
          ring[0].push(p[0]);
          ring[1].push(p[1]);
          ring[2].push(p[2]);
        }
      }
    }
    const bg = [median(ring[0]), median(ring[1]), median(ring[2])] as const;
    const bgCss = `rgb(${bg.join(",")})`;
    const dist = (p: readonly [number, number, number]) => Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2]);

    let maxD = 0;
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) maxD = Math.max(maxD, dist(at(x, y)));
    if (maxD < 24) return { ...fallback, style: { ...fallback.style, bg: bgCss } };

    // Text colour: the pixels furthest from the background (the stroke centres).
    // The box is tightened to the pixels that clearly belong to the lettering.
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    let tx0 = rw;
    let ty0 = rh;
    let tx1 = -1;
    let ty1 = -1;
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const p = at(x, y);
        const d = dist(p);
        if (d >= maxD * 0.75) {
          r += p[0];
          g += p[1];
          b += p[2];
          n++;
        }
        if (d >= maxD * 0.4) {
          if (x < tx0) tx0 = x;
          if (x > tx1) tx1 = x;
          if (y < ty0) ty0 = y;
          if (y > ty1) ty1 = y;
        }
      }
    }
    const box: Box = { x0: x0 + tx0, y0: y0 + ty0, x1: x0 + tx1 + 1, y1: y0 + ty1 + 1 };
    const bw = Math.max(2, box.x1 - box.x0);
    const bh = Math.max(2, box.y1 - box.y0);
    const col = [Math.round(r / n), Math.round(g / n), Math.round(b / n)] as const;
    const full = Math.max(1, dist(col));
    let cover = 0;
    for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) cover += Math.min(1, dist(at(x, y)) / full);
    const coverage = cover / (bw * bh);

    const fit = (weight: number) => {
      const m = ink(scratch, text, weight, 100, DEFAULT_FAMILY);
      const size = (100 * bh) / Math.max(1, m.asc + m.desc);
      const stretch = bw / ((m.w * size) / 100);
      // A stretch far from 1 means OCR misread the words, so the width cannot be trusted.
      return { size, scaleX: stretch > 0.75 && stretch < 1.35 ? stretch : 1 };
    };

    // Weight: draw the same words at each weight and keep the one with the closest ink coverage.
    let weight = 500;
    let diff = Infinity;
    scratch.canvas.width = Math.ceil(bw) + 4;
    scratch.canvas.height = Math.ceil(bh) + 4;
    for (const w of [400, 500, 600, 700]) {
      const f = fit(w);
      const m = ink(scratch, text, w, f.size, DEFAULT_FAMILY);
      scratch.setTransform(1, 0, 0, 1, 0, 0);
      scratch.fillStyle = "#fff";
      scratch.fillRect(0, 0, scratch.canvas.width, scratch.canvas.height);
      scratch.fillStyle = "#000";
      scratch.setTransform(f.scaleX, 0, 0, 1, 2, 2 + m.asc);
      scratch.fillText(text, m.left, 0);
      scratch.setTransform(1, 0, 0, 1, 0, 0);
      const d = scratch.getImageData(0, 0, scratch.canvas.width, scratch.canvas.height).data;
      let c = 0;
      for (let i = 0; i < d.length; i += 4) c += 1 - (d[i] ?? 255) / 255;
      const delta = Math.abs(c / (bw * bh) - coverage);
      if (delta < diff) {
        diff = delta;
        weight = w;
      }
    }
    const best = fit(weight);
    return {
      style: {
        fontSize: Math.round(best.size * 100) / 100,
        fontWeight: weight,
        color: `rgb(${col.join(",")})`,
        align: alignOf(box),
        fontFamily: DEFAULT_FAMILY,
        scaleX: Math.round(best.scaleX * 1000) / 1000,
        bg: bgCss,
      },
      box,
    };
  } catch {
    // Reading pixels can fail on some images; fall back to a plain style.
    return fallback;
  }
}

export function styleItems(raw: RawItem[], image: HTMLImageElement): OcrItem[] {
  const source = imageCanvas(image);
  return raw.map((r) => ({
    text: r.text,
    value: r.text,
    type: r.type,
    locked: r.locked,
    ...estimateStyle(source, r.box, r.text, r.side),
  }));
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

/** The image with every changed value drawn where the original text sat, then the watermark. */
export function drawGenerated(canvas: HTMLCanvasElement, image: HTMLImageElement, items: OcrItem[]) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  ctx.drawImage(image, 0, 0);
  const edited: Box[] = [];
  for (const it of items) {
    if (it.locked || !isModified(it) || !it.box) continue;
    const b = it.box;
    const st = it.style;
    const family = st.fontFamily ?? DEFAULT_FAMILY;
    const h = b.y1 - b.y0;
    ctx.save();
    ctx.fillStyle = st.bg ?? "#fff";
    ctx.fillRect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, h + 4);
    // The baseline sits where the original words' baseline sat, so the line does not shift.
    const was = ink(ctx, it.text, st.fontWeight, st.fontSize, family);
    const now = ink(ctx, it.value, st.fontWeight, st.fontSize, family);
    const baseline = b.y0 + was.asc + (h - was.asc - was.desc) / 2;
    const sx = st.scaleX ?? 1;
    const width = now.w * sx;
    const left = st.align === "right" ? b.x1 - width : st.align === "center" ? (b.x0 + b.x1) / 2 - width / 2 : b.x0;
    ctx.fillStyle = st.color || "#172033";
    ctx.translate(left, baseline);
    ctx.scale(sx, 1);
    ctx.fillText(it.value, now.left, 0);
    ctx.restore();
    edited.push({ x0: left, y0: b.y0, x1: left + width, y1: b.y1 });
  }
  drawWatermark(ctx, image.naturalWidth, image.naturalHeight, edited);
}

export function drawOriginal(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")?.drawImage(image, 0, 0);
}

/** The watermarked preview as a PNG data URL: the same drawing the editor shows. */
export function exportDataUrl(image: HTMLImageElement, items: OcrItem[]): string {
  const c = document.createElement("canvas");
  drawGenerated(c, image, items);
  return c.toDataURL("image/png");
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
    // Images from storage must stay readable by the canvas (colour sampling and export).
    if (!src.startsWith("data:")) im.crossOrigin = "anonymous";
    im.onload = () => ok(im);
    im.onerror = () => no(new Error("Could not load image"));
    im.src = src;
  });
}
