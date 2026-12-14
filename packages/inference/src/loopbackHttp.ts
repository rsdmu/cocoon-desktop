import http from "node:http";

export interface LoopbackHttpResponse {
  ok: boolean;
  status: number;
  text: string;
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
      reject(signal.reason ?? new Error("Request aborted."));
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
      req.destroy(
        signal?.reason instanceof Error ? signal.reason : new Error("Request aborted."),
      );
      finish(() =>
        reject(signal?.reason instanceof Error ? signal.reason : new Error("Request aborted.")),
      );
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    req.on("error", (err) => finish(() => reject(err)));
    req.end(body);
  });
}
