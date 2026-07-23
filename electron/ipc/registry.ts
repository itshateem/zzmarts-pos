/**
 * The IPC boundary. Every renderer request passes through here.
 *
 * The renderer is untrusted. It sends an opaque token and a payload; this
 * module resolves the session, enforces the access level declared alongside
 * the handler, redacts cost fields on the way out, and normalises every
 * throw into a Result. Handlers therefore contain business logic only —
 * they cannot forget a role check, because they never perform one.
 */
import { ipcMain } from 'electron';
import { AppError, err, ok, type Result } from '../core/result.js';
import { redactCosts, requireAdmin, requireSession } from '../auth/guard.js';
import { resolveSession, type Session } from '../auth/session.js';

export type Access = 'public' | 'session' | 'admin';

export interface HandlerContext {
  session: Session | null;
}

export interface HandlerDef<P, R> {
  access: Access;
  /** Throw AppError('INVALID_INPUT', ...) for anything malformed. */
  parse?: (raw: unknown) => P;
  handle: (payload: P, ctx: HandlerContext) => Promise<R> | R;
}

const registered = new Set<string>();

export function defineHandler<P, R>(channel: string, def: HandlerDef<P, R>): void {
  if (registered.has(channel)) {
    throw new Error(`IPC channel registered twice: ${channel}`);
  }
  registered.add(channel);

  ipcMain.handle(channel, async (_event, envelope: unknown): Promise<Result<R>> => {
    try {
      const { token, payload } = readEnvelope(envelope);
      const session = resolveSession(token);

      if (def.access === 'session') requireSession(session);
      if (def.access === 'admin') requireAdmin(session);

      const parsed = def.parse ? def.parse(payload) : (payload as P);
      const result = await def.handle(parsed, { session });

      return ok(redactCosts(session, result));
    } catch (error) {
      return toError(channel, error);
    }
  });
}

function readEnvelope(raw: unknown): { token: unknown; payload: unknown } {
  if (raw === null || typeof raw !== 'object') {
    throw new AppError('INVALID_INPUT', 'Malformed request.');
  }
  const obj = raw as Record<string, unknown>;
  return { token: obj.token, payload: obj.payload };
}

function toError(channel: string, error: unknown): Result<never> {
  if (error instanceof AppError) return err(error.code, error.message);

  // Unexpected failures are logged in full but never echoed to the renderer,
  // which would leak file paths and SQL to anyone who opens devtools.
  console.error(`[ipc:${channel}]`, error);
  return err('INTERNAL', 'Something went wrong. Try again, or check the logs.');
}

export function registeredChannels(): string[] {
  return [...registered].sort();
}
