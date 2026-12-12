// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Theme } from "@astryxdesign/core/theme";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { defaultThemeSlug, themes } from "./astryx-themes.ts";
import type { SessionSummary } from "./api.ts";

const counters = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }));

vi.mock("./Composer.tsx", async () => {
  const React = await import("react");
  function ComposerStub(props: { onSessionCreated?: (sid: string, dir: string) => void }) {
    const [draft, setDraft] = React.useState("");
    React.useEffect(() => {
      counters.mounts += 1;
      return () => {
        counters.unmounts += 1;
      };
    }, []);
    return React.createElement(
      "div",
      null,
      React.createElement("input", {
        "aria-label": "draft stub",
        value: draft,
        onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
      }),
      React.createElement(
        "button",
        {
          onClick: () => props.onSessionCreated?.("ses_1", "/ws"),
        },
        "buat sesi",
      ),
      React.createElement("span", null, `draft:${draft}`),
    );
  }
  return { default: ComposerStub };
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

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}

let sessionsPayload: SessionSummary[] = [];

beforeEach(() => {
  counters.mounts = 0;
  counters.unmounts = 0;
  sessionsPayload = [];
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
  const fetchMock = vi.fn(async (...args: unknown[]) => {
    const url = String(args[0]);
    if (url.startsWith("/api/workspaces")) {
      return jsonResponse([{ path: "/ws", name: "WS", isDefault: true, exists: true }]);
    }
    if (url.startsWith("/api/sessions")) return jsonResponse(sessionsPayload);
    if (url.startsWith("/api/messages")) return jsonResponse([]);
    if (url.startsWith("/api/permissions")) return jsonResponse([]);
    if (url.startsWith("/api/inbox")) return jsonResponse([]);
    if (url.startsWith("/api/session/active")) return jsonResponse({ active: false });
    if (url.startsWith("/api/diff")) return jsonResponse([]);
    return jsonResponse({});
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Composer satu instance (milestone 10 task 1)", () => {
  it("draft tidak hilang saat pindah dari chat baru ke sesi pertama", async () => {
    render(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <App themeMode="light" onToggleThemeMode={() => {}} />
      </Theme>,
    );

    const input = await screen.findByLabelText("draft stub");
    expect(counters.mounts).toBe(1);
    expect(screen.getByText("Halo, mau buat apa hari ini?")).toBeTruthy();

    fireEvent.change(input, { target: { value: "draft penting" } });
    expect(screen.getByText("draft:draft penting")).toBeTruthy();

    sessionsPayload = [
      {
        id: "ses_1",
        title: "Sesi uji",
        created: 1,
        updated: 2,
        agent: null,
        model: null,
        revert: null,
        directory: "/ws",
      },
    ];
    fireEvent.click(screen.getByText("buat sesi"));

    // Cabang aktif: hero hilang, judul sesi tampil...
    await waitFor(() => expect(screen.queryByText("Halo, mau buat apa hari ini?")).toBeNull());
    // ...tapi Composer TIDAK remount: instance yang sama, draft utuh.
    expect(counters.mounts).toBe(1);
    expect(counters.unmounts).toBe(0);
    const inputAfter = await screen.findByLabelText("draft stub");
    expect(inputAfter).toBe(input);
    expect((inputAfter as HTMLInputElement).value).toBe("draft penting");
  });
});
