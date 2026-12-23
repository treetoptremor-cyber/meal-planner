/** A problem the user can fix. The message is shown as is. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 413 | 502 = 400,
  ) {
    super(message);
    this.name = "UserError";
  }
}
