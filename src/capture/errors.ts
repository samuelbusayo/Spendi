/** Android READ_SMS is not granted (never asked, denied or revoked in system settings). */
export class PermissionDeniedError extends Error {
  readonly code = 'permission_denied';
  constructor(message = 'SMS access is not granted.') { super(message); this.name = 'PermissionDeniedError'; }
}

/** Gmail consent expired, was revoked, or lacks the read-only scope. The user must reconnect. */
export class ConsentRequiredError extends Error {
  readonly code = 'needs_reconnect';
  constructor(message = 'Gmail access expired or was revoked. Reconnect Gmail to resume.') { super(message); this.name = 'ConsentRequiredError'; }
}

/** The capture channel cannot run in this build (e.g. Expo Go without the native SMS module). */
export class UnavailableError extends Error {
  readonly code = 'unavailable';
  constructor(message: string) { super(message); this.name = 'UnavailableError'; }
}

/** Network or provider failure that may succeed on retry. Cursor is left unchanged. */
export class TransientError extends Error {
  readonly code = 'error';
  constructor(message: string) { super(message); this.name = 'TransientError'; }
}
