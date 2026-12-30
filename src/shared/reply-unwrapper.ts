import { isReply } from "./message-fields";
import type { Reply } from "./messages";
import { UserFacingError } from "./plain-words";
import type { ReplyReader } from "./replies";

const NO_ANSWER = " did not answer";
// Not for the person: the other side's console has what happened.
const FAILED = " failed";

// The person's sentence, kept as one on this side too.
const failureOf = (sentence: string | undefined, who: string): Error =>
  sentence === undefined
    ? new Error(who + FAILED)
    : new UserFacingError(sentence);

export class ReplyUnwrapper implements ReplyReader {
  read(reply: unknown, who: string): unknown {
    return this.valueOf(this.answered(reply, who), who);
  }

  // Nothing at all, or anything a Responder would not send, is no answer.
  private answered(reply: unknown, who: string): Reply<unknown> {
    if (!isReply(reply)) {
      throw new Error(who + NO_ANSWER);
    }
    return reply;
  }

  private valueOf(reply: Reply<unknown>, who: string): unknown {
    if (!reply.ok) {
      throw failureOf(reply.sentence, who);
    }
    return reply.value;
  }
}
