import type { Payload, PayloadRequest, User } from 'payload';
import { describe, expect, it, vi } from 'vitest';
import { BeforeDashboardServer } from '../../src/components/BeforeDashboardServer';

/**
 * Payload dashboard `serverProps` provide `{ payload, user, ... }` but NOT
 * `req` — the dashboard widget must read as the viewing `user` with
 * `overrideAccess: false` and stay usable when no host passes a `req`.
 */

describe('BeforeDashboardServer', () => {
  it('reads as the dashboard user without requiring req', async () => {
    const find = vi.fn(async () => ({ docs: [{ id: 'd1' }] }));
    const payload = { find } as unknown as Payload;
    const user = { id: 'admin-1' } as unknown as User;

    await BeforeDashboardServer({ payload, user });

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'ai-prompts', overrideAccess: false, user })
    );
    const args = find.mock.calls[0][0] as Record<string, unknown>;
    expect('req' in args).toBe(false);
  });

  it('fails closed for an anonymous dashboard session', async () => {
    const find = vi.fn(async () => ({ docs: [] }));
    const payload = { find } as unknown as Payload;

    await BeforeDashboardServer({ payload, user: null });

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'ai-prompts', overrideAccess: false, user: null })
    );
  });

  it('threads req when a host passes one', async () => {
    const find = vi.fn(async () => ({ docs: [] }));
    const payload = { find } as unknown as Payload;
    const req = { payload } as unknown as PayloadRequest;

    await BeforeDashboardServer({ payload, req, user: { id: 'admin-1' } as unknown as User });

    expect(find).toHaveBeenCalledWith(expect.objectContaining({ req }));
  });
});
