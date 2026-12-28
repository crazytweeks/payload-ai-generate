import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type { UIMessage } from 'ai';
import { convertToModelMessages, stepCountIs, streamText } from 'ai';
import type { Payload, PayloadHandler, PayloadRequest } from 'payload';
import { guardedStreamError, guardRefusalResponse } from '../ai-service/guard';
import type { AIGuardableModel, AIPluginOptions, AIReferenceDataSource } from '../ai-types';
import { aiComposerCollectionSlug } from '../collections/constants';
import { buildComposerSystemPrompt } from '../composer/prompt';
import { createReferenceTools } from '../tools/referenceTools';

/**
 * Persists the finished composer conversation onto the caller's session doc.
 *
 * The write runs as the caller: `req` joins the request context (user +
 * transaction) and `overrideAccess: false` means an unauthenticated or
 * unauthorized caller fails closed through the collection's access control
 * instead of silently writing behind their back.
 */
export const persistComposerSession = async ({
  assistantText,
  payload,
  priorMessages,
  req,
  sessionId,
}: {
  assistantText: string;
  payload: Payload;
  priorMessages: UIMessage[];
  req: PayloadRequest;
  sessionId: string;
}): Promise<void> => {
  const finalMessages = [
    ...priorMessages,
    {
      id: `assistant-${Date.now()}`,
      role: 'assistant',
      content: assistantText,
      parts: [{ type: 'text', text: assistantText }],
    },
  ];

  // Try to extract the JSON plan to save it properly
  let extractedPlan = null;
  const match = assistantText.match(/```json\s*\n([\s\S]*?)\n\s*```/);
  if (match && match[1]) {
    try {
      extractedPlan = JSON.parse(match[1]);
    } catch (e) {
      payload.logger.warn({ msg: 'Failed to parse JSON plan from composer output' });
    }
  }

  const updateData: any = { messages: finalMessages };
  if (extractedPlan) {
    updateData.plan = extractedPlan;
  }

  await payload.update({
    collection: aiComposerCollectionSlug,
    id: sessionId,
    data: updateData,
    req,
    overrideAccess: false,
  });
};

function resolveModel(pluginOptions: AIPluginOptions) {
  const openaiKey = pluginOptions.openaiApiKey ?? process.env.OPENAI_API_KEY;
  if (openaiKey) {
    const openai = createOpenAI({ apiKey: openaiKey });
    return { model: openai('gpt-4o'), modelId: 'gpt-4o', provider: 'openai' as const };
  }
  const googleKey = pluginOptions.googleApiKey ?? process.env.GOOGLE_AI_API;
  if (googleKey) {
    const google = createGoogleGenerativeAI({ apiKey: googleKey });
    return {
      model: google('gemini-2.5-flash'),
      modelId: 'gemini-2.5-flash',
      provider: 'google' as const,
    };
  }
  throw new Error('No AI provider configured. Set OPENAI_API_KEY or GOOGLE_AI_API.');
}

export const composerEndpointHandler: PayloadHandler = async (req) => {
  // AI generation is an authenticated studio tool — reject anonymous callers
  // before spending model budget or touching Payload.
  if (!req.user) {
    return Response.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const pluginOptions = (req.payload.config.custom?.aiPluginOptions ?? {}) as AIPluginOptions;

  if (typeof req.json !== 'function') {
    return Response.json({ error: 'Request body not available.' }, { status: 400 });
  }

  const body = (await req.json()) as {
    messages: UIMessage[];
    presetId?: string;
    references?: AIReferenceDataSource[];
    sessionId?: string;
  };

  const { model: baseModel, modelId, provider } = resolveModel(pluginOptions);

  let model: AIGuardableModel = baseModel;
  if (pluginOptions.guardModel) {
    try {
      model = await pluginOptions.guardModel({ model: baseModel, modelId, provider, req });
    } catch (error) {
      return guardRefusalResponse(error);
    }
  }

  const requestTools = createReferenceTools({
    payload: req.payload,
    pluginOptions,
    references: body.references ?? [],
    req,
  });

  const hasTools = Object.keys(requestTools).length > 0;

  req.payload.logger.info({
    msg: '[composer] POST',
    provider,
    messageCount: body.messages.length,
    referenceCount: body.references?.length ?? 0,
    hasTools,
  });

  const initialMessages = body.messages;
  if (!initialMessages || initialMessages.length === 0) {
    return Response.json({ error: 'messages are required' }, { status: 400 });
  }

  const result = streamText({
    model,
    system: buildComposerSystemPrompt(body.references ?? []),
    messages: await convertToModelMessages(initialMessages),
    tools: hasTools ? requestTools : undefined,
    stopWhen: stepCountIs(12),
    onStepFinish: ({ toolCalls, toolResults, text, finishReason }) => {
      req.payload.logger.info({
        msg: '[composer] step',
        finishReason,
        textLength: text?.length ?? 0,
        toolCalls: toolCalls?.map((tc) => tc.toolName),
        toolResults: toolResults?.length ?? 0,
      });
    },
    onFinish: async ({ text, finishReason, usage, response }) => {
      req.payload.logger.info({
        msg: '[composer] done',
        finishReason,
        textLength: text.length,
        inputTokens: usage?.inputTokens,
        outputTokens: usage?.outputTokens,
      });

      if (body.sessionId) {
        try {
          await persistComposerSession({
            assistantText: text,
            payload: req.payload,
            priorMessages: body.messages,
            req,
            sessionId: body.sessionId,
          });
        } catch (err) {
          req.payload.logger.error({ msg: 'Failed to persist composer session', err });
        }
      }
    },
  });

  return pluginOptions.guardModel
    ? result.toUIMessageStreamResponse({ onError: guardedStreamError })
    : result.toUIMessageStreamResponse();
};
