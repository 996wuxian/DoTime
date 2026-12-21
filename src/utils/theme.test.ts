import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  THEME_STORAGE_KEY,
  applyTheme,
  loadTheme,
  saveTheme,
  toggleTheme,
} from "./theme";

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function createFakeDocument() {
  const props = new Map<string, string>();
  const attrs = new Map<string, string>();
  return {
    documentElement: {
      setAttribute: (name: string, value: string) => attrs.set(name, value),
      getAttribute: (name: string) => attrs.get(name) ?? null,
      style: {
        colorScheme: "",
        background: "",
        setProperty: (name: string, value: string) => props.set(name, value),
        removeProperty: (name: string) => {
          props.delete(name);
          return "";
        },
        getPropertyValue: (name: string) => props.get(name) ?? "",
      },
    },
    body: {
      style: {
        background: "",
      },
    },
    props,
    attrs,
  };
}

describe("theme utilities", () => {
  let fakeDoc: ReturnType<typeof createFakeDocument>;

  beforeEach(() => {
    fakeDoc = createFakeDocument();
    vi.stubGlobal("localStorage", createMemoryStorage());
    vi.stubGlobal("document", fakeDoc);
    vi.stubGlobal("window", {
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to light mode and persists theme toggles", () => {
    expect(loadTheme()).toBe("light");
    expect(toggleTheme("light")).toBe("dark");
    expect(toggleTheme("dark")).toBe("light");

    saveTheme("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(fakeDoc.attrs.get("data-theme")).toBe("dark");
    expect(fakeDoc.documentElement.style.background).toBe("#0b0c0f");

    saveTheme("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(fakeDoc.attrs.get("data-theme")).toBe("light");
    expect(fakeDoc.documentElement.style.background).toBe("#eef0f2");
  });

  it("clears any legacy inline accent variables when applying theme", () => {
    fakeDoc.props.set("--primary", "#4f46e5");
    fakeDoc.props.set("--primary-rgb", "79, 70, 229");
    applyTheme("dark");
    expect(fakeDoc.props.has("--primary")).toBe(false);
    expect(fakeDoc.props.has("--primary-rgb")).toBe(false);
  });
});
