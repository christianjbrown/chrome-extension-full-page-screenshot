import { ChromeErrorExplainer } from "../../src/background/chrome-errors";
import {
  LeftTabRefusal,
  LocalFileRefusal,
  OwnPageRefusal,
  WebStoreRefusal,
} from "../../src/background/chrome-refusals";
import {
  GENERIC_SENTENCE,
  UserFacingError,
} from "../../src/shared/plain-words";

const REFUSALS = {
  ownPages: "Chrome does not let extensions capture its own pages",
  webStore: "Chrome does not let extensions capture the Web Store",
  localFiles:
    "Turn on Allow access to file URLs for this extension to capture local files",
  leftTab: "Stay on the tab until the screenshot is done",
};

const log = { error: vi.fn() };
const explainer = new ChromeErrorExplainer(
  [
    new OwnPageRefusal(REFUSALS.ownPages),
    new WebStoreRefusal(REFUSALS.webStore),
    new LocalFileRefusal(REFUSALS.localFiles),
    new LeftTabRefusal(REFUSALS.leftTab),
  ],
  log,
);
const explain = (message: string) => explainer.explain(new Error(message));

describe("ChromeErrorExplainer", () => {
  it.each([
    [
      "Cannot access a chrome:// URL",
      "Chrome does not let extensions capture its own pages",
    ],
    [
      "Cannot access a chrome-extension:// URL of different extension",
      "Chrome does not let extensions capture its own pages",
    ],
    [
      'Cannot access contents of url "chrome-error://chromewebdata/".',
      "Chrome does not let extensions capture its own pages",
    ],
    [
      "The extensions gallery cannot be scripted.",
      "Chrome does not let extensions capture the Web Store",
    ],
    [
      'Cannot access contents of url "file:///Users/a/b.html". Extension manifest must request permission to access this host.',
      "Turn on Allow access to file URLs for this extension to capture local files",
    ],
    [
      "Either the '<all_urls>' or 'activeTab' permission is required.",
      "Stay on the tab until the screenshot is done",
    ],
  ])("explains %j", (raw, friendly) => {
    expect(explain(raw)).toBe(friendly);
  });

  it.each([
    new Error("FILE_NO_SPACE"),
    new TypeError("Cannot read properties of undefined"),
    "odd thing at /tmp/x",
  ])("keeps an unknown error to the console: %s", (error) => {
    expect(explainer.explain(error)).toBe(GENERIC_SENTENCE);
    expect(log.error).toHaveBeenCalledWith(expect.any(String), error);
  });

  it("shows a sentence written for the person", () => {
    expect(explainer.explain(new UserFacingError("Too long"))).toBe("Too long");
  });
});
