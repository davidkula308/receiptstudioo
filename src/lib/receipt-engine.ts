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

// Typefaces the lettering in an image is compared with; the closest one is kept per piece of text.
const FAMILIES = ["Inter", "Roboto", '"Open Sans"', '"IBM Plex Sans"', '"DM Sans"', "Arial", '"Roboto Mono"'];
const WEIGHTS = [400, 500, 600, 700];
const stack = (family: string) => `${family}, "Helvetica Neue", Arial, sans-serif`;
export const DEFAULT_FAMILY = stack("Inter");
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
    await Promise.all(FAMILIES.flatMap((f) => WEIGHTS.map((w) => document.fonts.load(`${w} 20px ${f}`))));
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

interface Fit {
  family: string;
  weight: number;
  size: number;
  scaleX: number;
  /** How far the same words drawn in this typeface are from the original pixels (0 = identical). */
  err: number;
}
interface Measured {
  style: TextStyle;
  box: Box;
  /** The best fit for each typeface; empty when the text could not be measured. */
  fits: Fit[];
}

/**
 * Colour, background and tight box for one piece of text, measured from the image, plus how
 * well each typeface reproduces it: the size that makes the same words as tall as the original,
 * the stretch that makes them as wide, and the weight whose pixels are closest.
 */
function measureItem(source: HTMLCanvasElement, ocrBox: Box, text: string, side: RawItem["side"]): Measured {
  const W = source.width;
  const H = source.height;
  const alignOf = (b: Box): TextStyle["align"] => {
    const cx = (b.x0 + b.x1) / 2;
    return side === "right" ? "right" : side === "alone" && Math.abs(cx - W / 2) < W * 0.04 ? "center" : "left";
  };
  const fallback: Measured = {
    style: {
      ...DEFAULT_STYLE,
      fontSize: Math.max(8, (ocrBox.y1 - ocrBox.y0) * 1.1),
      align: alignOf(ocrBox),
      fontFamily: DEFAULT_FAMILY,
    },
    box: ocrBox,
    fits: [],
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
    // How much ink each pixel of the original lettering holds, 0 to 1.
    const original = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) original[y * bw + x] = Math.min(1, dist(at(tx0 + x, ty0 + y)) / full);
    }

    scratch.canvas.width = bw;
    scratch.canvas.height = bh;
    const fits = FAMILIES.map((name): Fit => {
      const family = stack(name);
      let best: Fit = { family, weight: 500, size: bh, scaleX: 1, err: Infinity };
      for (const weight of WEIGHTS) {
        const ref = ink(scratch, text, weight, 100, family);
        const size = (100 * bh) / Math.max(1, ref.asc + ref.desc);
        const stretch = bw / ((ref.w * size) / 100);
        // A stretch far from 1 means OCR misread the words, so the width cannot be trusted.
        const scaleX = stretch > 0.75 && stretch < 1.35 ? stretch : 1;
        const m = ink(scratch, text, weight, size, family);
        scratch.setTransform(1, 0, 0, 1, 0, 0);
        scratch.fillStyle = "#fff";
        scratch.fillRect(0, 0, bw, bh);
        scratch.fillStyle = "#000";
        scratch.setTransform(scaleX, 0, 0, 1, 0, m.asc);
        scratch.fillText(text, m.left, 0);
        scratch.setTransform(1, 0, 0, 1, 0, 0);
        const d = scratch.getImageData(0, 0, bw, bh).data;
        let sum = 0;
        for (let i = 0; i < original.length; i++) sum += Math.abs(1 - (d[i * 4] ?? 255) / 255 - (original[i] ?? 0));
        const err = sum / original.length;
        if (err < best.err) best = { family, weight, size, scaleX, err };
      }
      return best;
    });
    return {
      style: { ...DEFAULT_STYLE, color: `rgb(${col.join(",")})`, align: alignOf(box), bg: bgCss },
      box,
      fits,
    };
  } catch {
    // Reading pixels can fail on some images; fall back to a plain style.
    return fallback;
  }
}

/**
 * Gives every piece of text the look measured from the image. One typeface is chosen for the
 * whole image (the one closest across all its text); a single piece keeps a different one only
 * when that is clearly closer, such as a monospaced address.
 */
export function styleItems(raw: RawItem[], image: HTMLImageElement): OcrItem[] {
  const source = imageCanvas(image);
  const measured = raw.map((r) => measureItem(source, r.box, r.text, r.side));
  const totals = new Map<string, number>();
  for (const m of measured) for (const f of m.fits) totals.set(f.family, (totals.get(f.family) ?? 0) + f.err);
  const overall = [...totals.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] ?? DEFAULT_FAMILY;
  return raw.map((r, i) => {
    const m = measured[i];
    const base = { text: r.text, value: r.text, type: r.type, locked: r.locked };
    if (!m) return { ...base, box: r.box, style: { ...DEFAULT_STYLE } };
    const shared = m.fits.find((f) => f.family === overall);
    const own = [...m.fits].sort((a, b) => a.err - b.err)[0];
    const fit = shared && own && own.err < shared.err * 0.85 ? own : (shared ?? own);
    if (!fit) return { ...base, box: m.box, style: m.style };
    return {
      ...base,
      box: m.box,
      style: {
        ...m.style,
        fontFamily: fit.family,
        fontWeight: fit.weight,
        fontSize: Math.round(fit.size * 100) / 100,
        scaleX: Math.round(fit.scaleX * 1000) / 1000,
      },
    };
  });
}

