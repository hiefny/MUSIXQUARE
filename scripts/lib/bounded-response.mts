/**
 * Reading an HTTP answer within a deadline and a size limit, shared by the
 * drift audit and the R2 policy recovery. An answer that is late, too large or
 * not JSON fails, and its body is cancelled.
 */

/** Makes the error of the calling tool, so that it can tell its own refusals apart. */
export type CreateError = (message: string, options?: ErrorOptions) => Error;

const plainError: CreateError = (message, options) => new Error(message, options);

export interface BoundedReadOptions {
  readonly signal: AbortSignal;
  /** Starts every error message. */
  readonly label: string;
  readonly createError?: CreateError;
}

function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>, reason: unknown): void {
  try {
    reader.cancel(reason).catch(() => undefined);
  } catch {
    // Cancellation is resource cleanup only. It must never hide or delay the
    // primary protocol/cap/timeout error.
  }
}

function timeoutError(label: string, createError: CreateError): Error {
  return createError(`${label} response timed out.`);
}

export function cancelResponseBody(response: Response, reason: unknown): void {
  try {
    const cancellation = response.body?.cancel(reason);
    if (cancellation && typeof cancellation.catch === 'function') {
      void cancellation.catch(() => undefined);
    }
  } catch {
    // Cancellation is resource cleanup only. It must never hide or delay the
    // primary protocol/cap error.
  }
}

async function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
  label: string,
  createError: CreateError,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (signal.aborted) throw timeoutError(label, createError);
  let rejectOnAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    rejectOnAbort = () => reject(timeoutError(label, createError));
    signal.addEventListener('abort', rejectOnAbort, { once: true });
  });
  try {
    return await Promise.race([reader.read(), aborted]);
  } finally {
    if (rejectOnAbort) signal.removeEventListener('abort', rejectOnAbort);
  }
}

export async function readJsonResponse(
  response: Response,
  {
    signal,
    label,
    maxBytes,
    createError = plainError,
  }: BoundedReadOptions & { readonly maxBytes: number },
): Promise<unknown> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    cancelResponseBody(response, `${label} exceeded the response ceiling.`);
    throw createError(`${label} exceeded the ${maxBytes}-byte response ceiling.`);
  }

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const reader = response.body?.getReader();
  if (reader) {
    try {
      while (true) {
        const { done, value } = await readChunk(reader, signal, label, createError);
        if (done) break;
        byteLength += value.byteLength;
        if (byteLength > maxBytes) {
          cancelReader(reader, `${label} exceeded the response ceiling.`);
          throw createError(`${label} exceeded the ${maxBytes}-byte response ceiling.`);
        }
        chunks.push(value);
      }
    } catch (error) {
      cancelReader(reader, `${label} response read stopped.`);
      throw error;
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // A pending read can retain the lock after a timeout. The primary
        // bounded-read error remains authoritative.
      }
    }
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    throw createError(`${label} did not return valid UTF-8 JSON.`, { cause: error });
  }
}

function absorbLateFetch(fetchPromise: Promise<Response>, label: string): void {
  void fetchPromise.then(
    (response) => {
      cancelResponseBody(response, `${label} response arrived after its deadline.`);
    },
    () => undefined,
  );
}

export async function waitForResponse(
  fetchPromise: Promise<Response>,
  { signal, label, createError = plainError }: BoundedReadOptions,
): Promise<Response> {
  if (signal.aborted) {
    absorbLateFetch(fetchPromise, label);
    throw timeoutError(label, createError);
  }

  let rejectOnAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    rejectOnAbort = () => reject(timeoutError(label, createError));
    signal.addEventListener('abort', rejectOnAbort, { once: true });
  });
  try {
    const response = await Promise.race([fetchPromise, aborted]);
    if (signal.aborted) {
      cancelResponseBody(response, `${label} response arrived after its deadline.`);
      throw timeoutError(label, createError);
    }
    return response;
  } catch (error) {
    if (signal.aborted) {
      absorbLateFetch(fetchPromise, label);
      throw timeoutError(label, createError);
    }
    throw error;
  } finally {
    if (rejectOnAbort) signal.removeEventListener('abort', rejectOnAbort);
  }
}
