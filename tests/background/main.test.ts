// Drives the service worker's wiring through a fake chrome, end to end.
import { strictNative } from "../shared/strict-native";

type Listener = (...args: unknown[]) => unknown;

interface FakeEvent {
  listeners: Listener[];
  addListener(listener: Listener): void;
  removeListener(listener: Listener): void;
  fire(...args: unknown[]): void;
}

function fakeEvent(): FakeEvent {
  const listeners: Listener[] = [];
  return {
    listeners,
    addListener: (listener) => {
      listeners.push(listener);
    },
    removeListener: (listener) => {
      listeners.splice(listeners.indexOf(listener), 1);
    },
    fire: (...args) => {
      listeners.forEach((listener) => {
        listener(...args);
      });
    },
  };
}

const layout = {
  viewportWidth: 1200,
  viewportHeight: 800,
  frameTop: 0,
  frameHeight: 800,
  frameLeft: 0,
  frameWidth: 1200,
  scrollHeight: 1200,
};

function pageReply(message: { type: string; y?: number }) {
  const values: Record<string, unknown> = {
    prepare: layout,
    scroll: message.y,
    restore: undefined,
  };
  return Promise.resolve({ ok: true, value: values[message.type] });
}

function offscreenReply(message: { type: string }) {
  return Promise.resolve({
    ok: true,
    value: message.type === "finish" ? ["blob:shot"] : undefined,
  });
}

function fakeChrome() {
  let open = false;
  const downloads = {
    download: vi.fn().mockResolvedValue(3),
    onChanged: fakeEvent(),
    onDeterminingFilename: fakeEvent(),
    suggested: [] as unknown[],
  };
  // Chrome asks every listener for a name, as it does when another extension
  // also watches downloads.
  downloads.download.mockImplementation((options: { url: string }) => {
    downloads.onDeterminingFilename.fire(
      { url: options.url },
      (suggestion?: unknown) => {
        downloads.suggested.push(suggestion);
      },
    );
    setTimeout(() => {
      downloads.onChanged.fire({ id: 3, state: { current: "complete" } });
    });
    return Promise.resolve(3);
  });
  return {
    action: {
      onClicked: fakeEvent(),
      setBadgeText: vi.fn().mockResolvedValue(undefined),
      setBadgeBackgroundColor: vi.fn().mockResolvedValue(undefined),
      setTitle: vi.fn().mockResolvedValue(undefined),
      setIcon: vi.fn().mockResolvedValue(undefined),
    },
    extension: {
      isAllowedFileSchemeAccess: vi.fn().mockResolvedValue(false),
    },
    scripting: { executeScript: vi.fn().mockResolvedValue([]) },
    storage: {
      local: {
        get: vi.fn().mockResolvedValue({}),
        set: vi.fn().mockResolvedValue(undefined),
      },
    },
    tabs: {
      sendMessage: vi.fn((_tabId: number, message: { type: string }) =>
        pageReply(message),
      ),
      captureVisibleTab: vi.fn().mockResolvedValue("data:image/png;base64,AA"),
    },
    offscreen: {
      createDocument: vi.fn(() => {
        open = true;
        return Promise.resolve();
      }),
      closeDocument: vi.fn(() => {
        open = false;
        return Promise.resolve();
      }),
    },
    runtime: {
      id: "ext",
      onMessage: fakeEvent(),
      onStartup: fakeEvent(),
      getURL: (path: string) => `chrome-extension://id/${path}`,
      getContexts: vi.fn(() => Promise.resolve(open ? [{}] : [])),
      sendMessage: vi.fn((message: { type: string }) =>
        offscreenReply(message),
      ),
    },
    downloads,
  };
}

async function load() {
  vi.resetModules();
  const chrome = fakeChrome();
  vi.stubGlobal("chrome", chrome);
  const realSetTimeout = setTimeout;
  vi.stubGlobal(
    "setTimeout",
    strictNative((callback: () => void, ms?: number) =>
      realSetTimeout(callback, ms),
    ),
  );
  await import("../../src/background/main");
  return chrome;
}

