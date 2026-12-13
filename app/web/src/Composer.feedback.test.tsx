// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Theme } from "@astryxdesign/core/theme";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Composer from "./Composer.tsx";
import { themes, defaultThemeSlug } from "./astryx-themes.ts";

const mocks = vi.hoisted(() => ({
  abortSession: vi.fn(),
  setSessionAgent: vi.fn(),
  setSessionModel: vi.fn(),
}));

vi.mock("./api.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api.ts")>();
  return {
    ...actual,
    abortSession: mocks.abortSession,
    setSessionAgent: mocks.setSessionAgent,
    setSessionModel: mocks.setSessionModel,
    fetchAgents: async () => [
      { id: "build", name: "Build" },
      { id: "plan", name: "Plan" },
    ],
    fetchModels: async () => [
      {
        providerID: "dikstra",
        name: "Dikstra",
        models: [
          { id: "opencode", name: "opencode", variants: ["low", "high"] },
          { id: "other-model", name: "model lain", variants: [] },
        ],
      },
    ],
    fetchContext: async () => {
      throw new Error("no context");
    },
    fetchWorkspaceFiles: async () => [],
  };
});

class FakeEventSource {
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
  }
  close() {}
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("EventSource", FakeEventSource);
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
      takeRecords() {
        return [];
      }
    },
  );
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = function () {};
  }
  mocks.abortSession.mockReset();
  mocks.setSessionAgent.mockReset();
  mocks.setSessionModel.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderComposer(isBusy: boolean, sessionID: string | null = "ses_1") {
  return render(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <Composer
        sessionID={sessionID}
        sessionAgent={null}
        sessionModel={null}
        workspaces={[]}
        selectedWorkspace={null}
        onSelectWorkspace={() => {}}
        onOpenAddWorkspaceForm={() => {}}
        onSessionCreated={() => {}}
        isBusy={isBusy}
      />
    </Theme>,
  );
}

describe("feedback gagal composer (milestone 10 task 4)", () => {
  it("Stop yang gagal menampilkan pesan error, bukan diam", async () => {
    mocks.abortSession.mockRejectedValue(new Error("server mati"));
    renderComposer(true);

    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));

    expect(mocks.abortSession).toHaveBeenCalledWith("ses_1");
    expect(await screen.findByText(/Gagal menghentikan run: server mati/)).toBeTruthy();
  });

  it("ganti agent yang gagal me-revert pilihan picker (milestone 15: label mode)", async () => {
    mocks.setSessionAgent.mockRejectedValue(new Error("server mati"));
    renderComposer(false);

    const trigger = await screen.findByRole("combobox", { name: /^mode$/i });
    await waitFor(() => expect(trigger.textContent).toContain("Read Only"));
    fireEvent.click(trigger);
    const full = await screen.findByRole("option", { name: /full access/i });
    fireEvent.click(full);

    expect(mocks.setSessionAgent).toHaveBeenCalledWith("ses_1", "build");
    expect(await screen.findByText(/Gagal mengganti mode agent: server mati/)).toBeTruthy();
    await waitFor(() => {
      const back = screen.getByRole("combobox", { name: /^mode$/i });
      expect(back.textContent).toContain("Read Only");
      expect(back.textContent).not.toContain("Full Access");
    });
    // Pilihan agent tidak lagi persisten di localStorage (ADR-015).
    expect(localStorage.getItem("dikstra.agent")).toBeNull();
  });

  it("sesi baru default ke Read Only (milestone 15)", async () => {
    renderComposer(false, null);

    const trigger = await screen.findByRole("combobox", { name: /^mode$/i });
    await waitFor(() => expect(trigger.textContent).toContain("Read Only"));
    expect(trigger.textContent).not.toContain("Full Access");

    fireEvent.click(trigger);
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining("Read Only"),
      expect.stringContaining("Full Access"),
    ]);
  });

  it("ganti model yang gagal me-revert pilihan picker + localStorage", async () => {
    mocks.setSessionModel.mockRejectedValue(new Error("server mati"));
    renderComposer(false);

    const trigger = await screen.findByRole("button", { name: /opencode/i });
    fireEvent.click(trigger);
    const other = await screen.findByRole("option", { name: /model lain/i });
    fireEvent.click(other);

    expect(mocks.setSessionModel).toHaveBeenCalled();
    expect(await screen.findByText(/Gagal mengganti model: server mati/)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /opencode/i }).textContent).toContain("opencode");
    });
    expect(localStorage.getItem("dikstra.model")).toBe("dikstra/opencode");
  });
});
