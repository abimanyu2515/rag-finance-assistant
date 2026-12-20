/**
 * A plain reason an action can't go ahead. The message is shown as is: to
 * the model as { error }, on a Failed card, or as the page's error.
 * `status` is the HTTP status the manual routes answer with.
 */
export class ActionError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.status = status;
  }
}

/** Approve / reject can't proceed. `action` is the card's current state (or null). */
export class DecisionError extends Error {
  constructor(status, message, action = null) {
    super(message);
    this.status = status;
    this.action = action;
  }
}