describe("service worker", () => {
  it("captures the clicked tab and saves the PNG to the downloads folder", async () => {
    const chrome = await load();

    chrome.action.onClicked.fire({
      id: 4,
      windowId: 2,
      title: "Demo Page",
      url: "https://example.com/",
    });

    await vi.waitFor(
      () => {
        expect(chrome.offscreen.closeDocument).toHaveBeenCalled();
      },
      { timeout: 3000 },
    );
    expect(chrome.scripting.executeScript).toHaveBeenCalledWith({
      target: { tabId: 4 },
      files: ["page.js"],
    });
    expect(chrome.tabs.captureVisibleTab).toHaveBeenCalledTimes(2);
    expect(chrome.tabs.captureVisibleTab).toHaveBeenCalledWith(2, {
      format: "png",
    });
    expect(chrome.offscreen.createDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "offscreen.html",
        reasons: ["BLOBS", "MATCH_MEDIA"],
      }),
    );
    const filename: unknown = expect.stringMatching(
      /^\d{4}-\d\d-\d\d-\d\d-\d\d-demo-page\.png$/,
    );
    expect(chrome.downloads.download).toHaveBeenCalledWith({
      url: "blob:shot",
      filename,
      saveAs: false,
      conflictAction: "uniquify",
    });
    expect(chrome.downloads.suggested).toEqual([
      { filename, conflictAction: "uniquify" },
    ]);
    expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: "" });
  });

  it("only listens for download names while saving one of its own", async () => {
    const chrome = await load();
    const listening: number[] = [];
    const foreign = vi.fn();
    chrome.downloads.download.mockImplementation((options: { url: string }) => {
      listening.push(chrome.downloads.onDeterminingFilename.listeners.length);
      // Someone else's download, arriving while the listener is there.
      chrome.downloads.onDeterminingFilename.fire(
        { url: "https://example.com/file.zip" },
        foreign,
      );
      chrome.downloads.onDeterminingFilename.fire(
        { url: options.url },
        vi.fn(),
      );
      setTimeout(() => {
        chrome.downloads.onChanged.fire({
          id: 3,
          state: { current: "complete" },
        });
      });
      return Promise.resolve(3);
    });
    expect(chrome.downloads.onDeterminingFilename.listeners).toHaveLength(0);

    chrome.action.onClicked.fire({
      id: 4,
      windowId: 2,
      title: "Demo Page",
      url: "https://example.com/",
    });

    await vi.waitFor(
      () => {
        expect(chrome.offscreen.closeDocument).toHaveBeenCalled();
      },
      { timeout: 3000 },
    );
    expect(listening).toEqual([1]);
    expect(foreign).toHaveBeenCalledWith({
      filename: "..",
      conflictAction: "uniquify",
    });
    expect(chrome.downloads.onDeterminingFilename.listeners).toHaveLength(0);
  });

  it("opens the offscreen document as soon as it starts, and once only", async () => {
    const chrome = await load();

    chrome.runtime.onStartup.fire();

    await vi.waitFor(() => {
      expect(chrome.runtime.getContexts).toHaveBeenCalledTimes(2);
    });
    expect(chrome.offscreen.createDocument).toHaveBeenCalledTimes(1);
  });

  it("uses the document that is already open for a capture, and opens a new one once the files are saved", async () => {
    const chrome = await load();
    await vi.waitFor(() => {
      expect(chrome.offscreen.createDocument).toHaveBeenCalledTimes(1);
    });

    chrome.action.onClicked.fire({
      id: 4,
      windowId: 2,
      title: "Demo Page",
      url: "https://example.com/",
    });

    await vi.waitFor(
      () => {
        expect(chrome.offscreen.createDocument).toHaveBeenCalledTimes(2);
      },
      { timeout: 3000 },
    );
    expect(chrome.offscreen.closeDocument).toHaveBeenCalledTimes(1);
    expect(
      chrome.offscreen.closeDocument.mock.invocationCallOrder[0],
    ).toBeGreaterThan(chrome.downloads.download.mock.invocationCallOrder[0]!);
    expect(
      chrome.offscreen.createDocument.mock.invocationCallOrder[1],
    ).toBeGreaterThan(
      chrome.offscreen.closeDocument.mock.invocationCallOrder[0]!,
    );
  });

  it("shows the icon for the colour scheme the offscreen document reports", async () => {
    const chrome = await load();
    const reply = vi.fn();

    chrome.runtime.onMessage.fire(
      { target: "background", type: "scheme", scheme: "light" },
      { id: "ext" },
      reply,
    );

    await vi.waitFor(() => {
      expect(reply).toHaveBeenCalledWith({ ok: true, value: undefined });
    });
    expect(chrome.action.setIcon).toHaveBeenCalledWith({
      path: expect.objectContaining({
        "16": "icons/on-light/icon-16.png",
      }) as unknown,
    });
  });

  it("learns Chrome's own colour scheme from the tab that was clicked", async () => {
    const chrome = await load();
    chrome.scripting.executeScript.mockImplementation(
      (injection: { files?: string[] }) =>
        Promise.resolve(injection.files ? [] : [{ result: false }]),
    );

    chrome.action.onClicked.fire({
      id: 4,
      windowId: 2,
      url: "https://example.com/",
    });

    await vi.waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalledWith({
        toolbarScheme: { device: "dark", chrome: "light" },
      });
    });
    expect(chrome.action.setIcon).toHaveBeenCalledWith({
      path: expect.objectContaining({
        "16": "icons/on-light/icon-16.png",
      }) as unknown,
    });
  });

  it("still takes the screenshot when the colour scheme cannot be saved", async () => {
    const chrome = await load();
    chrome.storage.local.get.mockRejectedValue(new Error("storage is down"));
    chrome.scripting.executeScript.mockImplementation(
      (injection: { files?: string[] }) =>
        Promise.resolve(injection.files ? [] : [{ result: false }]),
    );

    chrome.action.onClicked.fire({
      id: 4,
      windowId: 2,
      url: "https://example.com/",
    });

    await vi.waitFor(
      () => {
        expect(chrome.downloads.download).toHaveBeenCalled();
      },
      { timeout: 3000 },
    );
  });

  it("ignores a colour scheme from anywhere but its own extension", async () => {
    const chrome = await load();

    chrome.runtime.onMessage.fire(
      { target: "background", type: "scheme", scheme: "light" },
      { id: "evil" },
      vi.fn(),
    );

    expect(chrome.action.setIcon).not.toHaveBeenCalled();
  });

  it("explains Chrome refusing to inject into a page whose URL it hid", async () => {
    const chrome = await load();
    chrome.scripting.executeScript.mockImplementation(
      (injection: { files?: string[] }) =>
        injection.files
          ? Promise.reject(new Error("Cannot access a chrome:// URL"))
          : Promise.resolve([]),
    );

    chrome.action.onClicked.fire({ id: 4, windowId: 2 });

    await vi.waitFor(() => {
      expect(chrome.action.setTitle).toHaveBeenCalledWith({
        title:
          "Screenshot failed: Chrome does not let extensions capture its own pages",
      });
    });
  });

  it("shows an error badge on a page Chrome keeps to itself", async () => {
    const chrome = await load();

    chrome.action.onClicked.fire({
      id: 4,
      windowId: 2,
      url: "chrome://newtab/",
    });

    await vi.waitFor(() => {
      expect(chrome.action.setTitle).toHaveBeenCalledWith({
        title:
          "Screenshot failed: Chrome does not let extensions capture its own pages",
      });
    });
    expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: "!" });
    expect(chrome.scripting.executeScript).not.toHaveBeenCalledWith(
      expect.objectContaining({ files: ["page.js"] }),
    );
  });
});
