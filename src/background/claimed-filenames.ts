import { CONFLICT_ACTION } from "./conflict-action";
import type {
  DeterminedItem,
  FilenameClaims,
  FilenameDeterminer,
  FilenameSuggestion,
  Suggest,
} from "./filename-claims";
import type { Listening } from "./listening";

// The one answer to onDeterminingFilename that Chrome skips. There is no proper
// way to say "no opinion": staying silent, suggest() with nothing and an empty
// filename all reach Chromium with no conflict action, which counts as naming
// the file "" and beats the name another extension chose. A filename that is not
// safe to save under is blanked by Chromium after the conflict action has been
// read, and blank with uniquify is what it ignores (DeterminerCallback in
// chrome/browser/extensions/api/downloads/downloads_api.cc).
const UNSAFE_FILENAME = "..";
const NO_OPINION: FilenameSuggestion = {
  filename: UNSAFE_FILENAME,
  conflictAction: CONFLICT_ACTION,
};

// A claim holds the onDeterminingFilename listener open until Chrome has asked
// for that download's name, or the download is released without one. Its own
// download gets the claimed name suggested again: an extension that echoes
// Chrome's guess, answers late or answers empty can otherwise drop the filename
// passed to downloads.download(), and a blob URL then saves under its random ID.
// Anyone else's download that arrives while the listener is open gets the
// explicit no-opinion answer, and at once, because Chrome holds each download
// until every listener has answered.
export class ClaimedFilenames implements FilenameClaims, FilenameDeterminer {
  private readonly names = new Map<string, string>();

  constructor(private readonly listening: Listening) {}

  claim(url: string, filename: string): void {
    if (!this.names.has(url)) {
      this.listening.hold();
    }
    this.names.set(url, filename);
  }

  release(url: string): void {
    if (this.names.delete(url)) {
      this.listening.release();
    }
  }

  determine(item: DeterminedItem, suggest: Suggest): void {
    const filename = this.names.get(item.url);
    if (filename === undefined) {
      suggest(NO_OPINION);
      return;
    }
    suggest({ filename, conflictAction: CONFLICT_ACTION });
    this.release(item.url);
  }
}
