import http from "node:http";

export interface LoopbackHttpResponse {
  ok: boolean;
  status: number;
  text: string;
}

export function toAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) {
    return signal.reason;
  }
  if (typeof signal?.reason === "string" && signal.reason.trim().length > 0) {
    return new Error(signal.reason);
  }
  return new Error("Request aborted.");
}

/**
 * Posts JSON to a local loopback `llama-server` endpoint using `node:http` instead of
 * undici `fetch`, avoiding undici's hardcoded 300-second `UND_ERR_HEADERS_TIMEOUT`
 * during long CPU-only completions while still honoring `AbortSignal` cancellation.
 */
export function postLoopbackJson(
  urlString: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<LoopbackHttpResponse> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(toAbortError(signal));
      return;
    }

    const url = new URL(urlString);
    const body = Buffer.from(JSON.stringify(payload), "utf-8");
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      fn();
    };

    const req = http.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": body.length,
          Connection: "close",
        },
        timeout: 0,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const status = res.statusCode ?? 0;
          finish(() =>
            resolve({
              ok: status >= 200 && status < 300,
              status,
              text: Buffer.concat(chunks).toString("utf-8"),
            }),
          );
        });
        res.on("error", (err) => finish(() => reject(err)));
      },
    );

    const onAbort = () => {
      const err = toAbortError(signal);
      req.destroy(err);
      finish(() => reject(err));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    req.on("error", (err) => finish(() => reject(err)));
    req.end(body);
  });
}
