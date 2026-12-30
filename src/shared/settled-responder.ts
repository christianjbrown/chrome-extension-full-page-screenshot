import type { Reply } from "./messages";
import { ownSentence, type ErrorLog } from "./plain-words";
import type { Responder } from "./replies";

// Written before the original of a failure in the console.
const LOG_LABEL = "Work for another context failed:";

// Answers with the value, or with the sentence a failure had for the person.
// The original stays in this context's console.
export class SettledResponder implements Responder {
  constructor(private readonly log: ErrorLog) {}

  answer<T>(work: Promise<T>, reply: (reply: Reply<T>) => void): void {
    work.then(
      (value) => {
        reply({ ok: true, value });
      },
      (error: unknown) => {
        this.log.error(LOG_LABEL, error);
        reply({ ok: false, sentence: ownSentence(error) });
      },
    );
  }
}
