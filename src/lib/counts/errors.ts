/**
 * Refused by the phone's service layer before any network call (DEF-028): wrong role, someone else's count, or a
 * count that is not on the server yet. Kept in its own module so the sync actions can use it without an import cycle.
 */
export class CountPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CountPermissionError';
  }
}
