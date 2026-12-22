import type { Payload } from 'payload';
import { describe, expect, it, vi } from 'vitest';
import type { AiHtmlPromptDoc } from '../../src/blocks/ai-html-block/types';
import { withServerReferenceData } from '../../src/blocks/ai-html-block/referenceData';

/**
 * Reference data renders inside public pages where the viewer is anonymous.
 * Reads stay caller-scoped (`overrideAccess: false`); a collection whose read
 * access denies the viewer must be skipped with empty data — never a 500.
 */

const promptDoc = {
  dataJSON: null,
  referenceCollections: [
    {
      dataLoading: 'server',
      filtersJSON: '',
      isBeingUsed: true,
      limit: 3,
      referenceCollection: 'messages',
    },
  ],
} as unknown as AiHtmlPromptDoc;

const makePayload = (findImpl: () => Promise<unknown>) => {
  const find = vi.fn(findImpl);
  const payload = {
    config: { custom: { aiPluginOptions: { referenceCollections: { messages: true } } } },
    find,
    logger: { warn: vi.fn() },
  } as unknown as Payload;

  return { find, payload };
};

describe('withServerReferenceData', () => {
  it('fetches allowed reference data without bypassing access', async () => {
    const { find, payload } = makePayload(async () => ({
      docs: [{ id: 'm1' }],
      limit: 3,
      page: 1,
      totalDocs: 1,
      totalPages: 1,
    }));

    const result = await withServerReferenceData(promptDoc, payload);

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'messages',
        limit: 3,
        overrideAccess: false,
      })
    );

    const merged = JSON.parse((result as { dataJSON?: string })?.dataJSON ?? '{}') as {
      references: Record<string, { docs: unknown[] }>;
    };
    expect(merged.references.messages.docs).toEqual([{ id: 'm1' }]);
  });

  it('skips collections that deny the viewer instead of throwing', async () => {
    const { payload } = makePayload(async () => {
      throw Object.assign(new Error('Not allowed to perform this action.'), { name: 'Forbidden' });
    });

    const result = await withServerReferenceData(promptDoc, payload);

    const merged = JSON.parse((result as { dataJSON?: string })?.dataJSON ?? '{}') as {
      references?: Record<string, unknown>;
    };
    expect(merged.references?.messages).toBeUndefined();
    // Access denials are expected on public pages — no warning spam.
    expect(payload.logger.warn).not.toHaveBeenCalled();
  });

  it('logs unexpected lookup failures but still renders', async () => {
    const { payload } = makePayload(async () => {
      throw new Error('db connection lost');
    });

    const result = await withServerReferenceData(promptDoc, payload);

    const merged = JSON.parse((result as { dataJSON?: string })?.dataJSON ?? '{}') as {
      references?: Record<string, unknown>;
    };
    expect(merged.references?.messages).toBeUndefined();
    expect(payload.logger.warn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(payload.logger.warn).mock.calls[0][0]).toMatchObject({
      collection: 'messages',
    });
  });

  it('skips collections outside the plugin allowlist', async () => {
    const find = vi.fn(async () => ({ docs: [], totalDocs: 0 }));
    const payload = {
      config: { custom: { aiPluginOptions: { referenceCollections: {} } } },
      find,
    } as unknown as Payload;

    const result = await withServerReferenceData(promptDoc, payload);

    expect(find).not.toHaveBeenCalled();
    const merged = JSON.parse((result as { dataJSON?: string })?.dataJSON ?? '{}') as {
      references?: Record<string, unknown>;
    };
    expect(merged.references?.messages).toBeUndefined();
  });
});
