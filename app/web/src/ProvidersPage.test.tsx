// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Theme } from "@astryxdesign/core/theme";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProvidersPage from "./ProvidersPage.tsx";
import { themes, defaultThemeSlug } from "./astryx-themes.ts";

const mocks = vi.hoisted(() => ({
  fetchConnectedProviders: vi.fn(),
  fetchProviderCatalog: vi.fn(),
  connectProviderKey: vi.fn(),
  activateCredential: vi.fn(),
  removeCredential: vi.fn(),
}));

vi.mock("./api.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api.ts")>();
  return {
    ...actual,
    fetchConnectedProviders: mocks.fetchConnectedProviders,
    fetchProviderCatalog: mocks.fetchProviderCatalog,
    connectProviderKey: mocks.connectProviderKey,
    activateCredential: mocks.activateCredential,
    removeCredential: mocks.removeCredential,
  };
});

const CONNECTED = [
  {
    id: "openai",
    name: "OpenAI",
    connections: [
      { type: "credential", id: "cred-oa", label: "OAuth", method: "oauth", status: null, message: null, active: true },
    ],
  },
  {
    id: "9router",
    name: "9Router (Dikstra)",
    connections: [{ type: "env", name: "NINE_ROUTER_API_KEY", status: null, message: null }],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    connections: [
      { type: "credential", id: "cred-an1", label: "Key lama", method: "key", status: null, message: null, active: false },
      { type: "credential", id: "cred-an2", label: "Key utama", method: "key", status: null, message: null, active: true },
    ],
  },
];

const CATALOG = [
  {
    id: "mistral",
    name: "Mistral",
    methods: [
      { type: "key", form: [{ key: "region", title: "Region", type: "string" }] },
    ],
  },
  {
    id: "github-copilot",
    name: "GitHub Copilot",
    methods: [{ type: "oauth", id: "device", label: "Login with GitHub Copilot" }],
  },
];

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.fetchConnectedProviders.mockResolvedValue(CONNECTED);
  mocks.fetchProviderCatalog.mockResolvedValue(CATALOG);
  mocks.connectProviderKey.mockResolvedValue({});
  mocks.activateCredential.mockResolvedValue({});
  mocks.removeCredential.mockResolvedValue({});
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
      <ProvidersPage />
    </Theme>,
  );
}

describe("halaman Providers (milestone 18, ADR-018)", () => {
  it("provider terhubung tampil per-connection dengan status SDK", async () => {
    renderPage();

    expect(await screen.findByText("OpenAI")).toBeTruthy();
    expect(screen.getAllByText("Account").length).toBeGreaterThan(0);
    expect(screen.getByText("9Router (Dikstra)")).toBeTruthy();
    expect(screen.getByText("Environment")).toBeTruthy();
    expect(screen.getByText(/Terhubung dari variabel environment/)).toBeTruthy();
    expect(screen.getByText(/NINE_ROUTER_API_KEY/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /aktifkan/i })).toBeTruthy();
  });

  it("connect API key mengirim key + answer dari form method SDK", async () => {
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /^hubungkan$/i }));
    fireEvent.change(await screen.findByPlaceholderText("Tempel API key"), {
      target: { value: "sk-test-123" },
    });
    fireEvent.change(screen.getByLabelText(/region/i), { target: { value: "eu" } });

    const submit = (await screen.findAllByRole("button", { name: /^hubungkan$/i })).at(-1)!;
    fireEvent.click(submit);

    await waitFor(() =>
      expect(mocks.connectProviderKey).toHaveBeenCalledWith("mistral", "sk-test-123", {
        region: "eu",
      }),
    );
  });

  it("provider tanpa method key tidak punya tombol connect", async () => {
    renderPage();

    expect(await screen.findByText("GitHub Copilot")).toBeTruthy();
    expect(screen.getByText(/OAuth — menyusul/)).toBeTruthy();
  });

  it("aktifkan credential non-aktif memanggil API", async () => {
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /aktifkan/i }));

    await waitFor(() => expect(mocks.activateCredential).toHaveBeenCalledWith("cred-an1"));
  });

  it("putuskan credential dua langkah memanggil removeCredential", async () => {
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /putuskan key lama/i }));
    fireEvent.click(await screen.findByRole("button", { name: /yakin putuskan/i }));

    await waitFor(() => expect(mocks.removeCredential).toHaveBeenCalledWith("cred-an1"));
  });

  it("error connect tampil sebagai Banner, bukan diam", async () => {
    mocks.connectProviderKey.mockRejectedValue(new Error("kunci ditolak provider"));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /^hubungkan$/i }));
    fireEvent.change(await screen.findByPlaceholderText("Tempel API key"), {
      target: { value: "sk-salah" },
    });
    const submit = (await screen.findAllByRole("button", { name: /^hubungkan$/i })).at(-1)!;
    fireEvent.click(submit);

    expect(await screen.findByText(/kunci ditolak provider/)).toBeTruthy();
  });
});
