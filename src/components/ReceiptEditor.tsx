import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Check, Loader2, Lock, LockOpen, Pencil, RotateCcw, Shuffle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/lib/app-settings";
import {
  FIELD_LABELS,
  FIELD_TYPES,
  canRandomize,
  drawGenerated,
  drawOriginal,
  ensureFonts,
  isModified,
  randomizeItem,
  resetItem,
  setItemLocked,
  setItemType,
  setItemValue,
  type FieldType,
  type OcrItem,
} from "@/lib/receipt-engine";

interface Props {
  image: HTMLImageElement;
  items: OcrItem[];
  onChange: (items: OcrItem[]) => void;
  /** Admin view: fixed labels are shown too, and each piece of text can be switched between label and value. */
  manage?: boolean;
  showOriginal?: boolean;
  /** Shown over the image while it is being scanned. */
  busy?: string | null;
}

// The image itself is the editor: every editable value has a box on top of it, and an
// edit is typed in a field that sits exactly where the text is, in the same lettering.
export function ReceiptEditor({ image, items, onChange, manage = false, showOriginal = false, busy = null }: Props) {
  const { editorHeight } = useSettings();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const W = image.naturalWidth;
  const H = image.naturalHeight;
  const pct = (n: number, total: number) => `${(n / total) * 100}%`;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    let live = true;
    const draw = () => (showOriginal ? drawOriginal(c, image) : drawGenerated(c, image, items));
    draw();
    // Drawn again once the lettering fonts have arrived, so sizes are measured with the real font.
    void ensureFonts().then(() => live && draw());
    return () => {
      live = false;
    };
  }, [image, items, showOriginal]);

  const current = selected !== null ? items[selected] : undefined;
  const interactive = !showOriginal && !busy;

  function select(i: number) {
    setSelected(i);
    setEditing(false);
  }
  function startEdit(i: number) {
    const it = items[i];
    if (!it || it.locked) return;
    setSelected(i);
    setDraft(it.value);
    setEditing(true);
  }
  function save() {
    if (selected === null || !draft.trim()) return;
    onChange(setItemValue(items, selected, draft));
    setEditing(false);
  }

  const anchor = (it: OcrItem): CSSProperties => {
    const b = it.box;
    if (!b) return {};
    const sx = `scaleX(${it.style.scaleX ?? 1})`;
    if (it.style.align === "right") return { right: pct(W - b.x1, W), transform: sx, transformOrigin: "right center" };
    if (it.style.align === "center") {
      return { left: pct((b.x0 + b.x1) / 2, W), transform: `translateX(-50%) ${sx}`, transformOrigin: "center" };
    }
    return { left: pct(b.x0, W), transform: sx, transformOrigin: "left center" };
  };

  return (
    <div
      className="relative mx-auto w-full [container-type:inline-size]"
      style={{ maxWidth: Math.min(W, 560), "--row-h": `${editorHeight}px` } as CSSProperties}
    >
      <canvas
        ref={canvasRef}
        data-testid="preview-canvas"
        onClick={() => {
          setSelected(null);
          setEditing(false);
        }}
        className="block h-auto w-full rounded-md bg-white shadow-sm"
      />

      {interactive &&
        items.map((it, i) => {
          const b = it.box;
          if (!b || (it.locked && !manage) || (editing && selected === i)) return null;
          const active = selected === i;
          return (
            <button
              key={i}
              type="button"
              data-testid="field-box"
              data-locked={it.locked}
              aria-label={`${it.locked ? "Fixed label" : "Editable text"}: ${it.value}`}
              aria-pressed={active}
              onClick={() => select(i)}
              onDoubleClick={() => startEdit(i)}
              className={`absolute rounded-[3px] outline-offset-2 transition-colors ${
                it.locked
                  ? "outline-1 outline-dotted outline-muted-foreground/50 hover:bg-muted-foreground/10"
                  : "cursor-text outline-1 outline-dashed outline-primary/60 hover:bg-primary/10"
              } ${active ? "bg-primary/10 outline-2 outline-solid outline-primary" : ""}`}
              style={{
                left: pct(b.x0, W),
                top: pct(b.y0, H),
                width: pct(b.x1 - b.x0, W),
                height: pct(b.y1 - b.y0, H),
              }}
            />
          );
        })}

      {interactive && editing && current?.box && (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          aria-label="New text"
          spellCheck={false}
          className="absolute z-10 rounded-[2px] border-0 p-0 outline-2 outline-offset-2 outline-primary"
          style={{
            ...anchor(current),
            top: pct(current.box.y0, H),
            height: pct(current.box.y1 - current.box.y0, H),
            width: `max(${pct((current.box.x1 - current.box.x0) / (current.style.scaleX ?? 1), W)}, ${draft.length + 1}ch)`,
            fontSize: `${(current.style.fontSize / W) * 100}cqw`,
            fontWeight: current.style.fontWeight,
            fontFamily: current.style.fontFamily,
            color: current.style.color,
            background: current.style.bg ?? "#fff",
            textAlign: current.style.align,
            lineHeight: 1,
          }}
        />
      )}

      {interactive && current?.box && selected !== null && (
        <div
          role="toolbar"
          aria-label="Text actions"
          className="absolute z-20 flex max-w-[100cqw] flex-wrap items-center gap-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
          style={{
            top: `calc(${pct(current.box.y1, H)} + 8px)`,
            ...((current.box.x0 + current.box.x1) / 2 < W / 2
              ? { left: pct(current.box.x0, W) }
              : { right: pct(W - current.box.x1, W) }),
          }}
        >
          {editing ? (
            <>
              <Button size="sm" className="h-(--row-h)" onClick={save} disabled={!draft.trim()}>
                <Check /> Save
              </Button>
              <Button size="sm" variant="outline" className="h-(--row-h)" onClick={() => setEditing(false)}>
                <X /> Cancel
              </Button>
            </>
          ) : (
            <>
              {!current.locked && (
                <Button size="sm" className="h-(--row-h)" onClick={() => startEdit(selected)}>
                  <Pencil /> Edit
                </Button>
              )}
              {canRandomize(current) && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-(--row-h)"
                  onClick={() => onChange(randomizeItem(items, selected))}
                >
                  <Shuffle /> Randomize
                </Button>
              )}
              {isModified(current) && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-(--row-h)"
                  onClick={() => onChange(resetItem(items, selected))}
                >
                  <RotateCcw /> Reset
                </Button>
              )}
              {manage && !current.locked && (
                <select
                  value={current.type}
                  onChange={(e) => onChange(setItemType(items, selected, e.target.value as FieldType))}
                  aria-label="Kind of value"
                  className="h-(--row-h) rounded-md border border-input bg-background px-2 text-sm"
                >
                  {FIELD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {FIELD_LABELS[t]}
                    </option>
                  ))}
                </select>
              )}
              {manage && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-(--row-h)"
                  onClick={() => onChange(setItemLocked(items, selected, !current.locked))}
                >
                  {current.locked ? <LockOpen /> : <Lock />}
                  {current.locked ? "Make editable" : "Make fixed label"}
                </Button>
              )}
            </>
          )}
        </div>
      )}

      {busy && (
        <div
          role="status"
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-md bg-background/80 text-sm font-medium"
        >
          <Loader2 className="size-7 animate-spin text-primary" />
          {busy}
        </div>
      )}
    </div>
  );
}
