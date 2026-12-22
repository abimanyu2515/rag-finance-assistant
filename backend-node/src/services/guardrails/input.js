import { stripInvisible } from "./sanitize.js";

/**
 * Limits on what a chat turn can send to the model. Without them one message
 * could be about 100 KB (the express.json limit) and would be sent again with
 * each of the next 6 turns as history.
 */

export const MAX_MESSAGE_CHARS = 2000; // also in frontend/lib/chat.ts
export const MAX_HISTORY_TURN_CHARS = 4000; // a reply is at most 600 tokens; older rows may be longer

/** @returns {{message: string} | {error: string}} the message to use, or why it was refused */
export const validateChatMessage = (message) => {
  if (typeof message !== "string") return { error: "The message must be text." };
  const text = stripInvisible(message.replace(/\r\n?/g, "\n")).trim();
  if (!text) return { error: "Type a message first." };
  if (text.length > MAX_MESSAGE_CHARS) {
    return { error: `Messages can be at most ${MAX_MESSAGE_CHARS} characters. Yours has ${text.length}.` };
  }
  return { message: text };
};

/** Shortens one history turn to MAX_HISTORY_TURN_CHARS. */
export const capTurn = (text) =>
  text.length > MAX_HISTORY_TURN_CHARS ? `${text.slice(0, MAX_HISTORY_TURN_CHARS)} […]` : text;
