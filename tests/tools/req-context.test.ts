import type { Payload, PayloadRequest } from 'payload';
import { describe, expect, it, vi } from 'vitest';
import { createCollectionTools } from '../../src/tools/collectionTools';
import { createReferenceTools } from '../../src/tools/referenceTools';

/**
 * The AI agent's Payload tools act on behalf of the caller, so every read and
 * write must run inside the caller's request context with
 * `overrideAccess: false` — the target collection's access control decides,
 * and an unauthorized caller fails closed.
 */

const makeContext = () => {
  const find = vi.fn(async () => ({ docs: [], totalDocs: 0 }));
  const update = vi.fn(async () => ({ id: 'doc-1' }));
  const create = vi.fn(async () => ({ id: 'doc-2' }));
  const payload = {
    create,
    find,
    logger: { info: vi.fn(), warn: vi.fn() },
    update,
  } as unknown as Payload;
  const user = { id: 'user-1' };
  const req = { payload, user } as unknown as PayloadRequest;

  return { create, find, payload, req, update, user };
};

describe('createCollectionTools', () => {
  const pluginOptions = {
    referenceCollections: { messages: true, products: true },
  } as ConstructorParameters<typeof createCollectionTools>[0]['pluginOptions'];

  it('queries with the caller req and overrideAccess: false', async () => {
    const { find, payload, req } = makeContext();
    const tools = createCollectionTools({ payload, pluginOptions, req });

    await (
      tools.query_collection as unknown as {
        execute: (args: Record<string, unknown>) => Promise<unknown>;
      }
    ).execute({ collection: 'messages', limit: 5 });

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'messages', req, overrideAccess: false })
    );
  });

  it('updates with the caller req and overrideAccess: false', async () => {
    const { payload, req, update } = makeContext();
    const tools = createCollectionTools({ payload, pluginOptions, req });

    await (
      tools.update_document as unknown as {
        execute: (args: Record<string, unknown>) => Promise<unknown>;
      }
    ).execute({ collection: 'messages', data: '{"title":"new"}', id: 'doc-1' });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'messages',
        id: 'doc-1',
        req,
        overrideAccess: false,
      })
    );
  });

  it('creates with the caller req and overrideAccess: false', async () => {
    const { create, payload, req } = makeContext();
    const tools = createCollectionTools({ payload, pluginOptions, req });

    await (
      tools.create_document as unknown as {
        execute: (args: Record<string, unknown>) => Promise<unknown>;
      }
    ).execute({ collection: 'messages', data: '{"title":"new"}' });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'messages',
        req,
        overrideAccess: false,
      })
    );
  });

  it('refuses collections outside the allowlist before touching Payload', async () => {
    const { find, payload, req } = makeContext();
    const tools = createCollectionTools({ payload, pluginOptions, req });

    await expect(
      (
        tools.query_collection as unknown as {
          execute: (args: Record<string, unknown>) => Promise<unknown>;
        }
      ).execute({ collection: 'secret-collection', limit: 5 })
    ).rejects.toThrow(/not in the allowed reference list/);

    expect(find).not.toHaveBeenCalled();
  });
});

describe('createReferenceTools', () => {
  const makeReferenceContext = () => {
    const context = makeContext();
    const pluginOptions = {
      referenceCollections: { messages: true },
    } as ConstructorParameters<typeof createReferenceTools>[0]['pluginOptions'];
    const references = [
      {
        collection: 'messages',
        dataLoading: 'server',
        filtersJSON: '',
        isBeingUsed: true,
        limit: 3,
        referenceCollection: 'messages',
      },
    ];

    return { ...context, pluginOptions, references };
  };

  it('fetches reference docs with the caller req and overrideAccess: false', async () => {
    const { find, payload, pluginOptions, references, req } = makeReferenceContext();
    const tools = createReferenceTools({ payload, pluginOptions, references, req });

    await (
      tools.fetch_reference_docs as unknown as {
        execute: (args: Record<string, unknown>) => Promise<unknown>;
      }
    ).execute({ collection: 'messages' });

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'messages',
        limit: 3,
        req,
        overrideAccess: false,
      })
    );
  });

  it('rejects collections that are not active references for this prompt', async () => {
    const { find, payload, pluginOptions, references, req } = makeReferenceContext();
    const tools = createReferenceTools({ payload, pluginOptions, references, req });

    await expect(
      (
        tools.fetch_reference_docs as unknown as {
          execute: (args: Record<string, unknown>) => Promise<unknown>;
        }
      ).execute({ collection: 'products' })
    ).rejects.toThrow(/not active for this prompt/);

    expect(find).not.toHaveBeenCalled();
  });
});
