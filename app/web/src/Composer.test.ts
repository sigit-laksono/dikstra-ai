// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { collectMentions } from "./Composer.tsx";

describe("collectMentions (milestone 10 task 2)", () => {
  it("mengikuti urutan teks, bukan urutan dipilih: pilih @b lalu sisip @a di depan", () => {
    const text = "halo @a-depan.txt dan @b-belakang.txt!";
    // Urutan dipilih: b dulu, a belakangan (Set insertion order seperti mentionPaths).
    const result = collectMentions(text, ["b-belakang.txt", "a-depan.txt"]);
    expect(result.map((m) => m.path)).toEqual(["a-depan.txt", "b-belakang.txt"]);
    for (const m of result) {
      expect(text.slice(m.start, m.end)).toBe(m.text);
      expect(m.text).toBe(`@${m.path}`);
    }
    expect(result[0]).toMatchObject({ start: 5, end: 5 + "@a-depan.txt".length });
  });

  it("mention yang sudah terhapus dari teks dilewati", () => {
    const text = "hanya @ada.txt di sini";
    const result = collectMentions(text, ["hilang.txt", "ada.txt"]);
    expect(result).toHaveLength(1);
    expect(result[0]?.path).toBe("ada.txt");
  });

  it("path sama dua kali di teks menghasilkan satu mention (kemunculan pertama)", () => {
    const text = "@satu.txt lalu @satu.txt lagi";
    const result = collectMentions(text, ["satu.txt"]);
    expect(result).toHaveLength(1);
    expect(result[0]?.start).toBe(0);
  });

  it("path sama di daftar dua kali tetap satu mention", () => {
    const result = collectMentions("isi @satu.txt", ["satu.txt", "satu.txt"]);
    expect(result).toHaveLength(1);
  });

  it("span tumpang-tindih diklaim satu: mention lebih panjang menang pada indeks sama", () => {
    const result = collectMentions("lihat @a/b.txt sekarang", ["a", "a/b.txt"]);
    expect(result).toHaveLength(1);
    expect(result[0]?.path).toBe("a/b.txt");
    expect(result[0]).toMatchObject({ start: 6, end: 6 + "@a/b.txt".length });
  });

  it("tanpa path yang cocok menghasilkan daftar kosong", () => {
    expect(collectMentions("teks biasa", ["x.txt"])).toEqual([]);
    expect(collectMentions("teks @x.txt", [])).toEqual([]);
  });
});
