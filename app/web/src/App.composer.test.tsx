// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Theme } from "@astryxdesign/core/theme";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { defaultThemeSlug, themes } from "./astryx-themes.ts";
import type { SessionSummary, Workspace } from "./api.ts";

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
  static instances: FakeEventSource[] = [];
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }
  close() {}
  emit(ev: unknown) {
    this.onmessage?.({ data: JSON.stringify(ev) } as MessageEvent);
  }
}

function latestEs(): FakeEventSource {
  const es = FakeEventSource.instances[FakeEventSource.instances.length - 1];
  if (!es) throw new Error("EventSource belum dibuat App");
  return es;
}

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}

let sessionsPayload: SessionSummary[] = [];
let archivedPayload: SessionSummary[] = [];
let messagesPayload: unknown[] = [];
let workspacesPayload: Workspace[] = [];
let removeWsCalls: string[] = [];
let diffCalls: string[] = [];
let sessionsCalls: string[] = [];
let activeBySession: Record<string, boolean> = {};
let permissionsBySession: Record<string, unknown[]> = {};

beforeEach(() => {
  counters.mounts = 0;
  counters.unmounts = 0;
  sessionsPayload = [];
  archivedPayload = [];
  messagesPayload = [];
  workspacesPayload = [{ path: "/ws", name: "WS", isDefault: true, exists: true }];
  removeWsCalls = [];
  diffCalls = [];
  sessionsCalls = [];
  activeBySession = {};
  permissionsBySession = {};
  FakeEventSource.instances = [];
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
  // jsdom tidak mengimplementasikan <dialog>.showModal/close yang dipakai AlertDialog Astryx.
  if (typeof HTMLDialogElement !== "undefined" && !HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {};
    HTMLDialogElement.prototype.close = function () {};
  }
  const fetchMock = vi.fn(async (...args: unknown[]) => {
    const url = String(args[0]);
    if (url.startsWith("/api/workspaces/remove")) {
      const init = args[1] as RequestInit | undefined;
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { path?: string };
      removeWsCalls.push(parsed.path ?? "");
      workspacesPayload = workspacesPayload.filter((w) => w.path !== parsed.path);
      // Server nyata berhenti mendaftarkan sesi workspace yang dihapus.
      sessionsPayload = sessionsPayload.filter((s) => s.directory !== parsed.path);
      archivedPayload = archivedPayload.filter((s) => s.directory !== parsed.path);
      return jsonResponse({ ok: true });
    }
    if (url.startsWith("/api/workspaces")) {
      return jsonResponse(workspacesPayload);
    }
    if (url.startsWith("/api/sessions")) {
      sessionsCalls.push(url);
      return jsonResponse(url.includes("archived=1") ? archivedPayload : sessionsPayload);
    }
    if (url.startsWith("/api/messages")) return jsonResponse(messagesPayload);
    if (url.startsWith("/api/permissions")) {
      const sid = new URLSearchParams(url.split("?")[1] ?? "").get("sessionID") ?? "";
      return jsonResponse(permissionsBySession[sid] ?? []);
    }
    if (url.startsWith("/api/inbox")) return jsonResponse([]);
    if (url.startsWith("/api/session/active")) {
      const sid = new URLSearchParams(url.split("?")[1] ?? "").get("sessionID") ?? "";
      return jsonResponse({ active: activeBySession[sid] ?? false });
    }
    if (url.startsWith("/api/diff")) {
      diffCalls.push(url);
      return jsonResponse([]);
    }
    return jsonResponse({});
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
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

describe("sesi arsip tampil benar (milestone 12 task 1)", () => {
  const archivedSession: SessionSummary = {
    id: "ses_arch",
    title: "Sesi arsip uji",
    created: 1,
    updated: 2,
    agent: null,
    model: null,
    revert: null,
    directory: "/ws",
  };

  it("restore boot dari localStorage memeriksa daftar arsip: judul, breadcrumb, dan grup Diarsipkan benar", async () => {
    archivedPayload = [archivedSession];
    messagesPayload = [
      { id: "mu1", type: "user", text: "halo dari arsip", time: { created: 100 } },
      {
        id: "ma1",
        type: "assistant",
        content: [{ type: "text", text: "jawaban arsip" }],
      },
    ];
    localStorage.setItem("dikstra.session", "ses_arch");

    render(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <App themeMode="light" onToggleThemeMode={() => {}} />
      </Theme>,
    );

    // Judul tampil sebagai H1 thread, breadcrumb TopNav, dan item navigasi —
    // bukan jatuh ke "Chat baru".
    const titles = await screen.findAllByText("Sesi arsip uji");
    expect(titles.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("Chat baru", { selector: "h1" })).toBeNull();
    // Breadcrumb memuat nama workspace tempat sesi arsip tinggal.
    expect(screen.getAllByText("WS").length).toBeGreaterThanOrEqual(1);
    // Bagian Diarsipkan langsung terbuka supaya sesi yang terpilih terlihat.
    expect(await screen.findByText("Sembunyikan arsip")).toBeTruthy();
    expect(screen.getByText("Diarsipkan")).toBeTruthy();
    // Riwayat sesi arsip benar-benar dimuat di thread.
    expect(await screen.findByText("halo dari arsip")).toBeTruthy();
  });
});

describe("hapus workspace (milestone 12 task 2)", () => {
  it("dialognya berbeda dari hapus sesi; konfirmasi menghapus dari daftar dan default tidak ditawari", async () => {
    workspacesPayload = [
      { path: "/ws", name: "WS", isDefault: true, exists: true },
      { path: "/other", name: "WS Lain", isDefault: false, exists: true },
    ];
    sessionsPayload = [
      {
        id: "ses_other",
        title: "Sesi lain",
        created: 1,
        updated: 2,
        agent: null,
        model: null,
        revert: null,
        directory: "/other",
      },
    ];
    localStorage.setItem("dikstra.workspace", "/other");

    render(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <App themeMode="light" onToggleThemeMode={() => {}} />
      </Theme>,
    );

    expect((await screen.findAllByText("WS Lain")).length).toBeGreaterThanOrEqual(1);
    // Workspace default tidak pernah ditawari aksi hapus di UI.
    expect(screen.queryByLabelText('Hapus workspace "WS"')).toBeNull();

    fireEvent.click(await screen.findByLabelText('Hapus workspace "WS Lain"'));

    // Dialog menyebut eksplisit: sesi tidak ikut terhapus, hanya berhenti tampil.
    expect(await screen.findByText('Hapus workspace "WS Lain"?')).toBeTruthy();
    expect(screen.getByText(/tidak ikut terhapus/)).toBeTruthy();
    // Deskripsi dialog workspace berbeda dari dialog hapus sesi yang permanen.
    expect(screen.getByText(/berhenti tampil di daftar\. Sesi di folder/)).toBeTruthy();

    fireEvent.click(screen.getByText("Hapus dari daftar"));

    await waitFor(() => expect(removeWsCalls).toEqual(["/other"]));
    await waitFor(() => expect(screen.queryAllByText("WS Lain")).toHaveLength(0));
    expect(workspacesPayload.some((w) => w.path === "/other")).toBe(false);
    expect(await screen.findByText(/dihapus dari daftar/)).toBeTruthy();
  });
});

describe("request daftar/diff tidak ganda (milestone 12 task 3)", () => {
  const ses1: SessionSummary = {
    id: "ses_1",
    title: "Sesi hitung",
    created: 1,
    updated: 2,
    agent: null,
    model: null,
    revert: null,
    directory: "/ws",
  };
  const historyPayload = [
    { id: "mu1", type: "user", text: "halo hitung", time: { created: 100 } },
    {
      id: "ma1",
      type: "assistant",
      content: [{ type: "text", text: "jawaban hitung" }],
    },
  ];

  async function settle(ms = 350) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });
  }

  it("buka sesi menembak tepat satu /api/diff", async () => {
    sessionsPayload = [ses1];
    messagesPayload = historyPayload;
    localStorage.setItem("dikstra.session", "ses_1");

    render(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <App themeMode="light" onToggleThemeMode={() => {}} />
      </Theme>,
    );

    expect(await screen.findByText("halo hitung")).toBeTruthy();
    await settle();
    console.log("DIFF_CALLS_ON_OPEN=" + diffCalls.length);
    expect(diffCalls).toHaveLength(1);

    // Run selesai (busy -> idle) dengan signature sesi/pesan/staged yang sama
    // tetap harus menyegarkan diff tepat satu kali — transisi settle adalah
    // pemicunya, bukan hanya perubahan isi.
    act(() => {
      latestEs().emit({ type: "session.execution.started", data: { sessionID: "ses_1" } });
    });
    act(() => {
      latestEs().emit({ type: "session.execution.succeeded", data: { sessionID: "ses_1" } });
    });
    await waitFor(() => expect(diffCalls.length).toBe(2));
    await settle();
    expect(diffCalls).toHaveLength(2);
  });

  it("dua pemicu reload pada tick yang sama menjadi satu gelombang /api/sessions", async () => {
    sessionsPayload = [ses1];
    messagesPayload = historyPayload;

    render(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <App themeMode="light" onToggleThemeMode={() => {}} />
      </Theme>,
    );

    await screen.findByLabelText("draft stub");
    await settle(150);
    sessionsCalls = [];

    // Pemicu 1: klik Chat baru. Pemicu 2: event daftar sesi — keduanya sinkron
    // sebelum fetch pertama resolves, jadi harus berbagi satu gelombang.
    fireEvent.click(screen.getByRole("button", { name: "Chat baru" }));
    latestEs().emit({ type: "session.created", data: { sessionID: "ses_2" } });
    await settle();

    console.log("SESSIONS_CALLS_ONE_WAVE=" + sessionsCalls.length + " urls=" + sessionsCalls.join(" | "));
    // Satu gelombang = aktif + arsip, bukan dua gelombang.
    expect(sessionsCalls).toHaveLength(2);
  });
});

describe("indikator sidebar sesi background (milestone 13)", () => {
  const sesA: SessionSummary = {
    id: "ses_a",
    title: "Sesi A",
    created: 1,
    updated: 2,
    agent: null,
    model: null,
    revert: null,
    directory: "/ws",
  };
  const sesB: SessionSummary = {
    id: "ses_b",
    title: "Sesi B",
    created: 1,
    updated: 2,
    agent: null,
    model: null,
    revert: null,
    directory: "/ws",
  };
  const historyPayload = [
    { id: "mu1", type: "user", text: "halo indikator", time: { created: 100 } },
    {
      id: "ma1",
      type: "assistant",
      content: [{ type: "text", text: "jawaban indikator" }],
    },
  ];

  function spinningIndicators(): Element[] {
    return Array.from(document.querySelectorAll('[aria-label="Sedang berjalan"]'));
  }

  async function renderWithActiveA() {
    sessionsPayload = [sesA, sesB];
    messagesPayload = historyPayload;
    localStorage.setItem("dikstra.session", "ses_a");
    render(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <App themeMode="light" onToggleThemeMode={() => {}} />
      </Theme>,
    );
    await screen.findAllByText("Sesi B");
    expect(await screen.findByText("halo indikator")).toBeTruthy();
  }

  it("spinner muncul untuk sesi background yang berjalan dan hilang saat settle, tanpa menyentuh sesi aktif", async () => {
    await renderWithActiveA();
    expect(spinningIndicators()).toHaveLength(0);

    // Run sesi B (background) mulai: spinner di baris B.
    act(() => {
      latestEs().emit({ type: "session.execution.started", data: { sessionID: "ses_b" } });
    });
    await waitFor(() => expect(spinningIndicators().length).toBeGreaterThan(0));

    // Run kedua berjalan bersamaan: sesi aktif A juga mulai.
    act(() => {
      latestEs().emit({ type: "session.execution.started", data: { sessionID: "ses_a" } });
    });
    await waitFor(() => expect(spinningIndicators().length).toBeGreaterThan(1));

    // B settle: spinner B hilang, spinner A tetap.
    act(() => {
      latestEs().emit({ type: "session.idle", data: { sessionID: "ses_b" } });
    });
    await waitFor(() => expect(spinningIndicators().length).toBe(1));

    act(() => {
      latestEs().emit({ type: "session.execution.succeeded", data: { sessionID: "ses_a" } });
    });
    await waitFor(() => expect(spinningIndicators()).toHaveLength(0));
  });

  it("badge izin menandai sesi background yang menunggu permission, bersih saat dibalas dan saat sesinya dibuka", async () => {
    await renderWithActiveA();

    act(() => {
      latestEs().emit({
        type: "permission.asked",
        data: { sessionID: "ses_b", id: "per_1", action: "shell", resources: ["*"] },
      });
    });
    expect(await screen.findByText("izin")).toBeTruthy();

    act(() => {
      latestEs().emit({
        type: "permission.replied",
        data: { sessionID: "ses_b", requestID: "per_1", reply: "once" },
      });
    });
    await waitFor(() => expect(screen.queryByText("izin")).toBeNull());

    // Minta izin lagi, lalu buka sesi B: kartunya kini di thread B sendiri,
    // badge sidebar dibersihkan oleh transisi ganti sesi.
    act(() => {
      latestEs().emit({
        type: "permission.asked",
        data: { sessionID: "ses_b", id: "per_2", action: "shell", resources: ["*"] },
      });
    });
    expect(await screen.findByText("izin")).toBeTruthy();
    fireEvent.click(screen.getAllByText("Sesi B")[0]!);
    await waitFor(() => expect(screen.queryByText("izin")).toBeNull());
  });

  it("muat awal memulihkan spinner dan badge izin sesi background dari server", async () => {
    activeBySession = { ses_b: true };
    permissionsBySession = { ses_b: [{ id: "per_9" }] };
    await renderWithActiveA();

    await waitFor(() => expect(spinningIndicators().length).toBeGreaterThan(0));
    expect(await screen.findByText("izin")).toBeTruthy();
  });
});
