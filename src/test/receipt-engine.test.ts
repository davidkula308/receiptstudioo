import { describe, expect, it } from "vitest";
import {
  applyAmount,
  isModified,
  normalizeItems,
  randomizeAll,
  randomizeItem,
  setItemValue,
  type OcrItem,
} from "@/lib/receipt-engine";

const style = { fontSize: 18, fontWeight: 600, color: "#000", align: "left" as const };
const items: OcrItem[] = [
  { text: "Amount 1,250.00 USDT", value: "Amount 1,250.00 USDT", box: null, style, type: "amount" },
  { text: "Network TRON", value: "Network TRON", box: null, style, type: "network" },
  { text: "Thank you", value: "Thank you", box: null, style, type: "other" },
];
const rnd = () => 0.5;

describe("field values", () => {
  it("editing a field replaces its current value and marks it modified", () => {
    const next = setItemValue(items, 2, "  Hello  ");
    expect(next[2]?.value).toBe("Hello");
    expect(next[2] && isModified(next[2])).toBe(true);
    expect(next[2]?.text).toBe("Thank you");
  });

  it("randomizing a field replaces its current value in the detected format", () => {
    const next = randomizeItem(items, 0, rnd);
    expect(next[0]?.value).toBe("Amount 460.00 USDT");
    expect(next[0] && isModified(next[0])).toBe(true);
  });

  it("Randomize All changes every supported field and leaves other text alone", () => {
    const res = randomizeAll(items, rnd);
    expect(res.count).toBe(2);
    expect(res.items[0]?.value).not.toBe(items[0]?.value);
    expect(res.items[2]?.value).toBe("Thank you");
  });

  it("saving and reloading keeps edited and randomized values", () => {
    const changed = setItemValue(randomizeItem(items, 0, rnd), 2, "Hello");
    const reloaded = normalizeItems(JSON.parse(JSON.stringify(changed)));
    expect(reloaded.map((i) => i.value)).toEqual(["Amount 460.00 USDT", "Network TRON", "Hello"]);
  });

  it("templates saved by the earlier version keep their edited values", () => {
    const old = [
      { text: "Amount 10.00", replacement: "Amount 99.00", edited: true, editing: false, type: "amount", box: null },
      { text: "Date 2025-01-01", replacement: null, edited: false, type: "date", box: null },
    ];
    expect(normalizeItems(old).map((i) => i.value)).toEqual(["Amount 99.00", "Date 2025-01-01"]);
  });

  it("a typed amount goes into the amount field", () => {
    expect(applyAmount(items, "75.5")[0]?.value).toBe("Amount 75.50 USDT");
  });
});
