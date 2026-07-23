/** Typed wrapper over the preload bridge. */

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

declare global {
  interface Window {
    zz: {
      invoke: (channel: string, token: string | null, payload?: unknown) => Promise<Result<unknown>>;
      channels: string[];
    };
  }
}

let token: string | null = null;

export function setToken(next: string | null): void {
  token = next;
}

export function getToken(): string | null {
  return token;
}

export async function call<T>(channel: string, payload?: unknown): Promise<Result<T>> {
  if (typeof window.zz === 'undefined') {
    return { ok: false, code: 'INTERNAL', message: 'Preload bridge unavailable.' };
  }
  return (await window.zz.invoke(channel, token, payload)) as Result<T>;
}

export interface SessionView {
  username: string;
  displayName: string;
  role: 'admin' | 'salesperson';
  branchId: number;
}

export const api = {
  status: () => call<{ needsSetup: boolean; branchId: number }>('auth:status'),
  setup: (username: string, displayName: string, password: string) =>
    call<SessionView>('auth:setup', { username, displayName, password }),
  login: (username: string, password: string) =>
    call<{ token: string; user: SessionView }>('auth:login', { username, password }),
  logout: () => call<{ signedOut: true }>('auth:logout'),
  me: () => call<SessionView>('auth:me'),
};
