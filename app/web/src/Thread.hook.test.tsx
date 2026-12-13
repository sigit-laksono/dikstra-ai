// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useThread } from "./Thread.tsx";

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

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response;
}

const activeRequests: Array<{ sessionID: string; resolve: (r: Response) => void }> = [];
const messagesRequests: Array<{ sessionID: string; resolve: (r: Response) => void }> = [];
let messagesDeferred = false;
let messagesPayload: unknown[] = [];
let inboxPayload: unknown[] = [];

beforeEach(() => {
  FakeEventSource.instances = [];
  activeRequests.length = 0;
  messagesRequests.length = 0;
  messagesDeferred = false;
  messagesPayload = [];
  inboxPayload = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  const fetchMock = vi.fn(async (...args: unknown[]) => {
    const url = String(args[0]);
    if (url.startsWith("/api/messages")) {
      if (messagesDeferred) {
        const sessionID = new URLSearchParams(url.split("?")[1] ?? "").get("sessionID") ?? "";
        return new Promise<Response>((resolve) => {
          messagesRequests.push({ sessionID, resolve });
        });
      }
      return jsonResponse(messagesPayload);
    }
    if (url.startsWith("/api/permissions")) return jsonResponse([]);
    if (url.startsWith("/api/inbox")) return jsonResponse(inboxPayload);
    if (url.startsWith("/api/session/active")) {
      const sessionID = new URLSearchParams(url.split("?")[1] ?? "").get("sessionID") ?? "";
      return new Promise<Response>((resolve) => {
        activeRequests.push({ sessionID, resolve });
      });
    }
    return jsonResponse({});
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function latestEs(): FakeEventSource {
  const es = FakeEventSource.instances[FakeEventSource.instances.length - 1];
  if (!es) throw new Error("EventSource belum dibuat hook");
  return es;
}

describe("filter event sesi lain (milestone 9 task 1)", () => {
  it("di layar Chat baru event sesi lain tidak membocorkan busy maupun blok", async () => {
    const onBusyChange = vi.fn();
    const onSessionListEvent = vi.fn();
    const { result } = renderHook(
      ({ sid }: { sid: string | null }) =>
        useThread(sid, { onBusyChange, onSessionListEvent }),
      { initialProps: { sid: null as string | null } },
    );

    act(() => {
      latestEs().emit({ type: "session.execution.started", data: { sessionID: "ses_other" } });
    });
    expect(result.current.isBusy).toBe(false);
    expect(onBusyChange).not.toHaveBeenCalledWith(true);

    act(() => {
      latestEs().emit({
        type: "session.text.delta",
        data: { sessionID: "ses_other", assistantMessageID: "mx", ordinal: 0, delta: "bocor" },
      });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(result.current.entries).toEqual([]);

    // Event eksekusi sesi lain tetap diteruskan ke App untuk daftar sesi.
    act(() => {
      latestEs().emit({ type: "session.idle", data: { sessionID: "ses_other" } });
    });
    expect(onSessionListEvent).toHaveBeenCalledWith("session.idle", "ses_other");
    expect(result.current.isBusy).toBe(false);
  });

  it("permission dan status sesi lain diteruskan ke App tanpa menyentuh sesi aktif (milestone 13)", async () => {
    const onBusyChange = vi.fn();
    const onSessionListEvent = vi.fn();
    const { result } = renderHook(
      ({ sid }: { sid: string | null }) =>
        useThread(sid, { onBusyChange, onSessionListEvent }),
      { initialProps: { sid: "ses_1" as string | null } },
    );
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

    act(() => {
      latestEs().emit({
        type: "permission.asked",
        data: { sessionID: "ses_other", id: "per_1", action: "shell", resources: ["*"] },
      });
    });
    expect(onSessionListEvent).toHaveBeenCalledWith("permission.asked", "ses_other");
    expect(result.current.entries.some((e) => e.kind === "permission")).toBe(false);
    expect(result.current.isBusy).toBe(false);

    act(() => {
      latestEs().emit({
        type: "session.status",
        data: { sessionID: "ses_other", status: { type: "busy" } },
      });
    });
    expect(onSessionListEvent).toHaveBeenCalledWith("session.status", "ses_other", "busy");
    expect(result.current.isBusy).toBe(false);

    act(() => {
      latestEs().emit({
        type: "permission.replied",
        data: { sessionID: "ses_other", requestID: "per_1", reply: "once" },
      });
    });
    expect(onSessionListEvent).toHaveBeenCalledWith("permission.replied", "ses_other");
  });

  it("event sesi aktif tetap diterapkan, event sesi lain dibuang saat sesi aktif tampil", async () => {
    const onSessionListEvent = vi.fn();
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) =>
        useThread(sid, { onSessionListEvent }),
      { initialProps: { sid: null as string | null } },
    );

    rerender({ sid: "ses_1" });
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

    act(() => {
      latestEs().emit({ type: "session.execution.started", data: { sessionID: "ses_1" } });
    });
    expect(result.current.isBusy).toBe(true);

    act(() => {
      latestEs().emit({
        type: "session.text.delta",
        data: { sessionID: "ses_1", assistantMessageID: "m1", ordinal: 0, delta: "hidup" },
      });
    });
    await waitFor(() =>
      expect(
        result.current.entries.some((e) => e.kind === "text" && e.text.includes("hidup")),
      ).toBe(true),
    );

    act(() => {
      latestEs().emit({
        type: "session.text.delta",
        data: { sessionID: "ses_other", assistantMessageID: "m9", ordinal: 0, delta: "bocor" },
      });
      latestEs().emit({ type: "session.execution.succeeded", data: { sessionID: "ses_other" } });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(result.current.entries.some((e) => e.kind === "text" && e.text.includes("bocor"))).toBe(false);
    // Selesai di sesi lain tidak mematikan busy sesi aktif.
    expect(result.current.isBusy).toBe(true);

    act(() => {
      latestEs().emit({ type: "session.execution.succeeded", data: { sessionID: "ses_1" } });
    });
    expect(result.current.isBusy).toBe(false);
  });
});

describe("error run live vs riwayat (milestone 11 task 1)", () => {
  const failedHistory = [
    { id: "mu1", type: "user", text: "halo", time: { created: 100 } },
    {
      id: "ma1",
      type: "assistant",
      content: [{ type: "text", text: "jawaban sebelum gagal" }],
      error: { message: "provider tumbang" },
    },
  ];

  function errorEntries(result: { current: ReturnType<typeof useThread> }) {
    return result.current.entries.filter((e) => e.kind === "error");
  }

  it("live: execution.failed setelah teks memakai key error:<assistantID>, reload tetap satu entry", async () => {
    messagesPayload = [];
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );
    rerender({ sid: "ses_1" });
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

    const es = latestEs();
    act(() => {
      es.emit({ type: "session.execution.started", data: { sessionID: "ses_1" } });
      es.emit({
        type: "session.text.delta",
        data: { sessionID: "ses_1", assistantMessageID: "ma1", ordinal: 0, delta: "jawaban sebelum gagal" },
      });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    act(() => {
      es.emit({
        type: "session.execution.failed",
        data: { sessionID: "ses_1", error: { message: "provider tumbang" } },
      });
    });
    await waitFor(() => expect(errorEntries(result)).toHaveLength(1));
    expect(errorEntries(result)[0]).toMatchObject({ key: "error:ma1" });
    expect(result.current.isBusy).toBe(false);

    // Reload lewat reconnect: snapshot riwayat menggantikan entry live dengan
    // entry berkunci sama — tetap tepat satu error di posisi yang sama.
    messagesPayload = failedHistory;
    act(() => {
      es.onerror?.(new Event("error"));
    });
    act(() => {
      es.onopen?.(new Event("open"));
    });
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(errorEntries(result)).toHaveLength(1);
    expect(errorEntries(result)[0]).toMatchObject({ key: "error:ma1" });
    const keys = result.current.entries.map((e) => e.key);
    expect(keys.indexOf("error:ma1")).toBe(keys.indexOf("ma1:0") + 1);
  });

  it("replay: failed yang ditahan selama muat tidak menggandakan error dari snapshot", async () => {
    messagesDeferred = true;
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );
    rerender({ sid: "ses_1" });
    await waitFor(() => expect(messagesRequests.length).toBe(1));

    const es = latestEs();
    act(() => {
      es.emit({
        type: "session.text.delta",
        data: { sessionID: "ses_1", assistantMessageID: "ma1", ordinal: 0, delta: " LIVE" },
      });
      es.emit({
        type: "session.execution.failed",
        data: { sessionID: "ses_1", error: { message: "provider tumbang" } },
      });
    });
    await act(async () => {
      messagesRequests[0]?.resolve(jsonResponse(failedHistory));
      await new Promise((r) => setTimeout(r, 10));
    });

    // Percobaan pertama kotor -> kedua bersih, baru snapshot + replay diterapkan.
    await waitFor(() => expect(messagesRequests.length).toBe(2));
    await act(async () => {
      messagesRequests[1]?.resolve(jsonResponse(failedHistory));
      await new Promise((r) => setTimeout(r, 10));
    });
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(errorEntries(result)).toHaveLength(1);
    expect(errorEntries(result)[0]).toMatchObject({ key: "error:ma1" });
  });

  it("fallback: failed sebelum part pertama tetap tampil sekali (guard teks identik)", async () => {
    messagesPayload = [];
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );
    rerender({ sid: "ses_1" });
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

    const es = latestEs();
    act(() => {
      es.emit({
        type: "session.execution.failed",
        data: { sessionID: "ses_1", error: { message: "langsung gagal" } },
      });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(errorEntries(result)).toHaveLength(1);
    expect(errorEntries(result)[0]?.key).toMatch(/^error:\d+:ses_1$/);

    // Event identik kedua tidak menggandakan entry fallback.
    act(() => {
      es.emit({
        type: "session.execution.failed",
        data: { sessionID: "ses_1", error: { message: "langsung gagal" } },
      });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(errorEntries(result)).toHaveLength(1);
  });
});

describe("status retry provider sesaat (milestone 11 task 2)", () => {
  async function renderActiveSes1() {
    messagesPayload = [];
    const hook = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );
    hook.rerender({ sid: "ses_1" });
    await waitFor(() => expect(hook.result.current.isLoadingHistory).toBe(false));
    return hook;
  }

  function emitRetryScheduled(es: FakeEventSource, attempt: number, message: string) {
    act(() => {
      es.emit({
        type: "session.retry.scheduled",
        data: {
          sessionID: "ses_1",
          assistantMessageID: "ma1",
          attempt,
          at: 123,
          error: { message, status: 429 },
        },
      });
    });
  }

  it("session.retry.scheduled tampil sebagai status sesaat dan bersih oleh event teks/tool/terminal", async () => {
    const { result } = await renderActiveSes1();
    const es = latestEs();
    act(() => {
      es.emit({ type: "session.execution.started", data: { sessionID: "ses_1" } });
    });
    expect(result.current.retryStatus).toBeNull();

    // Bentuk terbukti dari situs emisi runner retry @opencode/core.
    emitRetryScheduled(es, 2, "Rate limit");
    expect(result.current.retryStatus?.attempt).toBe(2);
    expect(result.current.retryStatus?.message).toContain("Rate limit");
    // Run sedang menunggu retry: tetap busy (Stop/picker tetap relevan).
    expect(result.current.isBusy).toBe(true);
    // Status sesaat, bukan entry permanen di daftar pesan.
    expect(result.current.entries.some((e) => e.kind === "error")).toBe(false);

    // Event teks berikutnya membersihkan.
    act(() => {
      es.emit({
        type: "session.text.delta",
        data: { sessionID: "ses_1", assistantMessageID: "ma1", ordinal: 0, delta: "lanjut" },
      });
    });
    await waitFor(() => expect(result.current.retryStatus).toBeNull());

    // Event tool berikutnya juga membersihkan.
    emitRetryScheduled(es, 3, "Overloaded");
    expect(result.current.retryStatus?.attempt).toBe(3);
    act(() => {
      es.emit({
        type: "session.tool.input.started",
        data: { sessionID: "ses_1", id: "c1", name: "shell" },
      });
    });
    await waitFor(() => expect(result.current.retryStatus).toBeNull());

    // Event terminal membersihkan.
    emitRetryScheduled(es, 4, "Overloaded");
    expect(result.current.retryStatus?.attempt).toBe(4);
    act(() => {
      es.emit({ type: "session.execution.succeeded", data: { sessionID: "ses_1" } });
    });
    expect(result.current.retryStatus).toBeNull();
    expect(result.current.isBusy).toBe(false);
  });

  it("varian session.status retry (defensif) tampil dan bersih oleh status busy/idle", async () => {
    const { result } = await renderActiveSes1();
    const es = latestEs();
    act(() => {
      es.emit({ type: "session.execution.started", data: { sessionID: "ses_1" } });
      es.emit({
        type: "session.status",
        data: {
          sessionID: "ses_1",
          status: { type: "retry", attempt: 1, message: "Model sibuk", next: 999 },
        },
      });
    });
    expect(result.current.retryStatus).toEqual({ attempt: 1, message: "Model sibuk" });
    expect(result.current.isBusy).toBe(true);

    act(() => {
      es.emit({
        type: "session.status",
        data: { sessionID: "ses_1", status: { type: "busy" } },
      });
    });
    expect(result.current.retryStatus).toBeNull();

    act(() => {
      es.emit({
        type: "session.status",
        data: {
          sessionID: "ses_1",
          status: { type: "retry", attempt: 1, message: "Model sibuk", next: 999 },
        },
      });
    });
    expect(result.current.retryStatus?.attempt).toBe(1);
    act(() => {
      es.emit({ type: "session.idle", data: { sessionID: "ses_1" } });
    });
    expect(result.current.retryStatus).toBeNull();
    expect(result.current.isBusy).toBe(false);
  });

  it("retry sesi lain tidak bocor ke sesi aktif, dan ganti sesi membersihkannya", async () => {
    const { result, rerender } = await renderActiveSes1();
    const es = latestEs();
    act(() => {
      es.emit({
        type: "session.retry.scheduled",
        data: {
          sessionID: "ses_other",
          assistantMessageID: "mx",
          attempt: 1,
          at: 1,
          error: { message: "bocor" },
        },
      });
      es.emit({
        type: "session.status",
        data: {
          sessionID: "ses_other",
          status: { type: "retry", attempt: 1, message: "bocor", next: 1 },
        },
      });
    });
    expect(result.current.retryStatus).toBeNull();

    emitRetryScheduled(es, 1, "Rate limit");
    expect(result.current.retryStatus?.attempt).toBe(1);

    rerender({ sid: "ses_2" });
    expect(result.current.retryStatus).toBeNull();
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
    expect(result.current.retryStatus).toBeNull();
  });
});

describe("busy restore dari server (milestone 9 task 2)", () => {
  it("hasil pemeriksaan sesi lama yang datang belakangan tidak menimpa sesi baru", async () => {
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );

    rerender({ sid: "ses_1" });
    await waitFor(() => expect(activeRequests.length).toBeGreaterThanOrEqual(1));
    expect(activeRequests[0]?.sessionID).toBe("ses_1");

    rerender({ sid: "ses_2" });
    await waitFor(() => expect(activeRequests.length).toBeGreaterThanOrEqual(2));
    expect(activeRequests[1]?.sessionID).toBe("ses_2");

    // Sesi baru (ses_2) sedang berjalan: hasilnya datang duluan.
    await act(async () => {
      activeRequests[1]?.resolve(jsonResponse({ active: true }));
      await new Promise((r) => setTimeout(r, 30));
    });
    await waitFor(() => expect(result.current.isBusy).toBe(true));

    // Hasil basi milik ses_1 (idle) datang belakangan: harus dibuang guard seq/sesi.
    await act(async () => {
      activeRequests[0]?.resolve(jsonResponse({ active: false }));
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(result.current.isBusy).toBe(true);
  });
});

describe("reloadHistory snapshot (milestone 9 task 3)", () => {
  const historyPayload = [
    { id: "mu1", type: "user", text: "halo server", time: { created: 100 } },
    {
      id: "ma1",
      type: "assistant",
      content: [{ type: "text", text: "jawaban server" }],
    },
  ];

  function emitDelta(es: FakeEventSource, sid: string, delta: string) {
    act(() => {
      es.emit({
        type: "session.text.delta",
        data: { sessionID: sid, assistantMessageID: "ma1", ordinal: 0, delta },
      });
    });
  }

  async function resolveMessages(index: number, payload: unknown[]) {
    await act(async () => {
      messagesRequests[index]?.resolve(jsonResponse(payload));
      await new Promise((r) => setTimeout(r, 10));
    });
  }

  it("(a) event banjir selama fetch: percobaan habis tetap menerapkan snapshot terakhir", async () => {
    messagesDeferred = true;
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );
    rerender({ sid: "ses_flood" });

    // Setiap percobaan dibuat kotor oleh satu delta yang ditahan selama fetch.
    for (let attempt = 0; attempt < 4; attempt++) {
      await waitFor(() => expect(messagesRequests.length).toBe(attempt + 1));
      emitDelta(latestEs(), "ses_flood", " LIVE");
      await resolveMessages(attempt, historyPayload);
    }

    await waitFor(() =>
      expect(
        result.current.entries.some((e) => e.kind === "text" && e.text === "jawaban server"),
      ).toBe(true),
    );
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
    // Tepat 4 percobaan fetch, snapshot diterapkan sekali, tanpa kunci dobel.
    expect(messagesRequests).toHaveLength(4);
    const keys = result.current.entries.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.filter((k) => k === "msg:mu1")).toHaveLength(1);
    expect(keys.filter((k) => k === "ma1:0")).toHaveLength(1);
  });

  it("(b) membuka sesi yang sedang streaming: bubble user + teks live benar tanpa dobel", async () => {
    messagesDeferred = true;
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );
    rerender({ sid: "ses_stream" });

    await waitFor(() => expect(messagesRequests.length).toBe(1));
    emitDelta(latestEs(), "ses_stream", " LIVE");
    await resolveMessages(0, historyPayload);

    // Percobaan pertama kotor -> percobaan kedua bersih, baru diterapkan.
    await waitFor(() => expect(messagesRequests.length).toBe(2));
    await resolveMessages(1, historyPayload);

    await waitFor(() =>
      expect(
        result.current.entries.some((e) => e.kind === "text" && e.text === "jawaban server"),
      ).toBe(true),
    );
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
    const keys = result.current.entries.map((e) => e.key);
    expect(keys.filter((k) => k === "msg:mu1")).toHaveLength(1);
    expect(keys.filter((k) => k === "ma1:0")).toHaveLength(1);
  });

  it("(c) reconnect SSE di tengah run memuat ulang riwayat sampai menyusul", async () => {
    messagesPayload = [
      { id: "mu1", type: "user", text: "halo", time: { created: 100 } },
      { id: "ma1", type: "assistant", content: [{ type: "text", text: "teks lama" }] },
    ];
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );
    rerender({ sid: "ses_1" });
    await waitFor(() =>
      expect(result.current.entries.some((e) => e.kind === "text" && e.text === "teks lama")).toBe(true),
    );
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

    messagesDeferred = true;
    const es = latestEs();
    act(() => {
      es.onerror?.(new Event("error"));
    });
    expect(result.current.isConnected).toBe(false);
    act(() => {
      es.onopen?.(new Event("open"));
    });
    await waitFor(() => expect(messagesRequests.length).toBeGreaterThanOrEqual(1));

    await resolveMessages(0, [
      { id: "mu1", type: "user", text: "halo", time: { created: 100 } },
      { id: "ma1", type: "assistant", content: [{ type: "text", text: "teks lama" }] },
      { id: "ma2", type: "assistant", content: [{ type: "text", text: "menyusul setelah reconnect" }] },
    ]);
    await waitFor(() =>
      expect(
        result.current.entries.some(
          (e) => e.kind === "text" && e.text === "menyusul setelah reconnect",
        ),
      ).toBe(true),
    );
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
  });

  it("(d) inbox.delivered: chip hilang DAN bubble user muncul dari riwayat", async () => {
    inboxPayload = [{ id: "inq1", type: "user", payload: { text: "pesan antrean" } }];
    messagesPayload = [];
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );
    rerender({ sid: "ses_1" });
    await waitFor(() => expect(result.current.inboxItems).toHaveLength(1));
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

    inboxPayload = [];
    messagesDeferred = true;
    act(() => {
      latestEs().emit({
        type: "session.inbox.delivered",
        data: { sessionID: "ses_1", inboxID: "inq1" },
      });
    });
    expect(result.current.inboxItems).toHaveLength(0);

    await waitFor(() => expect(messagesRequests.length).toBeGreaterThanOrEqual(1));
    await resolveMessages(0, [
      { id: "mu9", type: "user", text: "pesan antrean", time: { created: 300 } },
      { id: "ma9", type: "assistant", content: [{ type: "text", text: "siap" }] },
    ]);
    await waitFor(() =>
      expect(
        result.current.entries.some((e) => e.kind === "user" && e.text === "pesan antrean"),
      ).toBe(true),
    );
    expect(result.current.inboxItems).toHaveLength(0);
  });

  it("single-flight + trailing: tiga delivered beruntun selama satu reload menjadi tepat satu rerun", async () => {
    messagesDeferred = true;
    const { result, rerender } = renderHook(
      ({ sid }: { sid: string | null }) => useThread(sid, {}),
      { initialProps: { sid: null as string | null } },
    );
    rerender({ sid: "ses_1" });
    await waitFor(() => expect(messagesRequests.length).toBe(1));

    act(() => {
      for (const inboxID of ["inq1", "inq2", "inq3"]) {
        latestEs().emit({
          type: "session.inbox.delivered",
          data: { sessionID: "ses_1", inboxID },
        });
      }
    });
    // Tidak ada fetch paralel baru: yang berjalan tetap satu.
    expect(messagesRequests).toHaveLength(1);

    await resolveMessages(0, historyPayload);
    // Trailing berjalan tepat sekali setelah muat pertama selesai.
    await waitFor(() => expect(messagesRequests.length).toBe(2));
    await resolveMessages(1, historyPayload);

    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
    expect(messagesRequests).toHaveLength(2);
  });
});
