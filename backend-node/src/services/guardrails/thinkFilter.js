/**
 * Removes the model's reasoning from a streamed reply.
 *
 * Reasoning models (the default qwen/qwen3.8-27b) sometimes write their
 * thinking into the answer text despite reasoning_format "hidden":
 *   - "<think>…</think>answer": the block is never streamed.
 *   - "reasoning…</think>answer" (no opening tag): the reasoning has already
 *     been streamed when the tag arrives, so it is dropped from `content` and
 *     `rewritten` is set; the caller replaces what the user saw (SSE {replace}).
 * Tags split across chunks ("</thi" + "nk>") are held back until complete.
 */

const OPEN = "<think>";
const CLOSE = "</think>";

// Length of the end of `text` that could be the start of a tag.
const partialTagAt = (text) => {
  const lt = text.lastIndexOf("<");
  if (lt === -1 || text.length - lt >= CLOSE.length) return 0;
  const tail = text.slice(lt);
  return OPEN.startsWith(tail) || CLOSE.startsWith(tail) ? tail.length : 0;
};

export const createThinkFilter = () => {
  let buffer = ""; // received, not yet decided
  let inThink = false;
  let thinkText = ""; // inside an unclosed <think>, kept in case the answer never comes
  let content = ""; // the clean answer so far
  let streamed = false; // something was emitted since the last reset of `content`
  let rewritten = false;

  const out = (text) => {
    const piece = content ? text : text.trimStart(); // no blank lines where a block was removed
    content += piece;
    if (piece) streamed = true;
    return piece;
  };

  return {
    /** @returns {string} text to show now (may be "") */
    push(token) {
      buffer += token;
      let emit = "";
      for (;;) {
        if (inThink) {
          const close = buffer.indexOf(CLOSE);
          if (close === -1) {
            const keep = partialTagAt(buffer);
            thinkText += buffer.slice(0, buffer.length - keep);
            buffer = buffer.slice(buffer.length - keep);
            return emit;
          }
          thinkText += buffer.slice(0, close);
          buffer = buffer.slice(close + CLOSE.length);
          inThink = false;
          continue;
        }
        const open = buffer.indexOf(OPEN);
        const close = buffer.indexOf(CLOSE);
        if (close !== -1 && (open === -1 || close < open)) {
          // A closing tag without an opening one: everything before it was reasoning.
          if (streamed || content) rewritten = true;
          content = "";
          emit = "";
          streamed = false;
          buffer = buffer.slice(close + CLOSE.length);
          continue;
        }
        if (open !== -1) {
          emit += out(buffer.slice(0, open));
          buffer = buffer.slice(open + OPEN.length);
          inThink = true;
          continue;
        }
        const keep = partialTagAt(buffer);
        emit += out(buffer.slice(0, buffer.length - keep));
        buffer = buffer.slice(buffer.length - keep);
        return emit;
      }
    },

    /** @returns {string} the rest to show when the stream ends */
    end() {
      let emit = "";
      if (inThink) {
        // Never closed: if there is no answer at all, the "thinking" was the answer.
        if (!content.trim()) emit = out(thinkText + buffer);
      } else {
        emit = out(buffer);
      }
      buffer = "";
      return emit;
    },

    /** The clean answer. */
    get content() {
      return content;
    },

    /** True when text already emitted was later found to be reasoning: replace it with `content`. */
    get rewritten() {
      return rewritten;
    },
  };
};

/** The same cleanup for a whole text at once. */
export const stripThinking = (text) => {
  const filter = createThinkFilter();
  filter.push(text ?? "");
  filter.end();
  return filter.content;
};
