// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { entriesFromHistory } from "./Thread.tsx";
import type { PermissionRequest, SessionMessage } from "./api.ts";

const messages: SessionMessage[] = [
  { id: "m1", type: "user", text: "halo", time: { created: 100 } },
  {
    id: "m2",
    type: "assistant",
    content: [
      { type: "reasoning", text: "berpikir", time: { created: 110, completed: 120 } },
      { type: "text", text: "jawaban" },
      {
        type: "tool",
        id: "c1",
        name: "shell",
        state: {
          status: "completed",
          input: { command: "echo hi" },
          content: "hi\n",
          additions: 2,
          deletions: 1,
        },
        time: { ran: 130, completed: 140 },
      },
      {
        type: "tool",
        id: "c2",
        name: "read",
        state: {
          status: "error",
          input: { filePath: "x.txt" },
          error: { message: "gagal baca" },
        },
      },
      { type: "reasoning", text: "   " },
      { type: "text", text: "lanjut" },
    ],
  },
  { id: "m3", type: "user", text: "pesan target staged", time: { created: 200 } },
  { id: "m4", type: "user", text: "setelah staged", time: { created: 210 } },
];

const permissions: PermissionRequest[] = [
  { id: "per1", action: "shell", resources: ["echo hi"], message: "izin?" },
];

describe("test runner", () => {
  it("berjalan", () => {
    expect(true).toBe(true);
  });
});

describe("entriesFromHistory", () => {
  it("memetakan user/assistant (text, reasoning, tool) dan permission pending", () => {
    const entries = entriesFromHistory(messages, permissions, null);
    expect(entries.map((e) => e.key)).toEqual([
      "msg:m1",
      "R:m2:0",
      "m2:0",
      "tool:c1",
      "tool:c2",
      "m2:1",
      "msg:m3",
      "msg:m4",
      "perm:per1",
    ]);

    const user = entries[0];
    expect(user).toMatchObject({ kind: "user", id: "m1", text: "halo", createdAt: 100, optimistic: false });

    const reasoning = entries[1];
    expect(reasoning).toMatchObject({ kind: "reasoning", text: "berpikir", streaming: false, startedAt: 110, endedAt: 120 });

    // Reasoning kosong dilewati: tidak ada entri R:m2:1.
    expect(entries.some((e) => e.key === "R:m2:1")).toBe(false);

    const toolOk = entries[3];
    expect(toolOk).toMatchObject({
      kind: "tool",
      name: "shell",
      status: "complete",
      output: "hi\n",
      startedAt: 130,
      endedAt: 140,
      additions: 2,
      deletions: 1,
    });

    const toolErr = entries[4];
    expect(toolErr.kind).toBe("tool");
    if (toolErr.kind === "tool") {
      expect(toolErr.status).toBe("error");
      expect(toolErr.errorText).toContain("gagal baca");
    }

    const perm = entries[entries.length - 1];
    expect(perm).toMatchObject({ kind: "permission", requestID: "per1", action: "shell" });
  });

  it("memotong riwayat tepat di pesan target staged (permission tetap ditambahkan)", () => {
    const entries = entriesFromHistory(messages, permissions, "m3");
    expect(entries.map((e) => e.key)).toEqual(["msg:m1", "R:m2:0", "m2:0", "tool:c1", "tool:c2", "m2:1", "perm:per1"]);
  });

  it("menghasilkan daftar kosong untuk riwayat kosong tanpa permission", () => {
    expect(entriesFromHistory([], [], null)).toEqual([]);
  });
});
