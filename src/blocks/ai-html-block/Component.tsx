import type { BasePayload } from 'payload';
import { aiPromptCollectionSlug } from '../../collections/constants';
import { AiHtmlBlockComponentClient } from './ClientComponent';
import { withServerReferenceData } from './referenceData';
import type { AiHtmlBlockProps, AiHtmlPromptDoc } from './types';

const fetchPromptDoc = async (
  promptId: number | string,
  payload: BasePayload | undefined
): Promise<AiHtmlPromptDoc | null> => {
  if (!payload) {
    console.error('[AiHtmlBlock] Payload instance is required to fetch prompt document');
    return null;
  }

  if (!promptId) {
    console.error('[AiHtmlBlock] Prompt ID is required to fetch prompt document');
    return null;
  }

  try {
    // Rendering a published page must resolve the prompt doc the editor
    // embedded, even for anonymous visitors. Scoped to the published doc
    // (drafts are never exposed here) and depth 0: the block content was
    // already vetted when the editor attached it to the page.
    const doc = await payload.findByID({
      id: promptId,
      collection: aiPromptCollectionSlug,
      depth: 0,
      draft: false,
      overrideAccess: true,
    });

    // Payload v4 keeps draft-only docs in the main collection and
    // `draft: false` does not add a `_status` filter — never render an
    // unpublished (or malformed) prompt on a public page.
    if ((doc as { _status?: string } | null)?._status !== 'published') {
      return null;
    }

    return (doc as AiHtmlPromptDoc) ?? null;
  } catch (_err) {
    return null;
  }
};

export const resolveAiHtmlPromptDoc = async ({
  code,
  payload,
}: Pick<AiHtmlBlockProps, 'code' | 'payload'>) => {
  if (!code) {
    return null;
  }

  if (typeof code === 'object') {
    // Embedded/populated docs render only when published; legacy embedded
    // objects without `_status` keep rendering.
    const status = (code as { _status?: string })._status;
    if (status !== undefined && status !== 'published') {
      return null;
    }

    return withServerReferenceData(code as AiHtmlPromptDoc, payload);
  }

  return withServerReferenceData(await fetchPromptDoc(code, payload), payload);
};

export const AiHtmlBlockComponent = async ({ code, payload }: AiHtmlBlockProps) => {
  if (!code) {
    return <div>No AI prompt selected</div>;
  }

  const promptDocWithReferences = await resolveAiHtmlPromptDoc({ code, payload });

  return <AiHtmlBlockComponentClient code={promptDocWithReferences} />;
};

export default AiHtmlBlockComponent;
