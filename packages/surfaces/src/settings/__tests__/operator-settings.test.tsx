import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testSearchProvider } from "../../shell/settings-api";
import type { PublicLibertySettings, SearchSettings, SettingsUpdatePatch } from "../../shell/settings-api";
import { AiBrainTab } from "../ai-brain-tab";
import { SearchSettingsSection } from "../search-settings";
import { WorkspaceTab } from "../workspace-tab";

const seen = vi.hoisted(() => ({
  buttons: [] as { readonly label: string; readonly disabled?: boolean; readonly onClick?: () => void }[],
  switches: new Map<string, { readonly checked: boolean; readonly disabled?: boolean; readonly toggle: (next: boolean) => void }>(),
  inputs: new Map<string, { readonly value: string; readonly onChange: (val: string) => void }>(),
  toastMessages: [] as string[],
}));

vi.mock(import("@liberty/ds"), async (original) => {
  const ds = await original();
  const labelOf = (node: ReactNode): string => {
    if (typeof node === "string") return node;
    if (typeof node === "number") return String(node);
    return Array.isArray(node) ? node.map(labelOf).join("") : "";
  };
  return {
    ...ds,
    Button: (props: Parameters<typeof ds.Button>[0]) => {
      const text = props["aria-label"] ?? labelOf(props.children);
      seen.buttons.push({ label: text, disabled: props.disabled, onClick: props.onClick as (() => void) | undefined });
      return <ds.Button {...props} />;
    },
    Switch: (props: Parameters<typeof ds.Switch>[0]) => {
      seen.switches.set(props.label, {
        checked: props.checked === true,
        disabled: props.disabled === true,
        toggle: (next) => props.onCheckedChange?.(next),
      });
      return <ds.Switch {...props} />;
    },
    Field: (props: Parameters<typeof ds.Field>[0]) => {
      seen.inputs.set(props.label, {
        value: String(props.value ?? ""),
        onChange: (val) => props.onChange?.({ target: { value: val } } as never),
      });
      return <ds.Field {...props} />;
    },
    toast: (msg: string) => seen.toastMessages.push(msg),
  };
});

vi.mock(import("../../shell/context"), async (original) => ({
  ...(await original()),
  useShell: () =>
    ({
      sceneryFor: () => "natural-morning",
      setScenery: vi.fn(),
      sidebarCollapsed: false,
      setSidebarCollapsed: vi.fn(),
      drawer: false,
      setDrawer: vi.fn(),
      drawerWidth: 400,
      setDrawerWidth: vi.fn(),
    }) as never,
}));

vi.mock(import("../../shell/push"), async (original) => ({
  ...(await original()),
  usePushNotifications: () => ({
    status: "off",
    busy: false,
    enable: vi.fn(async () => undefined),
    disable: vi.fn(async () => undefined),
    test: vi.fn(async () => ({ sent: 1 })),
  }),
}));

vi.mock(import("../../shell/system"), async (original) => ({
  ...(await original()),
  useSystemStatus: () => ({ lockdown: { guardConnected: false, enforcing: false } }) as never,
}));

function makeSettings(search: Partial<SearchSettings> = {}, showSensitivePreviews = false): PublicLibertySettings {
  return {
    notifications: { showSensitivePreviews },
    search: {
      searxngUrl: "",
      tavilyApiKey: "",
      serperApiKey: "",
      braveApiKey: "",
      overpassUrl: "",
      ...search,
    },
    ai: {
      provider: "auto",
      agyAcp: { enabled: true, geminiDir: ".liberty-acp", model: "gemini-4-neon", thoughtLevel: "medium" },
      anthropic: { model: "claude-sonnet-4-20250514", hasApiKey: false, apiKeyPreview: "" },
      gemini: { model: "gemini-2.5-pro", hasApiKey: false, apiKeyPreview: "" },
      openaiCompatible: { url: "", model: "", hasApiKey: false, apiKeyPreview: "" },
    },
    persona: {
      preset: "cofounder",
      tone: "",
      rules: "",
      userProfile: "",
      roomInstructions: { today: "", space: "", learn: "", inbox: "", lockdown: "" },
    },
    environment: {
      agyInstalled: false,
      agyBin: null,
      agyAuthReady: false,
      activeBackends: ["local companion"],
    },
  };
}

