import { Link } from "@tanstack/react-router";
import { Moon, Settings, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/lib/app-settings";

export function Logo({ className = "size-9" }: { className?: string }) {
  return <img src="/favicon.svg" alt="" className={className} />;
}

export function AppHeader({ subtitle }: { subtitle: string }) {
  const { theme, setTheme } = useSettings();
  const dark = theme === "dark";
  return (
    <header className="border-b bg-card">
      <div className="mx-auto grid max-w-[1280px] grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-4 sm:px-6">
        <Link to="/" className="flex min-w-0 items-center gap-3">
          <Logo className="size-9 shrink-0" />
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold tracking-tight">Receipt Studio</div>
            <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            onClick={() => setTheme(dark ? "light" : "dark")}
          >
            {dark ? <Sun /> : <Moon />}
          </Button>
          <Button variant="outline" asChild>
            <Link to="/settings">
              <Settings />
              <span className="hidden sm:inline">Settings</span>
              <span className="sr-only sm:hidden">Settings</span>
            </Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
