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

const makeReq = (body: unknown, pluginOptions: Record<string, unknown>) => {
  const payload = {
    config: { custom: { aiPluginOptions: { openaiApiKey: 'test-key', ...pluginOptions } } },
    logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  } as unknown as Payload;
  return { json: async () => body, payload, user: { id: 'u1' } } as unknown as PayloadRequest;
};

const cases = [
  ['composer', composerEndpointHandler, { messages: [{ role: 'user', parts: [] }] }],
  ['ui-generate', uiGenerateEndpointHandler, { plan: { design: 'x' } }],
] as const;

describe.each(cases)('%s model guard', (_name, handler, body) => {
  const toResponse = vi.fn(() => new Response('ok'));
  beforeEach(() => {
    toResponse.mockClear();
    streamTextMock.mockReset();
    streamTextMock.mockReturnValue({ toUIMessageStreamResponse: toResponse });
  });

  it('is unchanged without a guard', async () => {
    await handler(makeReq(body, {}));
    expect(toResponse).toHaveBeenCalledWith();
  });

  it('uses the model the guard returns and shows only exposed stream errors', async () => {
    const wrapped = { wrapped: true };
    const guardModel = vi.fn(async () => wrapped);
    await handler(makeReq(body, { guardModel }));
    expect(guardModel).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'openai', modelId: 'gpt-4o' })
    );
    expect(streamTextMock.mock.calls[0]?.[0].model).toBe(wrapped);
    const { onError } = (
      toResponse.mock.calls[0] as unknown as [{ onError: (e: unknown) => string }]
    )[0];
    expect(onError(Object.assign(new Error('Limit reached'), { expose: true }))).toBe(
      'Limit reached'
    );
    expect(onError(new Error('secret detail'))).toBe('An error occurred.');
  });

  it('refuses before calling a model when the guard throws', async () => {
    const guardModel = () => {
      throw Object.assign(new Error('Select a business.'), { expose: true, status: 409 });
    };
    const response = await handler(makeReq(body, { guardModel }));
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: 'Select a business.' });
    expect(streamTextMock).not.toHaveBeenCalled();
  });
});
