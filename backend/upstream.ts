/**
 * OAuth resolution fetches JSON before the SDK validates it. Bound the bytes
 * delivered to those validators even when the upstream omits Content-Length.
 */
export function limitResponse(request: typeof fetch): typeof fetch {
  return async (input, init) => {
    const address = input instanceof Request ? input.url : String(input);
    const isXrpc = new URL(address).pathname.startsWith("/xrpc/");
    const limit = isXrpc ? 8 * 1024 * 1024 : 128 * 1024;
    const response = await request(input, init);
    if (!response.body) return response;
    const length = Number(response.headers.get("content-length"));
    if (length > limit) {
      await response.body.cancel();
      throw new Error("Upstream response exceeds its size limit.");
    }

    let count = 0;
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        count += chunk.byteLength;
        if (count > limit) {
          controller.error(new Error("Upstream response exceeds its size limit."));
          return;
        }
        controller.enqueue(chunk);
      },
    }));
    const bounded = new Response(body, response);
    Object.defineProperties(bounded, {
      url: { value: response.url },
      redirected: { value: response.redirected },
      type: { value: response.type },
    });
    return bounded;
  };
}