beforeEach(() => {
  seen.buttons.length = 0;
  seen.switches.clear();
  seen.inputs.clear();
  seen.toastMessages.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Settings Web Search Providers", () => {
  it("renders all 5 providers in failover order with masked keys and calls clear with null and live test probe", async () => {
    const base = makeSettings({ searxngUrl: "http://127.0.0.1:8080", tavilyApiKey: "••••4321" });
    const update = vi.fn(async (_patch: SettingsUpdatePatch) => makeSettings());
    const testProvider = vi.fn(async (provider) => ({ provider, ok: true, hitCount: 3, latencyMs: 42, message: "Search responded" }));

    const html = renderToStaticMarkup(<SearchSettingsSection settings={base} saving={false} update={update} testProvider={testProvider} />);

    // Priority order check: SearXNG -> Tavily -> Serper -> Brave Search -> OpenStreetMap (Overpass)
    const positions = ["SearXNG", "Tavily", "Serper", "Brave Search", "OpenStreetMap (Overpass)"].map((name) => html.indexOf(name));
    expect(positions.every((pos) => pos >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(html).toContain("Saved ••••4321");
    expect(html).toContain("Failover order: SearXNG → Tavily → Serper → Brave");

    // Clear buttons appear for saved searxngUrl and tavilyApiKey only (not serper/brave/overpass).
    const clearButtons = seen.buttons.filter((b) => b.label === "Clear");
    expect(clearButtons).toHaveLength(2);
    clearButtons[1]?.onClick?.();
    await vi.waitFor(() => {
      expect(update).toHaveBeenCalledWith({ search: { tavilyApiKey: null } });
    });

    // Test button order matches provider order: click Tavily (index 1) and OpenStreetMap (index 4).
    const testButtons = seen.buttons.filter((b) => b.label === "Test");
    expect(testButtons).toHaveLength(5);
    expect(testButtons[0]?.disabled).toBeFalsy(); // SearXNG configured
    expect(testButtons[1]?.disabled).toBeFalsy(); // Tavily configured
    expect(testButtons[2]?.disabled).toBe(true); // Serper unconfigured
    expect(testButtons[3]?.disabled).toBe(true); // Brave unconfigured
    expect(testButtons[4]?.disabled).toBeFalsy(); // OpenStreetMap works without custom URL

    testButtons[1]?.onClick?.();
    testButtons[4]?.onClick?.();
    await vi.waitFor(() => {
      expect(testProvider).toHaveBeenCalledWith("tavily");
      expect(testProvider).toHaveBeenCalledWith("openstreetmap");
    });
  });

  it("posts testSearchProvider to /api/v1/research/search/test with JSON provider", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ provider: "brave", ok: true, hitCount: 2, latencyMs: 19, message: "Search responded" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    const res = await testSearchProvider("brave");
    expect(res).toMatchObject({ provider: "brave", ok: true, hitCount: 2 });
    expect(calls[0]?.url).toBe("/api/v1/research/search/test");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ provider: "brave" });
  });
});

describe("Settings Lock-Screen Notification Previews", () => {
  it("renders Show previews on lock screen switch off by default and persists notifications.showSensitivePreviews", async () => {
    const update = vi.fn(async (_patch: SettingsUpdatePatch) => makeSettings({}, true));
    const html = renderToStaticMarkup(<WorkspaceTab settings={makeSettings({}, false)} saving={false} update={update} />);

    expect(html).toContain("Lock-screen previews");
    expect(html).toContain("Show previews on lock screen");

    const previewSwitch = seen.switches.get("Show previews on lock screen");
    expect(previewSwitch?.checked).toBe(false);
    expect(previewSwitch?.disabled).toBeFalsy();

    previewSwitch?.toggle(true);
    await vi.waitFor(() => {
      expect(update).toHaveBeenCalledWith({ notifications: { showSensitivePreviews: true } });
    });
  });

  it("disables the lock-screen previews switch when server settings are unavailable", () => {
    renderToStaticMarkup(<WorkspaceTab settings={null} saving={false} />);
    const previewSwitch = seen.switches.get("Show previews on lock screen");
    expect(previewSwitch?.checked).toBe(false);
    expect(previewSwitch?.disabled).toBe(true);
  });
});

describe("Settings Fast Reflex Router (SystemOne)", () => {
  it("renders SystemOne provider options and Jev endpoint fields when jev is selected", () => {
    const base = makeSettings();
    const withJev: PublicLibertySettings = {
      ...base,
      ai: {
        ...base.ai,
        systemOne: {
          provider: "jev",
          jevUrl: "http://127.0.0.1:8088",
          jevModel: "typesafe/jev-nano",
          timeoutMs: 2500,
          hasApiKey: true,
          apiKeyPreview: "••••9999",
        },
      },
    };
    const update = vi.fn(async (_patch: SettingsUpdatePatch) => withJev);
    const html = renderToStaticMarkup(<AiBrainTab settings={withJev} saving={false} update={update} />);
    expect(html).toContain("Fast reflex router");
    expect(html).toContain("Built-in");
    expect(html).toContain("Fast model");
    expect(html).toContain("Jev endpoint");
    expect(html).toContain("http://127.0.0.1:8088");
    expect(html).toContain("typesafe/jev-nano");
    expect(html).toContain("Saved ••••9999");
  });
});
