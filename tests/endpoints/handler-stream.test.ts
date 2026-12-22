import type { Payload, PayloadRequest } from 'payload';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { streamTextMock } = vi.hoisted(() => ({ streamTextMock: vi.fn() }));

vi.mock('ai', () => ({
  convertToModelMessages: async (messages: unknown) => messages,
  stepCountIs: (count: unknown) => count,
  streamText: streamTextMock,
  tool: (config: unknown) => config,
}));

import { composerEndpointHandler } from '../../src/endpoints/composerEndpointHandler';
import { uiGenerateEndpointHandler } from '../../src/endpoints/uiGenerateEndpointHandler';

/**
 * The composer and UI-generate endpoints must persist their results as the
 * caller: the write carries the request (user + transaction context) and runs
 * with `overrideAccess: false`, so an unauthenticated or unauthorized caller
 * fails closed through the collection's access control instead of writing
 * silently behind the AI stream.
 */

type StreamArgs = {
  onFinish: (result: {
    finishReason: string;
    response: unknown;
    text: string;
    usage: unknown;
  }) => Promise<void>;
};

const makeContext = (
  body: unknown,
  user: unknown = { id: 'admin-1' },
  pluginOptions: Record<string, unknown> = {}
) => {
  const update = vi.fn(async () => ({}));
  const create = vi.fn(async () => ({ id: 'created-ui-1' }));
  const payload = {
    config: { custom: { aiPluginOptions: { openaiApiKey: 'test-key', ...pluginOptions } } },
    create,
    logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    update,
  } as unknown as Payload;
  const req = {
    json: async () => body,
    payload,
    user,
  } as unknown as PayloadRequest;

  return { create, payload, req, update };
};

const userMessage = { id: 'm1', parts: [{ text: 'build it', type: 'text' }], role: 'user' };

describe('composerEndpointHandler session persistence', () => {
  beforeEach(() => {
    streamTextMock.mockReset();
    streamTextMock.mockImplementation(() => ({
      toUIMessageStreamResponse: () => new Response('stream'),
    }));
  });

  it('persists the session with req and overrideAccess: false', async () => {
    const { req, update } = makeContext({ messages: [userMessage], sessionId: 'sess-1' });

    await composerEndpointHandler(req);

    expect(streamTextMock).toHaveBeenCalledTimes(1);
    const { onFinish } = streamTextMock.mock.calls[0][0] as StreamArgs;
    await onFinish({ finishReason: 'stop', response: {}, text: 'done', usage: {} });

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'ai-composer',
        id: 'sess-1',
        req,
        overrideAccess: false,
      })
    );
  });

  it('extracts an embedded JSON plan into the same caller-scoped write', async () => {
    const { req, update } = makeContext({ messages: [userMessage], sessionId: 'sess-2' });

    await composerEndpointHandler(req);

    const { onFinish } = streamTextMock.mock.calls[0][0] as StreamArgs;
    const planText = 'here\n```json\n{"steps":["a"]}\n```';
    await onFinish({ finishReason: 'stop', response: {}, text: planText, usage: {} });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ plan: { steps: ['a'] } }),
        req,
        overrideAccess: false,
      })
    );
  });

  it('does not write when no session id was provided', async () => {
    const { req, update } = makeContext({ messages: [userMessage] });

    await composerEndpointHandler(req);

    const { onFinish } = streamTextMock.mock.calls[0][0] as StreamArgs;
    await onFinish({ finishReason: 'stop', response: {}, text: 'done', usage: {} });

    expect(update).not.toHaveBeenCalled();
  });

  it('responds 401 to anonymous callers without spending model budget', async () => {
    const { req } = makeContext({ messages: [userMessage], sessionId: 'sess-401' }, null);

    const res = await composerEndpointHandler(req);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
    expect(streamTextMock).not.toHaveBeenCalled();
  });
});

describe('uiGenerateEndpointHandler artifact persistence', () => {
  const plan = { design: 'a pricing page' };

  beforeEach(() => {
    streamTextMock.mockReset();
    streamTextMock.mockImplementation(() => ({
      toUIMessageStreamResponse: () => new Response('stream'),
    }));
  });

  it('creates the artifact with req and overrideAccess: false', async () => {
    const { create, req } = makeContext({ plan, sessionId: 'sess-3', sessionTitle: 'My UI' });

    await uiGenerateEndpointHandler(req);

    const { onFinish } = streamTextMock.mock.calls[0][0] as StreamArgs;
    await onFinish({ finishReason: 'stop', text: 'done', usage: {} });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'ai-composer-ui',
        data: expect.objectContaining({ composerSession: 'sess-3', title: 'My UI' }),
        req,
        overrideAccess: false,
      })
    );
  });

  it('updates the existing artifact with req and overrideAccess: false', async () => {
    const { req, update } = makeContext({ plan, uiArtifactId: 'ui-9' });

    await uiGenerateEndpointHandler(req);

    const { onFinish } = streamTextMock.mock.calls[0][0] as StreamArgs;
    await onFinish({ finishReason: 'stop', text: 'done', usage: {} });

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'ai-composer-ui',
        id: 'ui-9',
        req,
        overrideAccess: false,
      })
    );
  });

  it('threads req into the collection tools handed to the model', async () => {
    const { req, update } = makeContext(
      { plan, sessionTitle: 'Tools' },
      undefined,
      { referenceCollections: { messages: true } }
    );

    await uiGenerateEndpointHandler(req);

    const { tools } = streamTextMock.mock.calls[0][0] as unknown as {
      tools: Record<string, { execute: (args: Record<string, unknown>) => Promise<unknown> }>;
    };

    await tools.update_document.execute({
      collection: 'messages',
      data: '{"title":"new"}',
      id: 'doc-1',
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'messages', id: 'doc-1', req, overrideAccess: false })
    );
  });

  it('responds 401 to anonymous callers without spending model budget', async () => {
    const { req } = makeContext({ plan }, null);

    const res = await uiGenerateEndpointHandler(req);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
    expect(streamTextMock).not.toHaveBeenCalled();
  });
});