// Watermark rendering is intentionally disabled. Generated previews and exports are clean images.
function drawWatermark(_ctx: CanvasRenderingContext2D, _w: number, _h: number, _edited: Box[]) {
  // No labels or badges are drawn over the generated image.
}

/** The image with every changed value drawn where the original text sat. */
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

/** The generated preview as a PNG data URL: the same clean drawing the editor shows. */
export function exportDataUrl(image: HTMLImageElement, items: OcrItem[]): string {
  const c = document.createElement("canvas");
  drawGenerated(c, image, items);
  return c.toDataURL("image/png");
}

// Storage on this device. Same browser database and `templates` store as earlier versions, so
// saved templates keep loading; version 2 only adds the `drafts` store beside it.
const DB = "ReceiptStudioDemoDB";
const STORE = "templates";
const DRAFTS = "drafts";
export const MAX_DRAFTS = 12;

/** Work in progress, saved automatically while editing. */
export interface Draft {
  id: string;
  name: string;
  imageData: string;
  ocrItems: OcrItem[];
  updatedAt: number;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => {
      for (const name of [STORE, DRAFTS]) {
        if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name, { keyPath: "id" });
      }
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await openDB();
  try {
    return await new Promise<T>((ok, no) => {
      const r = op(d.transaction(store, mode).objectStore(store));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  } finally {
    d.close();
  }
}

export async function allTemplates(): Promise<Template[]> {
  const rows = await run<unknown[]>(STORE, "readonly", (s) => s.getAll());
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
  await run(STORE, "readwrite", (s) => s.put(t));
}

export async function deleteTemplate(id: string): Promise<void> {
  await run(STORE, "readwrite", (s) => s.delete(id));
}

/** The drafts that no longer fit: everything after the newest `max`. */
export function draftsToDrop<T extends { id: string; updatedAt: number }>(drafts: T[], max = MAX_DRAFTS): string[] {
  return [...drafts]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(max)
    .map((d) => d.id);
}

export async function allDrafts(): Promise<Draft[]> {
  const rows = await run<unknown[]>(DRAFTS, "readonly", (s) => s.getAll());
  return rows
    .map((row) => {
      const d = row as Partial<Draft>;
      return {
        id: String(d.id ?? ""),
        name: String(d.name ?? "Untitled"),
        imageData: String(d.imageData ?? ""),
        ocrItems: normalizeItems(d.ocrItems),
        updatedAt: Number(d.updatedAt ?? 0),
      };
    })
    .filter((d) => d.id && d.imageData)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Saves a draft and drops the oldest ones beyond the limit. */
export async function putDraft(draft: Draft): Promise<void> {
  await run(DRAFTS, "readwrite", (s) => s.put(draft));
  for (const id of draftsToDrop(await allDrafts())) await deleteDraft(id);
}

export async function deleteDraft(id: string): Promise<void> {
  await run(DRAFTS, "readwrite", (s) => s.delete(id));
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

/** Pixel-match editable text back to the original lettering in the uploaded image. */
export async function matchOriginalFontStyles(items: OcrItem[], image: HTMLImageElement): Promise<OcrItem[]> {
  await ensureFonts();
  const source = imageCanvas(image);
  const measured = items.map((it) =>
    !it.locked && it.box
      ? measureItem(source, it.box, it.text, it.style.align === "right" ? "right" : it.style.align === "center" ? "alone" : "left")
      : null,
  );
  const totals = new Map<string, number>();
  for (const m of measured) for (const f of m?.fits ?? []) totals.set(f.family, (totals.get(f.family) ?? 0) + f.err);
  const overall = [...totals.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] ?? DEFAULT_FAMILY;

  return items.map((it, i) => {
    const m = measured[i];
    if (!m) return it;
    const shared = m.fits.find((f) => f.family === overall);
    const own = [...m.fits].sort((a, b) => a.err - b.err)[0];
    const fit = shared && own && own.err < shared.err * 0.85 ? own : (shared ?? own);
    if (!fit) return { ...it, style: m.style };
    return {
      ...it,
      style: {
        ...m.style,
        fontFamily: fit.family,
        fontWeight: fit.weight,
        fontSize: Math.round(fit.size * 100) / 100,
        scaleX: Math.round(fit.scaleX * 1000) / 1000,
      },
    };
  });
}

export function setItemFontSize(items: OcrItem[], index: number, fontSize: number): OcrItem[] {
  if (!Number.isFinite(fontSize) || fontSize < 6 || fontSize > 120) return items;
  return items.map((it, i) =>
    i === index && !it.locked ? { ...it, style: { ...it.style, fontSize: Math.round(fontSize * 100) / 100 } } : it,
  );
}

export function setItemFontWeight(items: OcrItem[], index: number, fontWeight: number): OcrItem[] {
  if (!WEIGHTS.includes(fontWeight)) return items;
  return items.map((it, i) =>
    i === index && !it.locked ? { ...it, style: { ...it.style, fontWeight } } : it,
  );
}
