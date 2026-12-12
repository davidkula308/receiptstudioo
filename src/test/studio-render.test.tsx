import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingsProvider } from "@/lib/app-settings";
import { Studio } from "@/components/Studio";

vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-start")>(),
  useServerFn: () => async () => ({ templates: [] }),
}));

describe("Studio startup", () => {
  it("renders the unlocked workspace without a runtime exception", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    expect(() => render(
      <QueryClientProvider client={client}>
        <SettingsProvider><Studio /></SettingsProvider>
      </QueryClientProvider>,
    )).not.toThrow();
    client.clear();
  });
});