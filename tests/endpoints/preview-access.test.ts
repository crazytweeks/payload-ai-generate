import type { Payload, PayloadHandler, PayloadRequest } from 'payload';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { previewEndpointHandler } from '../../src/endpoints/previewHandler';

/**
 * The preview endpoint authenticates the caller first, then must read the
 * prompt document as that caller: `overrideAccess: false` keeps the prompt
 * collection's read access in charge, so an authenticated user without read
 * access fails closed (404) instead of previewing any document.
 */

const SECRET = 'preview-secret';

const makeContext = ({
  authUser,
  doc,
  url,
}: {
  authUser?: unknown;
  doc?: unknown;
  url: string;
}) => {
  const auth = vi.fn(async () => ({ user: authUser }));
  const findByID = vi.fn(async () => doc);
  const payload = {
    auth,
    config: { custom: {} },
    findByID,
    logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  } as unknown as Payload;
  const req = {
    headers: new Headers(),
    payload,
    url,
  } as unknown as PayloadRequest;

  return { auth, findByID, payload, req };
};

describe('previewEndpointHandler', () => {
  afterEach(() => {
    delete process.env.PREVIEW_SECRET;
  });

  it('rejects a wrong preview secret before any read', async () => {
    process.env.PREVIEW_SECRET = SECRET;
    const { findByID, req } = makeContext({ url: `http://localhost:3000/api/ai-generate/preview?id=p1&previewSecret=nope` });

    const res = await previewEndpointHandler(req);

    expect(res.status).toBe(403);
    expect(findByID).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated caller before any read', async () => {
    process.env.PREVIEW_SECRET = SECRET;
    const { auth, findByID, req } = makeContext({
      authUser: null,
      url: `http://localhost:3000/api/ai-generate/preview?id=p1&previewSecret=${SECRET}`,
    });

    const res = await previewEndpointHandler(req);

    expect(res.status).toBe(403);
    expect(auth).toHaveBeenCalled();
    expect(findByID).not.toHaveBeenCalled();
  });

  it('reads the document as the verified caller with overrideAccess: false', async () => {
    process.env.PREVIEW_SECRET = SECRET;
    const user = { id: 'admin-1' };
    const { findByID, req } = makeContext({
      authUser: user,
      doc: { css: '', dataJSON: '', html: '<p>hi</p>', js: '', variablesJSON: '' },
      url: `http://localhost:3000/api/ai-generate/preview?id=p1&previewSecret=${SECRET}`,
    });

    const res = await previewEndpointHandler(req);

    expect(res.status).toBe(200);
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'ai-prompts',
        draft: true,
        id: 'p1',
        req,
        overrideAccess: false,
      })
    );
  });
});
