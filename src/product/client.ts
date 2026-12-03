import api from '@forge/api';

/**
 * Who we act as (CLAUDE.md rule 5):
 *  - 'user': every UI resolver and Rovo action — users only ever see/change what they are allowed to.
 *  - 'app' : only the nightly scheduled scan (no user present).
 */
export type Actor = 'user' | 'app';
export type Requester = Pick<ReturnType<typeof api.asApp>, 'requestJira' | 'requestConfluence'>;

export const requester = (actor: Actor): Requester => (actor === 'app' ? api.asApp() : api.asUser());

export class ProductError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detail: string,
  ) {
    super(message);
  }
}

export async function readJson<T>(res: { ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }, what: string): Promise<T> {
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 600);
    const msg =
      res.status === 401 || res.status === 403
        ? `You don't have access to ${what}.`
        : res.status === 404
          ? `${what} was not found (or you don't have access to it).`
          : `${what} failed with HTTP ${res.status}.`;
    throw new ProductError(msg, res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };
