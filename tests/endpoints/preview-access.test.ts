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
  findByIdError,
  url,
}: {
  authUser?: unknown;
  doc?: unknown;
  findByIdError?: unknown;
  url: string;
}) => {
  const auth = vi.fn(async () => ({ user: authUser }));
  const findByID = vi.fn(async () => {
    if (findByIdError) {
      throw findByIdError;
    }
    return doc;
  });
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

  it('fails closed when no secret is configured', async () => {
    // PREVIEW_SECRET intentionally unset for this test (afterEach clears it).
    const { findByID, req } = makeContext({
      url: 'http://localhost:3000/api/ai-generate/preview?id=p1',
    });

    const res = await previewEndpointHandler(req);

    expect(res.status).toBe(403);
    expect(findByID).not.toHaveBeenCalled();
  });

  it('compares the secret in constant time (timingSafeEqual, length-guarded)', async () => {
    process.env.PREVIEW_SECRET = SECRET;
    // A prefix of the real secret must not be accepted.
    const { findByID, req } = makeContext({
      url: `http://localhost:3000/api/ai-generate/preview?id=p1&previewSecret=${SECRET.slice(0, 4)}`,
    });

    const res = await previewEndpointHandler(req);

    expect(res.status).toBe(403);
    expect(findByID).not.toHaveBeenCalled();
  });

  it('reads the document as the verified caller with overrideAccess: false', async () => {
    process.env.PREVIEW_SECRET = SECRET;
    const user = { id: 'admin-1' };
    const { auth, findByID, req } = makeContext({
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

    // Auth runs with API-key auto-login disabled: a URL secret must never
    // mint a privileged session by itself.
    const [authArgs] = auth.mock.calls[0] as unknown as [{ headers: Headers }];
    expect(authArgs.headers.get('DisableAutologin')).toBe('true');
  });

  it('fails closed with 404 (no oracle) when access control denies the read', async () => {
    process.env.PREVIEW_SECRET = SECRET;
    const { findByID, req } = makeContext({
      authUser: { id: 'restricted-1' },
      doc: { html: '<p>secret draft</p>' },
      findByIdError: Object.assign(new Error('Not allowed to perform this action.'), {
        name: 'Forbidden',
      }),
      url: `http://localhost:3000/api/ai-generate/preview?id=p1&previewSecret=${SECRET}`,
    });

    const res = await previewEndpointHandler(req);

    expect(res.status).toBe(404);
    expect(await res.text()).toBe('Preview document not found');
    expect(findByID).toHaveBeenCalledTimes(1);
  });
});
