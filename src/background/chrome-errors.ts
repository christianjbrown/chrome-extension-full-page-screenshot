import { errorMessage } from "../shared/error-message";
import {
  GENERIC_SENTENCE,
  ownSentence,
  type ErrorLog,
} from "../shared/plain-words";
import type { Translation } from "./translation";
import type { ErrorExplainer } from "./error-explainer";

// Written before the original of a failure in the console.
const LOG_LABEL = "Screenshot failed:";

const sentenceFor = (error: unknown): string =>
  ownSentence(error) ?? GENERIC_SENTENCE;

// Says what Chrome's terser refusals mean for the person who clicked. Anything
// else Chrome says goes to the console and no further.
export class ChromeErrorExplainer implements ErrorExplainer {
  constructor(
    private readonly translations: readonly Translation[],
    private readonly log: ErrorLog,
  ) {}

  explain(error: unknown): string {
    this.log.error(LOG_LABEL, error);
    return this.translationOf(errorMessage(error)) ?? sentenceFor(error);
  }

  private translationOf(message: string): string | undefined {
    return this.translations.find((translation) =>
      translation.explains(message),
    )?.message;
  }
}
