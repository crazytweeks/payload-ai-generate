import type { BasePayload } from 'payload';
import { describe, expect, it, vi } from 'vitest';
import { resolveAiHtmlPromptDoc } from '../../src/blocks/ai-html-block/Component';
import { resolveAiComposerUiDoc } from '../../src/blocks/ai-composer-ui-block/Component';

/**
 * Public pages render embedded AI block docs through an overrideAccess
 * lookup, so the doc's own status guards apply here: unpublished prompts
 * (`_status` — Payload v4 keeps draft-only docs in the main collection and
 * `draft: false` adds no filter) and unfinished UI artifacts (`status`) never
 * render. Legacy embedded docs without a status field keep rendering.
 */

const makePayload = (findByIDImpl: () => Promise<unknown>) => {
  const findByID = vi.fn(findByIDImpl);
  return { findByID, payload: { findByID } as unknown as BasePayload };
};

describe('ai-html-block prompt resolution', () => {
  it('renders fetched published prompts only', async () => {
    const { findByID, payload } = makePayload(async () => ({
      _status: 'published',
      html: '<p>hi</p>',
      referenceCollections: [],
    }));

    const doc = await resolveAiHtmlPromptDoc({ code: 'p1', payload });

    expect(doc).not.toBeNull();
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ draft: false, overrideAccess: true })
    );
  });

  it('never renders draft-only fetched prompts', async () => {
    const { payload } = makePayload(async () => ({ _status: 'draft', html: '<p>wip</p>' }));

    expect(await resolveAiHtmlPromptDoc({ code: 'p1', payload })).toBeNull();
  });

  it('fails closed when a fetched prompt has no _status', async () => {
    const { payload } = makePayload(async () => ({ html: '<p>legacy</p>' }));

    expect(await resolveAiHtmlPromptDoc({ code: 'p1', payload })).toBeNull();
  });

  it('rejects embedded draft objects but keeps legacy embedded docs', async () => {
    const draftEmbedded = { _status: 'draft', html: '<p>wip</p>' } as never;
    expect(
      await resolveAiHtmlPromptDoc({ code: draftEmbedded, payload: {} as BasePayload })
    ).toBeNull();

    const legacy = { html: '<p>ok</p>' } as never;
    const doc = await resolveAiHtmlPromptDoc({ code: legacy, payload: {} as BasePayload });
    expect(doc).not.toBeNull();
  });
});

describe('ai-composer-ui-block artifact resolution', () => {
  it('renders fetched complete artifacts only', async () => {
    const { findByID, payload } = makePayload(async () => ({ files: [], status: 'complete' }));

    const doc = await resolveAiComposerUiDoc({ composerUI: 'ui-1', payload });

    expect(doc).not.toBeNull();
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ overrideAccess: true })
    );
  });

  it('never renders unfinished fetched artifacts', async () => {
    for (const status of ['draft', 'generating', 'error']) {
      const { payload } = makePayload(async () => ({ status }));

      expect(await resolveAiComposerUiDoc({ composerUI: 'ui-1', payload })).toBeNull();
    }
  });

  it('keeps legacy embedded docs without a status and rejects non-complete ones', async () => {
    const legacy = await resolveAiComposerUiDoc({
      composerUI: { files: [] } as never,
      payload: {} as BasePayload,
    });
    expect(legacy).not.toBeNull();

    const generating = await resolveAiComposerUiDoc({
      composerUI: { status: 'generating' } as never,
      payload: {} as BasePayload,
    });
    expect(generating).toBeNull();
  });
});
