/** Auth IPC surface. */
import { defineHandler } from '../ipc/registry.js';
import { AppError } from '../core/result.js';
import { getDatabase } from '../core/db.js';
import { destroySession, toView, type Role, type SessionView } from './session.js';
import * as users from './users.js';
import * as audit from './audit.js';

function str(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError('INVALID_INPUT', `${field} is required.`);
  }
  return value;
}

function role(value: unknown): Role {
  if (value !== 'admin' && value !== 'salesperson') {
    throw new AppError('INVALID_INPUT', 'Role must be admin or salesperson.');
  }
  return value;
}

export function registerAuthHandlers(branchId: number): void {
  /** Is this a fresh install needing its first admin? */
  defineHandler<void, { needsSetup: boolean; branchId: number }>('auth:status', {
    access: 'public',
    handle: () => ({ needsSetup: users.countUsers(getDatabase()) === 0, branchId }),
  });

  /** First-run only. Refuses once any user exists, so it cannot be replayed. */
  defineHandler<{ username: string; displayName: string; password: string }, SessionView>(
    'auth:setup',
    {
      access: 'public',
      parse: (raw) => {
        const r = (raw ?? {}) as Record<string, unknown>;
        return {
          username: str(r.username, 'Username'),
          displayName: typeof r.displayName === 'string' ? r.displayName : '',
          password: str(r.password, 'Password'),
        };
      },
      handle: async (input) => {
        const db = getDatabase();
        if (users.countUsers(db) > 0) {
          throw new AppError('CONFLICT', 'Setup has already been completed.');
        }
        await users.createUser(
          db,
          { ...input, role: 'admin', branchId },
          null,
        );
        const session = await users.login(db, input.username, input.password);
        return toView(session);
      },
    },
  );

  defineHandler<{ username: string; password: string }, { token: string; user: SessionView }>(
    'auth:login',
    {
      access: 'public',
      parse: (raw) => {
        const r = (raw ?? {}) as Record<string, unknown>;
        return { username: str(r.username, 'Username'), password: str(r.password, 'Password') };
      },
      handle: async (input) => {
        const session = await users.login(getDatabase(), input.username, input.password);
        return { token: session.token, user: toView(session) };
      },
    },
  );

  defineHandler<void, { signedOut: true }>('auth:logout', {
    access: 'session',
    handle: (_p, ctx) => {
      if (ctx.session) destroySession(ctx.session.token);
      return { signedOut: true } as const;
    },
  });

  defineHandler<void, SessionView>('auth:me', {
    access: 'session',
    handle: (_p, ctx) => toView(ctx.session!),
  });

  defineHandler<void, users.UserView[]>('users:list', {
    access: 'admin',
    handle: () => users.listUsers(getDatabase()),
  });

  defineHandler<users.CreateUserInput, users.UserView>('users:create', {
    access: 'admin',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return {
        username: str(r.username, 'Username'),
        displayName: typeof r.displayName === 'string' ? r.displayName : '',
        password: str(r.password, 'Password'),
        role: role(r.role),
        branchId: typeof r.branchId === 'number' ? r.branchId : branchId,
      };
    },
    handle: (input, ctx) => users.createUser(getDatabase(), input, ctx.session),
  });

  defineHandler<{ uid: string; active: boolean }, { uid: string }>('users:setActive', {
    access: 'admin',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return { uid: str(r.uid, 'User'), active: r.active === true };
    },
    handle: (input, ctx) => {
      users.setActive(getDatabase(), input.uid, input.active, ctx.session!);
      return { uid: input.uid };
    },
  });

  defineHandler<{ uid: string; password: string }, { uid: string }>('users:changePassword', {
    access: 'admin',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return { uid: str(r.uid, 'User'), password: str(r.password, 'Password') };
    },
    handle: async (input, ctx) => {
      await users.changePassword(getDatabase(), input.uid, input.password, ctx.session!);
      return { uid: input.uid };
    },
  });

  defineHandler<void, audit.AuditRow[]>('audit:recent', {
    access: 'admin',
    handle: () => audit.recent(getDatabase()),
  });
}
