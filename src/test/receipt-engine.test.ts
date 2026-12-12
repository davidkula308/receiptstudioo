import { describe, expect, it } from "vitest";
import {
  buildItems,
  draftsToDrop,
  isModified,
  normalizeItems,
  randomFor,
  randomizeAll,
  randomizeItem,
  setItemLocked,
  setItemFontSize,
  setItemFontWeight,
  setItemValue,
  type OcrItem,
  type RawWord,
} from "@/lib/receipt-engine";

const style = { fontSize: 18, fontWeight: 600, color: "#000", align: "left" as const };
const make = (text: string, type: OcrItem["type"], locked = false): OcrItem => ({
  text,
  value: text,
  box: null,
  style,
  type,
  locked,
});
const items: OcrItem[] = [
  make("1,250.00 USDT", "amount"),
  make("Withdrawal address", "address", true),
  make("Completed", "other"),
];
const rnd = () => 0.5;

// Words 10px tall; `gap` is the space before each word.
function row(y: number, ...parts: [string, number][]): RawWord[] {
  let x = 0;
  return parts.map(([text, gap]) => {
    x += gap;
    const box = { x0: x, y0: y, x1: x + text.length * 6, y1: y + 10 };
    x = box.x1;
    return { text, box };
  });
}

describe("field values", () => {
  it("editing a field replaces its current value and marks it modified", () => {
    const next = setItemValue(items, 2, "  Hello  ");
    expect(next[2]?.value).toBe("Hello");
    expect(next[2] && isModified(next[2])).toBe(true);
    expect(next[2]?.text).toBe("Completed");
  });

  it("a fixed label cannot be edited or randomized", () => {
    expect(setItemValue(items, 1, "Changed")[1]?.value).toBe("Withdrawal address");
    expect(randomizeItem(items, 1, rnd)[1]?.value).toBe("Withdrawal address");
  });

  it("marking an edited field as a fixed label drops its edit", () => {
    const locked = setItemLocked(setItemValue(items, 2, "Hello"), 2, true);
    expect(locked[2]?.value).toBe("Completed");
  });

  it("Randomize All changes only the values, never labels or plain text", () => {
    const res = randomizeAll(items, rnd);
    expect(res.count).toBe(1);
    expect(res.items[0]?.value).toBe("5,555.55 USDT");
    expect(res.items[1]?.value).toBe("Withdrawal address");
    expect(res.items[2]?.value).toBe("Completed");
  });

  it("saving and reloading keeps edited and randomized values", () => {
    const changed = setItemValue(randomizeItem(items, 0, rnd), 2, "Hello");
    const reloaded = normalizeItems(JSON.parse(JSON.stringify(changed)));
    expect(reloaded.map((i) => i.value)).toEqual(["5,555.55 USDT", "Withdrawal address", "Hello"]);
    expect(reloaded.map((i) => i.locked)).toEqual([false, true, false]);
  });

  it("templates saved by the earlier version keep their edited values and stay editable", () => {
    const old = [
      { text: "Amount 10.00", replacement: "Amount 99.00", edited: true, editing: false, type: "amount", box: null },
      { text: "Date 2025-01-01", replacement: null, edited: false, type: "date", box: null },
    ];
    const read = normalizeItems(old);
    expect(read.map((i) => i.value)).toEqual(["Amount 99.00", "Date 2025-01-01"]);
    expect(read.every((i) => !i.locked)).toBe(true);
  });
});

describe("randomized values keep the original format", () => {
  it("an address keeps its length, prefix and kinds of characters", () => {
    const text = "TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE";
    const v = randomFor(make(text, "address"), Math.random);
    expect(v).toHaveLength(text.length);
    expect(v.startsWith("T")).toBe(true);
    expect(v.replace(/[a-z]/g, "a").replace(/[A-Z]/g, "A").replace(/\d/g, "0")).toBe(
      text.replace(/[a-z]/g, "a").replace(/[A-Z]/g, "A").replace(/\d/g, "0"),
    );
  });

  it("a shortened reference keeps its dots and stays hexadecimal", () => {
    const v = randomFor(make("0x3fa9...be21", "txid"), Math.random);
    expect(v).toMatch(/^0x[0-9a-f]{4}\.\.\.[0-9a-f]{4}$/);
  });

  it("a date keeps its layout", () => {
    const v = randomFor(make("2025-01-14 09:32:11", "date"), Math.random, Date.UTC(2026, 5, 15, 12));
    expect(v).toMatch(/^2026-0[56]-\d{2} \d{2}:\d{2}:\d{2}$/);
  });
});

describe("labels and values", () => {
  const found = buildItems([
    row(0, ["Withdrawal", 0], ["Details", 3]),
    row(20, ["Withdrawal", 0], ["address", 3], ["TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE", 80]),
    row(40, ["TxID", 0], ["9f2c44aa01bb", 200]),
    row(60, ["Time", 0], ["2025-01-14", 200], ["09:32:11", 3]),
    row(80, ["Amount", 0], ["1,250.00", 3], ["USDT", 3]),
    row(100, ["Network:", 0], ["TRON", 3]),
    row(120, ["TID", 0], ["9f2c44aa0lbbe7d3c5a8f0b61l2de", 200]),
    row(140, ["Completed", 0]),
  ]);
  const by = (text: string) => found.find((f) => f.text === text);

  it("headings are fixed labels", () => {
    for (const label of ["Withdrawal Details", "Withdrawal address", "TxID", "Time", "Amount", "Network:"]) {
      expect(by(label)?.locked, label).toBe(true);
    }
  });

  it("a misread heading is still fixed and its value still editable", () => {
    expect(by("TID")?.locked).toBe(true);
    expect(by("9f2c44aa0lbbe7d3c5a8f0b61l2de")).toMatchObject({ locked: false, type: "address" });
  });

  it("plain text on its own stays fixed", () => {
    expect(by("Completed")?.locked).toBe(true);
  });

  it("the text next to a label is an editable value of that label's kind", () => {
    expect(by("TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE")).toMatchObject({ locked: false, type: "address", side: "right" });
    expect(by("9f2c44aa01bb")).toMatchObject({ locked: false, type: "txid" });
    expect(by("2025-01-14 09:32:11")).toMatchObject({ locked: false, type: "date" });
    expect(by("1,250.00 USDT")).toMatchObject({ locked: false, type: "amount" });
    expect(by("TRON")).toMatchObject({ locked: false, type: "network" });
  });
});

describe("drafts", () => {
  it("only the 12 most recently worked-on drafts are kept", () => {
    const drafts = Array.from({ length: 14 }, (_, i) => ({ id: `d${i}`, updatedAt: i }));
    expect(draftsToDrop(drafts).sort()).toEqual(["d0", "d1"]);
    expect(draftsToDrop(drafts.slice(0, 12))).toEqual([]);
  });
});

describe("text size and boldness", () => {
  it("adjusts text height and boldness without changing labels", () => {
    const sized = setItemFontSize(items, 0, 24);
    expect(sized[0]?.style.fontSize).toBe(24);
    expect(setItemFontSize(items, 1, 24)[1]?.style.fontSize).toBe(18);
    const weighted = setItemFontWeight(sized, 0, 700);
    expect(weighted[0]?.style.fontWeight).toBe(700);
    expect(setItemFontWeight(items, 1, 700)[1]?.style.fontWeight).toBe(600);
  });
});
