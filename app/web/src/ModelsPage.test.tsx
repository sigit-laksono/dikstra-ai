// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Theme } from "@astryxdesign/core/theme";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ModelsPage from "./ModelsPage.tsx";
import { themes, defaultThemeSlug } from "./astryx-themes.ts";

const mocks = vi.hoisted(() => ({
  fetchSettingsModels: vi.fn(),
  saveTitleModel: vi.fn(),
  setModelDisabled: vi.fn(),
}));

vi.mock("./api.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api.ts")>();
  return {
    ...actual,
    fetchSettingsModels: mocks.fetchSettingsModels,
    saveTitleModel: mocks.saveTitleModel,
    setModelDisabled: mocks.setModelDisabled,
  };
});

const DATA = {
  models: [
    { id: "bailu-2.8", providerID: "bailu", name: "Bailu 2.8", enabled: true, status: "active", family: null, type: "chat", variants: [] },
    { id: "bailu-2.7", providerID: "bailu", name: "Bailu 2.7", enabled: true, status: "active", family: null, type: "chat", variants: [] },
    { id: "gpt-x", providerID: "openai", name: "GPT X", enabled: true, status: "active", family: null, type: "chat", variants: ["low"] },
  ],
  providers: [
    { id: "bailu", name: "Bailu Code" },
    { id: "openai", name: "OpenAI" },
  ],
  defaultModel: { providerID: "bailu", id: "bailu-2.8" },
  titleModel: null,
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.fetchSettingsModels.mockResolvedValue(DATA);
  mocks.saveTitleModel.mockImplementation(async (model: string | null) => ({
    ok: true,
    titleModel: model,
  }));
  mocks.setModelDisabled.mockResolvedValue({ ok: true });
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    })),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
  if (typeof HTMLDialogElement !== "undefined" && !HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  render(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <ModelsPage />
    </Theme>,
  );
}

describe("halaman Models SDK (milestone 18, ADR-018)", () => {
  it("grup provider pertama terbuka dengan model dan switch enabled; default katalog ditampilkan", async () => {
    renderPage();

    // Nama model muncul di teks baris dan label Switch (hidden) — cukup ada.
    expect((await screen.findAllByText("Bailu 2.8")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Bailu 2.7").length).toBeGreaterThan(0);
    expect(screen.getByText(/Model default katalog \(dari config\): bailu\/bailu-2\.8/)).toBeTruthy();
    const toggle = await screen.findByRole("switch", { name: /bailu 2\.8/i });
    expect((toggle as HTMLInputElement).checked).toBe(true);
  });

  it("pencarian memfilter model client-side", async () => {
    renderPage();

    await screen.findByRole("switch", { name: /bailu 2\.8/i });
    fireEvent.change(screen.getByPlaceholderText("Cari model…"), {
      target: { value: "bailu-2.7" },
    });

    await waitFor(() =>
      expect(screen.queryByRole("switch", { name: /bailu 2\.8/i })).toBeNull(),
    );
    expect(screen.getByRole("switch", { name: /bailu 2\.7/i })).toBeTruthy();
  });

  it("memilih title generation model menyimpan agents.title.model lewat API", async () => {
    renderPage();

    const trigger = await screen.findByRole("button", { name: /title generation model/i });
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("option", { name: /bailu 2\.8/i }));

    await waitFor(() => expect(mocks.saveTitleModel).toHaveBeenCalledWith("bailu/bailu-2.8"));
  });

  it("toggle off memanggil setModelDisabled(true) dan memuat ulang daftar", async () => {
    renderPage();

    const toggle = await screen.findByRole("switch", { name: /bailu 2\.8/i });
    fireEvent.click(toggle);

    await waitFor(() =>
      expect(mocks.setModelDisabled).toHaveBeenCalledWith("bailu", "bailu-2.8", true),
    );
    await waitFor(() => expect(mocks.fetchSettingsModels.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it("gagal memuat menampilkan Banner error", async () => {
    mocks.fetchSettingsModels.mockRejectedValue(new Error("server mati"));
    renderPage();

    expect(await screen.findByText(/server mati/)).toBeTruthy();
  });
});
