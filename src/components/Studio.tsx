import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import { Download, Eye, RotateCcw, Save, ScanText, Shuffle, X, Check, Pencil, Sparkles, Columns2, Upload } from "lucide-react";
import { ReceiptEditor } from "@/components/ReceiptEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getDeviceId, getDeviceToken } from "@/lib/device";
import { scanImage } from "@/lib/ocr";
import {
  allDrafts,
  allTemplates,
  canRandomize,
  deleteDraft,
  deleteTemplate,
  exportDataUrl,
  imageCanvas,
  isModified,
  loadImage,
  normalizeItems,
  putDraft,
  putTemplate,
  randomizeAll,
  randomizeItem,
  resetAll,
  setItemValue,
  setItemFontSize,
  setItemFontWeight,
  matchOriginalFontStyles,
  drawOriginal,
  drawGenerated,
  type Draft,
  type OcrItem,
  type Template,
} from "@/lib/receipt-engine";
import { listStudioTemplatesFn } from "@/lib/templates.functions";
import { useSettings } from "@/lib/app-settings";

export const SCANNING = "AI is scanning the image…";

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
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

function Chips({
  label,
  rows,
  active,
}: {
  label: string;
  rows: { key: string; name: string; open: () => void; remove?: () => void }[];
  active: string | null;
}) {
  if (!rows.length) return null;
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-2" aria-label={label}>
        {rows.map((t) => (
          <span key={t.key} className="inline-flex max-w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={t.open}
              aria-pressed={t.key === active}
              className={`min-w-0 ${t.remove ? "rounded-r-none" : ""} ${t.key === active ? "border-primary bg-primary/10" : ""}`}
            >
              <span className="truncate">{t.name}</span>
            </Button>
            {t.remove && (
              <Button
                variant="outline"
                size="sm"
                onClick={t.remove}
                aria-label={`Delete ${t.name}`}
                className="shrink-0 rounded-l-none border-l-0 px-2 text-muted-foreground"
              >
                <X />
              </Button>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

function TemplateCards({
  label,
  rows,
  active,
}: {
  label: string;
  rows: { key: string; name: string; preview: string; open: () => void; remove?: () => void }[];
  active: string | null;
}) {
  if (!rows.length) return null;
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label={label}>
        {rows.map((row) => (
          <div
            key={row.key}
            className={`overflow-hidden rounded-xl border bg-background shadow-sm ${row.key === active ? "ring-2 ring-primary" : ""}`}
          >
            <button type="button" onClick={row.open} className="block w-full text-left">
              <div className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-muted/50 p-2">
                <img src={row.preview} alt="" className="max-h-full max-w-full object-contain" />
              </div>
              <div className="min-w-0 px-3 py-2">
                <p className="truncate text-sm font-medium" title={row.name}>{row.name}</p>
              </div>
            </button>
            {row.remove && (
              <div className="border-t px-2 py-1.5">
                <Button variant="ghost" size="sm" onClick={row.remove} className="h-8 w-full text-muted-foreground">
                  <X /> Remove
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// Images opened from this device are already stored as data; others are copied at their full size.
const imageData = (im: HTMLImageElement) =>
  im.src.startsWith("data:") ? im.src : imageCanvas(im).toDataURL("image/png");

const when = (t: number) =>
  new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function Studio() {
  const { editorHeight } = useSettings();
  const fileRef = useRef<HTMLInputElement>(null);
  const listShared = useServerFn(listStudioTemplatesFn);
  const shared = useQuery({
    queryKey: ["studio-templates"],
    queryFn: () => {
      const token = getDeviceToken();
      return listShared({ data: { deviceId: getDeviceId(), ...(token ? { token } : {}) } });
    },
    // Image links last an hour; fetch fresh ones well before that.
    staleTime: 20 * 60 * 1000,
    refetchInterval: 40 * 60 * 1000,
  });

  const [image, setImage] = useState<HTMLImageElement | null>(null);
  // The one list of text items: each item's `value` is what the preview, save and export use.
  const [items, setItems] = useState<OcrItem[]>([]);
  const [session, setSession] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const [localId, setLocalId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [scanning, setScanning] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [previewLayout, setPreviewLayout] = useState<"image" | "split">("image");
  const [matchingFonts, setMatchingFonts] = useState(false);
  const [editingField, setEditingField] = useState<number | null>(null);
  const [fieldDraft, setFieldDraft] = useState("");
  const [status, setStatus] = useState("Upload an image or pick a template to start.");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  // The draft this work is saved to automatically; none until something is uploaded or changed.
  const [draftId, setDraftId] = useState<string | null>(null);
  const savedImage = useRef<{ image: HTMLImageElement; data: string } | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement>(null);
  const generatedCanvasRef = useRef<HTMLCanvasElement>(null);

  const refreshTemplates = () =>
    allTemplates()
      .then(setTemplates)
      .catch(() => setStatus("Browser storage unavailable."));

  const refreshDrafts = () =>
    allDrafts()
      .then(setDrafts)
      .catch(() => undefined);

  // On opening the studio, the most recent draft comes back so work continues where it stopped.
  useEffect(() => {
    void refreshTemplates();
    allDrafts()
      .then((found) => {
        setDrafts(found);
        const latest = found[0];
        if (latest) openDraft(latest, "Restored your last draft");
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every change is saved as a draft on this device a moment after it is made.
  useEffect(() => {
    if (!image || scanning || !items.length) return;
    if (!draftId) {
      if (items.some(isModified)) setDraftId(crypto.randomUUID());
      return;
    }
    // Saved straight away, so a change survives even an immediate reload.
    const cached = savedImage.current?.image === image ? savedImage.current.data : imageData(image);
    savedImage.current = { image, data: cached };
    putDraft({
      id: draftId,
      name: name.trim() || "Untitled",
      imageData: cached,
      ocrItems: items,
      updatedAt: Date.now(),
    })
      .then(refreshDrafts)
      .catch(() => undefined);
  }, [image, items, name, draftId, scanning]);

  useEffect(() => {
    if (previewLayout !== "split" || !image) return;
    const original = originalCanvasRef.current;
    const generated = generatedCanvasRef.current;
    if (original) drawOriginal(original, image);
    if (generated) drawGenerated(generated, image, items);
  }, [previewLayout, image, items, showOriginal]);

  function show(
    im: HTMLImageElement,
    found: OcrItem[],
    templateName: string,
    key: string | null,
    id: string | null,
    draft: string | null = null,
  ) {
    setDraftId(draft);
    setImage(im);
    setItems(found);
    setName(templateName);
    setActive(key);
    setLocalId(id);
    setShowOriginal(false);
    setEditingField(null);
    setFieldDraft("");
    setSession((s) => s + 1);
  }

  async function scan(im: HTMLImageElement) {
    setScanning(true);
    setStatus(SCANNING);
    try {
      const found = await scanImage(im);
      setItems(found);
      setSession((s) => s + 1);
      const editable = found.filter((f) => !f.locked).length;
      setStatus(
        editable
          ? `Ready. ${editable} piece(s) of text can be edited: click one on the image.`
          : "No editable text was found in this image.",
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "The scan could not finish. Try again.");
    } finally {
      setScanning(false);
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      loadImage(String(r.result))
        .then((im) => {
          show(im, [], f.name.replace(/\.[^.]+$/, ""), null, null, crypto.randomUUID());
          return scan(im);
        })
        .catch(() => setStatus("Could not open that image."));
    };
    r.readAsDataURL(f);
  }

  function open(
    src: string,
    saved: unknown,
    templateName: string,
    key: string | null,
    id: string | null,
    draft: string | null = null,
    opened = "Opened",
  ) {
    loadImage(src)
      .then((im) => {
        const found = normalizeItems(saved);
        show(im, found, templateName, key, id, draft);
        setStatus(
          found.length
            ? `${opened} ${templateName}. Click any outlined text to edit it.`
            : `${opened} ${templateName}.`,
        );
      })
      .catch(() => setStatus("Could not open that template."));
  }

  function openDraft(d: Draft, opened = "Opened draft") {
    open(d.imageData, d.ocrItems, d.name, null, null, d.id, opened);
  }

  function close() {
    setImage(null);
    setItems([]);
    setDraftId(null);
    setActive(null);
    setLocalId(null);
    setEditingField(null);
    setFieldDraft("");
  }

  async function removeDraft(d: Draft) {
    if (!window.confirm(`Delete the draft "${d.name}"?`)) return;
    if (d.id === draftId) close();
    await deleteDraft(d.id).catch(() => undefined);
    await refreshDrafts();
    setStatus(`Deleted the draft ${d.name}.`);
  }

  async function removeOriginal(t: Template) {
    if (!window.confirm(`Delete "${t.name}" from Originals? Drafts made from it stay.`)) return;
    await deleteTemplate(t.id).catch(() => undefined);
    if (t.id === localId) {
      setLocalId(null);
      setActive(null);
    }
    await refreshTemplates();
    setStatus(`Deleted ${t.name} from Originals.`);
  }

  async function saveLocal() {
    const n = name.trim();
    if (!image || !n) {
      setStatus("Give the template a name to add it to Originals.");
      return;
    }
    const existing = templates.find((t) => t.id === localId);
    const t: Template = {
      id: localId ?? crypto.randomUUID(),
      name: n,
      imageData: existing?.imageData ?? imageData(image),
      fields: existing?.fields ?? [],
      // An original is the clean template: your edits stay in the draft.
      ocrItems: resetAll(items),
      updatedAt: Date.now(),
    };
    try {
      await putTemplate(t);
      setLocalId(t.id);
      setActive(`local:${t.id}`);
      await refreshTemplates();
      setStatus(`Added ${n} to Originals. Your edits stay in Drafts.`);
    } catch {
      setStatus("Could not save the template in this browser.");
    }
  }

  function exportPng() {
    if (!image) return;
    const a = document.createElement("a");
    a.download = "receipt-studio-preview.png";
    a.href = exportDataUrl(image, items);
    a.click();
  }

  const supported = items.filter(canRandomize).length;
  const modified = items.filter(isModified).length;
  const sharedRows = (shared.data?.templates ?? []).map((t) => ({
    key: `shared:${t.id}`,
    name: t.name,
    preview: t.imageUrl,
    open: () => open(t.imageUrl, t.items, t.name, `shared:${t.id}`, null),
  }));
  const localRows = templates.map((t) => ({
    key: `local:${t.id}`,
    name: t.name,
    preview: t.imageData,
    open: () => open(t.imageData, t.ocrItems, t.name, `local:${t.id}`, t.id),
    remove: () => void removeOriginal(t),
  }));
  const draftRows = drafts.map((d) => ({
    key: `draft:${d.id}`,
    name: `${d.name} · ${when(d.updatedAt)}`,
    preview: d.imageData,
    open: () => openDraft(d),
    remove: () => void removeDraft(d),
  }));

  return (
    <main className="mx-auto max-w-[1280px] space-y-4 px-4 py-6 sm:px-6">
      <Panel
        title="Templates"
        action={
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={onFile}
              className="hidden"
              aria-label="Image file"
              data-testid="upload-input"
            />
            <Button onClick={() => fileRef.current?.click()} disabled={scanning}>
              <Upload /> Upload image
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          Upload an image and its text is found automatically. Name it and add it to Originals to reuse it; your
          edits are saved as drafts on this device as you work.
        </p>
        <TemplateCards label="Studio templates" rows={sharedRows} active={active} />
        <TemplateCards label="Originals" rows={localRows} active={active} />
        <TemplateCards label="Drafts" rows={draftRows} active={draftId ? `draft:${draftId}` : null} />
        {shared.isError && (
          <p className="mt-3 text-xs text-destructive">Could not load the studio templates. Reload to try again.</p>
        )}
      </Panel>

      <Panel
        title="Edit on the image"
        action={
          image && (
            <span className="text-xs text-muted-foreground">
              {image.naturalWidth} × {image.naturalHeight} px · {items.filter((i) => !i.locked).length} editable ·{" "}
              {modified} changed
            </span>
          )
        }
      >
        {image && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={async () => {
                if (!image) return;
                setMatchingFonts(true);
                setStatus("AI is comparing the original lettering and matching the generated text…");
                try {
                  const matched = await matchOriginalFontStyles(items, image);
                  setItems(matched);
                  setStatus("Matched generated text to the original font, size and weight.");
                } catch (e) {
                  setStatus(e instanceof Error ? e.message : "Could not match the lettering.");
                } finally {
                  setMatchingFonts(false);
                }
              }}
              disabled={!items.length || scanning || matchingFonts}
            >
              <Sparkles /> {matchingFonts ? "Matching…" : "AI match fonts"}
            </Button>
            <Button
              variant={previewLayout === "split" ? "default" : "outline"}
              aria-pressed={previewLayout === "split"}
              onClick={() => setPreviewLayout((layout) => layout === "split" ? "image" : "split")}
              disabled={scanning}
            >
              <Columns2 /> {previewLayout === "split" ? "Combined preview" : "Split preview"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                const res = randomizeAll(items);
                setItems(res.items);
                setStatus(`Randomized ${res.count} value(s). Labels were left as they are.`);
              }}
              disabled={!supported || scanning}
            >
              <Shuffle /> Randomize all
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setItems(resetAll(items));
                setStatus("All text is back to the original.");
              }}
              disabled={!modified || scanning}
            >
              <RotateCcw /> Reset all
            </Button>
            <Button
              variant={showOriginal ? "default" : "outline"}
              aria-pressed={showOriginal}
              onClick={() => setShowOriginal((v) => !v)}
              disabled={scanning}
            >
              <Eye /> {showOriginal ? "Back to editing" : "Show original"}
            </Button>
            <Button variant="outline" onClick={() => void scan(image)} disabled={scanning}>
              <ScanText /> Scan again
            </Button>
            <Button variant="outline" onClick={exportPng} disabled={scanning}>
              <Download /> Export PNG
            </Button>
          </div>
        )}

        <p className="mb-4 text-xs text-muted-foreground" role="status" data-testid="status">
          {status}
        </p>

        <div className="flex min-h-56 items-start justify-center rounded-xl border bg-muted/40 p-3 pb-16 sm:p-6 sm:pb-16">
          {image && previewLayout === "split" ? (
            <div className="grid w-full gap-4 lg:grid-cols-2">
              <section className="min-w-0 rounded-xl border bg-card p-3">
                <h3 className="mb-3 text-sm font-semibold">Original</h3>
                <canvas
                  ref={originalCanvasRef}
                  data-testid="original-preview-canvas"
                  className="block h-auto w-full rounded-md bg-white shadow-sm"
                />
              </section>
              <section className="min-w-0 rounded-xl border bg-card p-3">
                <h3 className="mb-3 text-sm font-semibold">Generated</h3>
                <canvas
                  ref={generatedCanvasRef}
                  data-testid="generated-preview-canvas"
                  className="block h-auto w-full rounded-md bg-white shadow-sm"
                />
              </section>
            </div>
          ) : image ? (
            <ReceiptEditor
              key={session}
              image={image}
              items={items}
              onChange={(next) => {
                setItems(next);
                setStatus("Saved. The preview shows your change.");
              }}
              showOriginal={showOriginal}
              busy={scanning ? SCANNING : null}
            />
          ) : (
            <span className="self-center text-sm text-muted-foreground">Your image appears here.</span>
          )}
        </div>

        {image && items.length > 0 && (
          <section
            className="mt-4 overflow-hidden rounded-xl border bg-card"
            data-testid="compact-field-list"
            style={{ "--row-h": `${editorHeight}px` } as CSSProperties}
          >
            <div className="flex items-center justify-between border-b px-3 py-2.5">
              <h3 className="text-sm font-semibold">Detected fields</h3>
              <span className="text-xs text-muted-foreground">{items.filter((i) => !i.locked).length} editable</span>
            </div>
            <div className="divide-y">
              {items.map((item, index) => {
                const editing = editingField === index;
                const modified = isModified(item);
                return (
                  <div key={`${item.text}-${index}`} className="px-3 py-2" data-testid="field-row">
                    <div className="flex min-h-(--row-h) items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {item.locked ? "Fixed label" : canRandomize(item) ? "Editable field" : "Text"}
                          </span>
                          {modified && (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                              Modified
                            </span>
                          )}
                        </div>
                        <p className="truncate text-sm" title={item.value}>{item.value}</p>
                        {item.text !== item.value && (
                          <p className="truncate text-xs text-muted-foreground" title={item.text}>
                            Original: {item.text}
                          </p>
                        )}
                      </div>
                      {!item.locked && !editing && (
                        <div className="flex shrink-0 gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-(--row-h)"
                            onClick={() => {
                              setEditingField(index);
                              setFieldDraft(item.value);
                            }}
                          >
                            <Pencil /> Edit
                          </Button>
                          {canRandomize(item) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="h-(--row-h)"
                              onClick={() => {
                                setItems(randomizeItem(items, index));
                                setStatus("Randomized one value. The preview is updated.");
                              }}
                            >
                              <Shuffle /> Randomize
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                    {editing && !item.locked && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
                        <Input
                          autoFocus
                          value={fieldDraft}
                          onChange={(e) => setFieldDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              if (fieldDraft.trim()) {
                                setItems(setItemValue(items, index, fieldDraft));
                                setEditingField(null);
                                setStatus("Saved. The preview shows your change.");
                              }
                            }
                            if (e.key === "Escape") setEditingField(null);
                          }}
                          aria-label={`Edit ${item.text}`}
                          className="h-(--row-h) min-w-48 flex-1"
                        />
                        <div className="flex w-full flex-wrap items-center gap-3 rounded-lg bg-muted/40 px-3 py-2">
                          <Label htmlFor={`font-size-${index}`} className="text-xs">Text height</Label>
                          <input
                            id={`font-size-${index}`}
                            type="range"
                            min="6"
                            max="120"
                            step="1"
                            value={Math.round(item.style.fontSize)}
                            onChange={(e) => setItems(setItemFontSize(items, index, Number(e.target.value)))}
                            className="min-w-32 flex-1 accent-primary"
                            aria-label="Text height"
                          />
                          <span className="w-12 text-right text-xs tabular-nums">{Math.round(item.style.fontSize)}px</span>
                          <Label htmlFor={`font-weight-${index}`} className="text-xs">Boldness</Label>
                          <select
                            id={`font-weight-${index}`}
                            value={item.style.fontWeight}
                            onChange={(e) => setItems(setItemFontWeight(items, index, Number(e.target.value)))}
                            className="h-(--row-h) rounded-md border border-input bg-background px-2 text-sm"
                          >
                            <option value="400">Regular</option>
                            <option value="500">Medium</option>
                            <option value="600">Semi-bold</option>
                            <option value="700">Bold</option>
                          </select>
                        </div>
                        <Button
                          size="sm"
                          className="h-(--row-h)"
                          disabled={!fieldDraft.trim()}
                          onClick={() => {
                            setItems(setItemValue(items, index, fieldDraft));
                            setEditingField(null);
                            setStatus("Saved. The preview shows your change.");
                          }}
                        >
                          <Check /> Save
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-(--row-h)"
                          onClick={() => setEditingField(null)}
                        >
                          <X /> Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {image && (
          <>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Click an outlined piece of text, then the pencil, and type over it. New text keeps the lettering, size,
              weight and colour of the original, and the exported image keeps the original dimensions. Headings stay
              fixed. Every preview and exported image uses the clean generated layout.
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-3 border-t pt-4">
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
              <Button variant="outline" onClick={() => void saveLocal()} disabled={scanning}>
                <Save /> {localId ? "Update original" : "Add to Originals"}
              </Button>
            </div>
          </>
        )}
      </Panel>

      <footer className="py-4 text-center text-[11px] text-muted-foreground">
        Receipt Studio workspace.
      </footer>
    </main>
  );
}
