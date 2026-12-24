/** The usual way to a server on this computer, and only on this computer. */
import { TransportError, type Transport } from "./client.js";

const HERE = new Set(["127.0.0.1", "localhost", "[::1]"]);

function frames(onFrame: (frame: unknown) => void): (chunk: string) => void {
  let rest = "";
  return (chunk) => {
    const rows = (rest + chunk).split(/\r?\n/);
    rest = rows.pop() ?? "";
    for (const row of rows) {
      if (!row.startsWith("data:")) continue;
      const data = row.slice(5).trim();
      if (data && data !== "[DONE]") onFrame(JSON.parse(data));
    }
  };
}

export function loopbackTransport(baseUrl: string): Transport {
  if (!HERE.has(new URL(baseUrl).hostname)) throw new Error("The model must be on this computer");
  return {
    async post(path, body, { signal, onFrame }) {
      const response = await fetch(new URL(path, baseUrl), {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal, redirect: "error",
      });
      if (!response.ok) throw new TransportError(response.status, (await response.text()).slice(0, 500));
      if (!onFrame) return response.json();
      const read = frames(onFrame);
      const decoder = new TextDecoder();
      const reader = response.body!.getReader();
      for (let next = await reader.read(); !next.done; next = await reader.read()) read(decoder.decode(next.value, { stream: true }));
      read("\n");
      return undefined;
    },
  };
}
