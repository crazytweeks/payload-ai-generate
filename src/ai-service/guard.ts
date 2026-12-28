/** An error the model guard wants the caller to see. */
export const isExposedError = (error: unknown): error is Error & { status?: number } =>
  error instanceof Error && (error as { expose?: unknown }).expose === true;

/** Stream `onError` for guarded endpoints: only exposed messages reach the client. */
export const guardedStreamError = (error: unknown) =>
  isExposedError(error) ? error.message : 'An error occurred.';

export const guardRefusalResponse = (error: unknown) =>
  isExposedError(error)
    ? Response.json({ error: error.message }, { status: error.status ?? 403 })
    : Response.json({ error: 'AI generation is not available right now.' }, { status: 500 });
