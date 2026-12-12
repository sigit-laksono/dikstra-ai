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

function renderComposer(isBusy: boolean) {
  return render(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <Composer
        sessionID="ses_1"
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

  it("ganti agent yang gagal me-revert pilihan picker + localStorage", async () => {
    mocks.setSessionAgent.mockRejectedValue(new Error("server mati"));
    renderComposer(false);

    const trigger = await screen.findByRole("combobox", { name: /mode agent/i });
    await waitFor(() => expect(trigger.textContent).toContain("Build"));
    fireEvent.click(trigger);
    const plan = await screen.findByRole("option", { name: /plan/i });
    fireEvent.click(plan);

    expect(mocks.setSessionAgent).toHaveBeenCalledWith("ses_1", "plan");
    expect(await screen.findByText(/Gagal mengganti mode agent: server mati/)).toBeTruthy();
    await waitFor(() => {
      const back = screen.getByRole("combobox", { name: /mode agent/i });
      expect(back.textContent).toContain("Build");
      expect(back.textContent).not.toContain("Plan");
    });
    expect(localStorage.getItem("dikstra.agent")).toBe("build");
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
