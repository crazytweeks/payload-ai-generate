import type { Payload, PayloadHandler, PayloadRequest } from 'payload';
import { describe, expect, it, vi } from 'vitest';
import { resolveAttachmentDoc } from '../../src/endpoints/custom-handler/attachments';
import { resolvePresetModelId, resolvePresetValues } from '../../src/endpoints/custom-handler/preset';

/**
 * Custom-handler helpers resolve documents on behalf of the caller: every
 * lookup threads the caller's `req` and reads with `overrideAccess: false` so
 * the target collection's access control applies.
 */

const makeContext = () => {
  const findByID = vi.fn(async () => ({ modelId: 'gpt-4o-mini' }));
  const payload = {
    findByID,
    logger: { info: vi.fn(), warn: vi.fn() },
  } as unknown as Payload;
  const req = { payload } as unknown as Parameters<PayloadHandler>[0];

  return { findByID, payload, req };
};

describe('resolveAttachmentDoc', () => {
  it('loads the upload doc as the caller with overrideAccess: false', async () => {
    const { findByID, payload, req } = makeContext();
    findByID.mockImplementation(async () => ({
      filename: 'wireframe.webp',
      id: 'm1',
      mimeType: 'image/webp',
      url: '/api/media/file/wireframe.webp',
    }));

    const attachment = await resolveAttachmentDoc({
      collectionSlug: 'media',
      origin: 'http://localhost:3000',
      payload,
      ref: 'm1',
      req,
    });

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'media', id: 'm1', req, overrideAccess: false })
    );
    expect(attachment?.url).toBe('http://localhost:3000/api/media/file/wireframe.webp');
  });
});

describe('resolvePresetValues / resolvePresetModelId', () => {
  it('resolves the preset as the caller with overrideAccess: false', async () => {
    const { findByID, payload, req } = makeContext();
    findByID
      .mockResolvedValueOnce({ model: 'model-doc-1', provider: 'google', systemPrompt: 'Be brief.' })
      .mockResolvedValueOnce({ modelId: 'gpt-4o-mini' });

    const preset = await resolvePresetValues(payload, 'preset-1', req, 'fallback');

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'ai-presets', id: 'preset-1', req, overrideAccess: false })
    );
    expect(preset.system).toBe('Be brief.');
    // The model relationship resolves through a second caller-scoped lookup.
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'aiModelsOptions',
        id: 'model-doc-1',
        req,
        overrideAccess: false,
      })
    );
    expect(preset.model).toBe('gpt-4o-mini');
  });

  it('resolves a bare model id as the caller with overrideAccess: false', async () => {
    const { findByID, payload, req } = makeContext();
    findByID.mockImplementation(async () => ({ modelId: 'gemini-2.5-flash' }));

    const modelId = await resolvePresetModelId(payload, 'model-doc-2', req);

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'aiModelsOptions',
        id: 'model-doc-2',
        req,
        overrideAccess: false,
      })
    );
    expect(modelId).toBe('gemini-2.5-flash');
  });

  it('honours an inline model reference without a lookup', async () => {
    const { findByID, payload, req } = makeContext();

    const modelId = await resolvePresetModelId(payload, { modelId: 'gpt-4o' }, req);

    expect(modelId).toBe('gpt-4o');
    expect(findByID).not.toHaveBeenCalled();
  });
});
