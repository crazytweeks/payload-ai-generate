import type { Payload, PayloadRequest } from 'payload';
import { describe, expect, it, vi } from 'vitest';
import { buildAIModelsCollection } from '../../src/collections/models';
import {
  ensureFallbackDefaultForProvider,
  ensureSingleDefaultPerProvider,
} from '../../src/collections/shared';

/**
 * The "one default per provider" invariant is a system job: it runs from boot
 * sync (no request exists) and from the models collection's `afterChange`
 * hook. The helpers thread the caller's `req` when one exists so the writes
 * join that transaction, while keeping `overrideAccess: true` — the invariant
 * must hold even when the triggering actor lacks write access to sibling docs.
 */

const makePayload = () => {
  const fallbackDoc = { id: 'm-default', modelId: 'gpt-4o-mini', provider: 'openai' };
  // First find = "is there already a default?" (none), second = candidate list.
  const find = vi.fn(async () => ({ docs: [fallbackDoc], totalDocs: 1 }))
    .mockResolvedValueOnce({ docs: [], totalDocs: 0 });
  const update = vi.fn(async () => ({ id: 'm-default' }));
  const payload = { find, logger: { info: vi.fn(), warn: vi.fn() }, update } as unknown as Payload;

  return { find, payload, update };
};

const req = { payload: null } as unknown as PayloadRequest;

describe('ensureSingleDefaultPerProvider', () => {
  const doc = { id: 'm1', isDefault: true, provider: 'openai' } as never;

  it('threads the request into the sibling-clearing write', async () => {
    const { payload, update } = makePayload();

    await ensureSingleDefaultPerProvider(payload, doc, req);

    expect(update).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: true, req }));
  });

  it('runs without a request during boot sync', async () => {
    const { payload, update } = makePayload();

    await ensureSingleDefaultPerProvider(payload, doc);

    expect(update).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: true }));
    const args = update.mock.calls[0][0] as Record<string, unknown>;
    expect(args.req).toBeUndefined();
  });

  it('does nothing when the doc is not the default', async () => {
    const { payload, update } = makePayload();

    await ensureSingleDefaultPerProvider(payload, { id: 'm1', isDefault: false } as never);

    expect(update).not.toHaveBeenCalled();
  });
});

describe('ensureFallbackDefaultForProvider', () => {
  it('threads the request into the fallback reads and write', async () => {
    const { find, payload, update } = makePayload();

    await ensureFallbackDefaultForProvider(payload, 'openai', req);

    expect(find).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: true, req }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: true, req }));
  });

  it('runs without a request during boot sync', async () => {
    const { find, payload, update } = makePayload();

    await ensureFallbackDefaultForProvider(payload, 'openai');

    expect(find).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: true }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: true }));
    const findArgs = find.mock.calls[0][0] as Record<string, unknown>;
    expect(findArgs.req).toBeUndefined();
    const updateArgs = update.mock.calls[0][0] as Record<string, unknown>;
    expect(updateArgs.req).toBeUndefined();
  });
});

describe('ai models afterChange hook', () => {
  it('passes the hook request into the invariant helpers', async () => {
    const { payload, update } = makePayload();
    const collection = buildAIModelsCollection();
    const hook = collection.hooks?.afterChange?.[0] as (args: unknown) => Promise<unknown>;
    const hookReq = { payload } as unknown as PayloadRequest;

    await hook({
      collection,
      doc: { id: 'm1', isDefault: true, provider: 'openai' },
      operation: 'create',
      previousDoc: { id: 'm1', isDefault: false, provider: 'openai' },
      req: hookReq,
    });

    expect(update).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: true, req: hookReq }));
  });
});
