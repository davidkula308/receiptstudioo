import { useEffect, useRef, useState, type CSSProperties, type ChangeEvent, type MouseEvent } from "react";
import { Download, Pencil, RefreshCw, ScanText, Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSettings } from "@/lib/app-settings";
import {
  FIELD_LABELS,
  FIELD_TYPES,
  addMarker,
  allTemplates,
  amountFrom,
  applyAmount,
  canRandomize,
  collectOCRItems,
  drawGenerated,
  drawOriginal,
  isModified,
  loadImage,
  putTemplate,
  randomizeAll,
  randomizeItem,
  setItemType,
  setItemValue,
  type FieldType,
  type Marker,
  type OcrItem,
  type Template,
} from "@/lib/receipt-engine";

interface TesseractWorker {
  recognize: (image: string) => Promise<{ data?: Parameters<typeof collectOCRItems>[0] }>;
  terminate: () => Promise<unknown>;
}
interface TesseractGlobal {
  createWorker: (
    lang: string,
    oem: number,
    opts: { logger: (m: { status?: string; progress?: number }) => void },
  ) => Promise<TesseractWorker>;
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
    sc.onerror = () => no(new Error("Could not load the OCR library. Check internet access."));
    document.head.appendChild(sc);
    setTimeout(() => no(new Error("OCR library load timed out.")), 30000);
  });
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-panel sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Studio() {
  const { editorHeight } = useSettings();
  const originalRef = useRef<HTMLCanvasElement>(null);
  const generatedRef = useRef<HTMLCanvasElement>(null);

  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [imageData, setImageData] = useState("");
  const [markers, setMarkers] = useState<Marker[]>([]);
  // The one list of fields: each item's `value` is what every preview, save and export uses.
  const [items, setItems] = useState<OcrItem[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [status, setStatus] = useState("No template loaded.");
  const [ocrText, setOcrText] = useState(
    "OCR results will appear here. OCR requires an internet connection to load the recognition library.",
  );
  const [ocrBusy, setOcrBusy] = useState(false);
  const [originalAmount, setOriginalAmount] = useState("");
  const [amount, setAmount] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");

  const refreshTemplates = () =>
    allTemplates()
      .then(setTemplates)
      .catch(() => setStatus("Browser storage unavailable."));

  useEffect(() => {
    void refreshTemplates();
  }, []);

  useEffect(() => {
    if (image && originalRef.current) drawOriginal(originalRef.current, image, markers);
  }, [image, markers]);

  useEffect(() => {
    if (image && generatedRef.current) drawGenerated(generatedRef.current, image, items);
  }, [image, items]);

  async function setLoaded(data: string, templateName: string, fs: Marker[], saved: OcrItem[]) {
    const im = await loadImage(data);
    setImageData(data);
    setImage(im);
    setMarkers(fs);
    setItems(saved);
    setEditing(null);
    setName(templateName);
    setOriginalAmount("");
    setAmount("");
    setOcrText(saved.length ? "Loaded the saved fields for this template." : "Run OCR to read all text in this template.");
    setStatus(`Loaded template: ${templateName || "Untitled"}`);
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      setActiveId(null);
      setLoaded(String(r.result), "", [], []).catch(() => setStatus("Could not load image"));
    };
    r.readAsDataURL(f);
  }

  async function saveTemplate() {
    const n = name.trim();
    if (!imageData || !n) {
      setStatus("Upload an image and enter a template name.");
      return;
    }
    const t: Template = {
      id: activeId ?? crypto.randomUUID(),
      name: n,
      imageData,
      fields: markers,
      ocrItems: items,
      updatedAt: Date.now(),
    };
    try {
      await putTemplate(t);
      setActiveId(t.id);
      await refreshTemplates();
      setStatus(`Saved ${n}`);
    } catch {
      setStatus("Could not save the template in this browser.");
    }
  }

  function openTemplate(t: Template) {
    setActiveId(t.id);
    setLoaded(t.imageData, t.name, t.fields, t.ocrItems).catch(() => setStatus("Could not load image"));
  }

  function onOriginalClick(e: MouseEvent<HTMLCanvasElement>) {
    if (!image) return;
    const r = e.currentTarget.getBoundingClientRect();
    setMarkers((m) => addMarker(m, "amount", (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
  }

  async function runOCR() {
    if (!imageData) return;
    setOcrBusy(true);
    setOcrText("Loading OCR engine…");
    setStatus("Loading OCR engine…");
    let worker: TesseractWorker | null = null;
    try {
      await loadTesseract();
      if (!window.Tesseract) throw new Error("OCR library unavailable.");
      setOcrText("OCR engine loaded. Reading image…");
      worker = await window.Tesseract.createWorker("eng", 1, {
        logger: (m) => {
          if (!m.status) return;
          const pct = typeof m.progress === "number" ? ` ${Math.round(m.progress * 100)}%` : "";
          setOcrText(`OCR: ${m.status}${pct}`);
          setStatus(`OCR: ${m.status}${pct}`);
        },
      });
      const result = await worker.recognize(imageData);
      const data = result.data ?? {};
      const found = collectOCRItems(data, image);
      setItems(found);
      setEditing(null);
      setOcrText((data.text ?? "").trim() || "OCR completed. See the detected fields below.");
      const detected = amountFrom(data.text ?? "");
      setOriginalAmount(detected);
      setAmount((a) => a || detected);
      setStatus(`OCR complete. ${found.length} detected text item(s).`);
    } catch (err) {
      setOcrText(`OCR could not finish: ${err instanceof Error ? err.message : "unknown error"}`);
      setStatus("OCR failed. Check your internet connection and try again.");
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch {
          // already stopped
        }
      }
      setOcrBusy(false);
    }
  }

  function startEdit(i: number) {
    setEditing(i);
    setDraft(items[i]?.value ?? "");
  }

  function saveEdit(i: number) {
    if (!draft.trim()) {
      setStatus("A field cannot be empty.");
      return;
    }
    setItems((prev) => setItemValue(prev, i, draft));
    setEditing(null);
    setStatus("Field saved. Preview updated.");
  }

  function randomize(i: number) {
    setItems((prev) => randomizeItem(prev, i));
    if (editing === i) setEditing(null);
    setStatus("Randomized this field using its detected text format.");
  }

  function randomizeEverything() {
    const res = randomizeAll(items);
    setItems(res.items);
    setEditing(null);
    setStatus(`Randomized ${res.count} supported field(s).`);
  }

  function refreshPreview() {
    if (!image) {
      setStatus("Upload a template first.");
      return;
    }
    const next = amount && amount !== originalAmount ? applyAmount(items, amount) : items;
    // A new array always redraws, even when no value changed.
    setItems([...next]);
    setStatus(
      next.some(isModified)
        ? "Preview refreshed with your current values."
        : "Preview refreshed. No field has been changed yet.",
    );
  }

  function exportPng() {
    const c = generatedRef.current;
    if (!c || !image) return;
    drawGenerated(c, image, items);
    const a = document.createElement("a");
    a.download = "receipt-studio-preview.png";
    a.href = c.toDataURL("image/png");
    a.click();
  }

  const supported = items.filter(canRandomize).length;
  const modified = items.filter(isModified).length;
  const rowStyle = { "--row-h": `${editorHeight}px` } as CSSProperties;

  return (
    <main className="mx-auto max-w-[1280px] space-y-4 px-4 py-6 sm:px-6">
      <Panel title="1. Upload and save a template">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="file">Receipt screenshot</Label>
            <Input id="file" type="file" accept="image/*" onChange={onFile} className="max-w-full" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="templateName">Template name</Label>
            <Input
              id="templateName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Withdrawal layout"
              className="w-56"
            />
          </div>
          <Button onClick={saveTemplate} disabled={!image}>
            Save template
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Upload an image, give it a name, then save it. Templates are stored in this browser on this device.
        </p>
        {templates.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2" aria-label="Saved templates">
            {templates.map((t) => (
              <Button
                key={t.id}
                variant="outline"
                size="sm"
                onClick={() => openTemplate(t)}
                aria-pressed={t.id === activeId}
                className={t.id === activeId ? "border-primary bg-primary/10" : ""}
              >
                {t.name}
              </Button>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground" role="status" data-testid="status">
          {status}
        </p>
      </Panel>

      <Panel
        title="2. OCR text and field editor"
        action={
          <Button variant="secondary" onClick={randomizeEverything} disabled={!supported}>
            <Shuffle /> Randomize all
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={runOCR} disabled={!image || ocrBusy}>
            <ScanText /> {ocrBusy ? "Reading…" : "Run OCR text detection"}
          </Button>
          {items.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {items.length} field(s) · {modified} modified
            </span>
          )}
        </div>
        <div className="mt-4 space-y-1.5">
          <Label>All text detected in the uploaded template</Label>
          <div className="max-h-28 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs text-muted-foreground">
            {ocrText}
          </div>
        </div>

        {items.length === 0 ? (
          <p className="mt-4 rounded-lg bg-muted p-4 text-xs text-muted-foreground">
            Detected text will appear here after OCR runs.
          </p>
        ) : (
          <ul
            style={rowStyle}
            data-testid="field-list"
            className="mt-4 max-h-[560px] divide-y overflow-auto rounded-xl border"
          >
            {items.map((it, i) => (
              <li key={i} data-testid="field-row" className={isModified(it) ? "bg-primary/5" : ""}>
                <div className="grid min-h-(--row-h) grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-1">
                  <div className="grid min-w-0 gap-x-4 sm:grid-cols-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {FIELD_LABELS[it.type]}
                      </span>
                      <span className="truncate text-xs text-muted-foreground" title={it.text}>
                        {it.text}
                      </span>
                    </div>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-semibold" title={it.value} data-testid="field-value">
                        {it.value}
                      </span>
                      {isModified(it) && (
                        <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                          Modified
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => startEdit(i)} aria-label={`Edit field ${i + 1}`}>
                      <Pencil /> <span className="hidden sm:inline">Edit</span>
                    </Button>
                    {canRandomize(it) && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => randomize(i)}
                        aria-label={`Randomize field ${i + 1}`}
                      >
                        <Shuffle /> <span className="hidden sm:inline">Randomize</span>
                      </Button>
                    )}
                  </div>
                </div>
                {editing === i && (
                  <form
                    className="flex flex-wrap items-center gap-2 border-t bg-muted/50 px-3 py-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveEdit(i);
                    }}
                  >
                    <Input
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      aria-label={`Value for field ${i + 1}`}
                      className="h-(--row-h) min-w-0 flex-1 basis-56 bg-background"
                    />
                    <select
                      value={it.type}
                      onChange={(e) => setItems((prev) => setItemType(prev, i, e.target.value as FieldType))}
                      aria-label={`Type of field ${i + 1}`}
                      className="h-(--row-h) rounded-md border border-input bg-background px-2 text-sm"
                    >
                      {FIELD_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {FIELD_LABELS[t]}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" className="h-(--row-h)">
                      Save
                    </Button>
                    <Button type="button" variant="outline" className="h-(--row-h)" onClick={() => setEditing(null)}>
                      Cancel
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {markers.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {markers.map((f, i) => (
              <span key={i} className="rounded-full bg-primary/10 px-2.5 py-1 text-[11px] text-primary">
                {i + 1}. {f.type}
              </span>
            ))}
            <Button variant="ghost" size="sm" onClick={() => setMarkers([])}>
              Clear field markers
            </Button>
          </div>
        )}
      </Panel>

      <Panel title="3. Live preview">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="originalAmount">Original amount detected by OCR</Label>
            <Input id="originalAmount" value={originalAmount} readOnly placeholder="Run OCR to detect amount" className="w-56" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="amount">Amount (USDT)</Label>
            <Input
              id="amount"
              type="number"
              min="0"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Enter amount"
              className="w-44"
            />
          </div>
          <Button onClick={refreshPreview} disabled={!image}>
            <RefreshCw /> Refresh preview
          </Button>
          <Button variant="outline" onClick={exportPng} disabled={!image}>
            <Download /> Export PNG
          </Button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Typography is estimated from each OCR text region. Raster images do not contain the original font metadata,
          so font family is approximated while size, colour, weight and alignment are estimated. Every generated and
          exported image carries a DEMO watermark.
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {(["original", "generated"] as const).map((which) => (
            <div key={which} className="min-w-0 overflow-hidden rounded-xl border bg-muted/40">
              <h3 className="border-b bg-muted px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {which === "original" ? "Original template" : "Generated preview"}
              </h3>
              <div className="flex min-h-56 items-center justify-center overflow-auto p-3">
                <canvas
                  ref={which === "original" ? originalRef : generatedRef}
                  data-testid={`${which}-canvas`}
                  onClick={which === "original" ? onOriginalClick : undefined}
                  className={`h-auto max-w-full bg-white shadow-sm ${image ? "" : "hidden"}`}
                />
                {!image && <span className="text-xs text-muted-foreground">Upload a template to see it here.</span>}
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <footer className="py-4 text-center text-[11px] text-muted-foreground">
        Demonstration tool. Do not use generated images as evidence of a real transfer or payment.
      </footer>
    </main>
  );
}
