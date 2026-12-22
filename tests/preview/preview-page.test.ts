import type { Payload } from 'payload';
import { describe, expect, it, vi } from 'vitest';

const { findByID, getPayloadMock } = vi.hoisted(() => ({
  findByID: vi.fn(),
  getPayloadMock: vi.fn(),
}));

vi.mock('@payload-config', () => ({ default: {} }));
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: true }),
  headers: async () => new Headers({ cookie: 'payload-token=abc' }),
}));
vi.mock('payload', () => ({
  getPayload: getPayloadMock,
}));

import { AIPromptPreviewPage } from '../../src/preview/AIPromptPreviewPage';

/**
 * The RSC preview page has no Payload `req`, so it resolves the viewer from
 * the incoming request cookies and reads with `overrideAccess: false` — the
 * prompt collection's read access decides, and an anonymous visitor fails
 * closed instead of reading draft content through the preview page.
 */

const makePayload = (user: unknown) => {
  getPayloadMock.mockResolvedValue({
    auth: vi.fn(async () => ({ user })),
    config: { custom: {} },
    findByID,
  } as unknown as Payload);
};

describe('AIPromptPreviewPage', () => {
  it('resolves the viewer from cookies and reads as that user', async () => {
    const user = { id: 'admin-1' };
    makePayload(user);
    findByID.mockImplementation(async () => ({ html: '<p>hi</p>' }));

    await AIPromptPreviewPage({ params: { id: 'p1' } });

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'ai-prompts',
        draft: true,
        id: 'p1',
        user,
        overrideAccess: false,
      })
    );
  });

  it('still applies access control for an anonymous visitor', async () => {
    makePayload(null);
    findByID.mockImplementation(async () => ({ html: '<p>hi</p>' }));

    await AIPromptPreviewPage({ params: { id: 'p1' } });

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ user: null, overrideAccess: false })
    );
  });
});
