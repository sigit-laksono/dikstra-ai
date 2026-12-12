// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useThread } from "./Thread.tsx";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  constructor(public url: string) {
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

beforeEach(() => {
  FakeEventSource.instances = [];
  activeRequests.length = 0;
  vi.stubGlobal("EventSource", FakeEventSource);
  const fetchMock = vi.fn(async (...args: unknown[]) => {
    const url = String(args[0]);
    if (url.startsWith("/api/messages")) return jsonResponse([]);
    if (url.startsWith("/api/permissions")) return jsonResponse([]);
    if (url.startsWith("/api/inbox")) return jsonResponse([]);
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
