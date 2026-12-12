import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Moon, ShieldCheck, Sun } from "lucide-react";
import type { CSSProperties } from "react";
import { AppHeader } from "@/components/AppHeader";
import { LicenseGate } from "@/components/LicenseGate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EDITOR_HEIGHT, useSettings, type Theme } from "@/lib/app-settings";

const title = "Settings – Receipt Studio";
const description = "Choose the theme and editor height for Receipt Studio, or open the Admin Panel.";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

function Card({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-5 shadow-panel sm:p-6">
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function SettingsPage() {
  const { theme, setTheme, editorHeight, setEditorHeight } = useSettings();
  const themes: { id: Theme; label: string; icon: React.ReactNode }[] = [
    { id: "light", label: "Light", icon: <Sun /> },
    { id: "dark", label: "Dark", icon: <Moon /> },
  ];
  return (
    <LicenseGate>
      <div className="min-h-screen bg-background">
        <AppHeader subtitle="Settings" />
        <main className="mx-auto max-w-2xl space-y-4 px-4 py-6 sm:px-6">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/">
              <ArrowLeft /> Back to workspace
            </Link>
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

          <Card title="Appearance" hint="Your choice is remembered on this device.">
            <div className="flex gap-2" role="radiogroup" aria-label="Theme">
              {themes.map((t) => (
                <Button
                  key={t.id}
                  role="radio"
                  aria-checked={theme === t.id}
                  variant={theme === t.id ? "default" : "outline"}
                  onClick={() => setTheme(t.id)}
                >
                  {t.icon} {t.label}
                </Button>
              ))}
            </div>
          </Card>

          <Card
            title="Editor height"
            hint="Height of the Edit, Randomize, Save and Cancel controls that appear on the image. Images keep their own size."
          >
            <div className="flex items-center gap-4">
              <Label htmlFor="editor-height" className="sr-only">
                Editor row height
              </Label>
              <input
                id="editor-height"
                type="range"
                min={EDITOR_HEIGHT.min}
                max={EDITOR_HEIGHT.max}
                value={editorHeight}
                onChange={(e) => setEditorHeight(Number(e.target.value))}
                className="min-w-0 flex-1 accent-primary"
              />
              <span className="w-14 shrink-0 text-right text-sm tabular-nums" data-testid="height-value">
                {editorHeight}px
              </span>
              <Button variant="outline" size="sm" onClick={() => setEditorHeight(EDITOR_HEIGHT.default)}>
                Reset
              </Button>
            </div>
            <div style={{ "--row-h": `${editorHeight}px` } as CSSProperties} className="mt-4 rounded-xl border p-2">
              <p className="mb-2 text-xs text-muted-foreground">Preview</p>
              <div className="flex gap-2">
                <Input readOnly value="1,250.00 USDT" aria-label="Height preview" className="h-(--row-h)" />
                <Button className="h-(--row-h)">Save</Button>
              </div>
            </div>
          </Card>

          <Card title="Admin Panel" hint="For the software seller: manage customers and license keys. Needs the admin code and license manager password.">
            <Button variant="outline" asChild>
              <Link to="/admin">
                <ShieldCheck /> Open Admin Panel
              </Link>
            </Button>
          </Card>
        </main>
      </div>
    </LicenseGate>
  );
}
