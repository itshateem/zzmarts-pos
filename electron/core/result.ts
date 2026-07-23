/** Uniform result type crossing the IPC boundary. */

export type Ok<T> = { ok: true; data: T };
export type Err = { ok: false; code: ErrorCode; message: string };
export type Result<T> = Ok<T> | Err;

export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'CONFLICT'
  | 'LOCKED'
  | 'INTERNAL';

export function ok<T>(data: T): Ok<T> {
  return { ok: true, data };
}

export function err(code: ErrorCode, message: string): Err {
  return { ok: false, code, message };
}

/**
 * Thrown inside handlers; the IPC registry converts it to an Err.
 * Carrying a code means handlers never build response envelopes by hand.
 */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
