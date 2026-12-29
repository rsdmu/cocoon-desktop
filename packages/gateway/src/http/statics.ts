import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { HttpError, badRequest, notFound } from "./errors.js";
import { BASE_HEADERS, pageHeaders, type Door } from "./security.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};
/** Vite puts a hash in these names: the same name is always the same bytes. */
const HASHED = /^assets\/(?:.*\/)?[^/]+-[\w-]{8}\.\w+$/;

/** The real file behind an address, or `not_found`: never outside `root`, by dots or by a link. */
async function locate(root: string, pathname: string): Promise<{ file: string; name: string }> {
  let name: string;
  try {
    name = decodeURIComponent(pathname).slice(1) || "index.html";
  } catch {
    throw badRequest();
  }
  if (/[\u0000-\u001f\\:]/.test(name) || name.split("/").some((part) => part === "" || part.startsWith("."))) throw notFound();
  try {
    const base = await realpath(root);
    const file = await realpath(path.join(base, name));
    if (file.startsWith(base + path.sep) && (await stat(file)).isFile()) return { file, name };
  } catch {
    // Missing or unreadable: the same answer, which says nothing about the disk.
  }
  throw notFound();
}

export function createStatics(root: string, hasVoice: () => boolean): (req: IncomingMessage, res: ServerResponse, url: URL, door: Door) => Promise<void> {
  return async (req, res, url, door) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      throw new HttpError("bad_request", badRequest().words, 405, { Allow: "GET, HEAD" });
    }
    const { file, name } = await locate(root, url.pathname);
    const type = MIME[path.extname(name).toLowerCase()];
    if (!type || (name === "word.html" && door === "phone")) throw notFound();
    const html = name.endsWith(".html");
    const headers: Record<string, string | number> = {
      ...BASE_HEADERS,
      ...pageHeaders({ word: name === "word.html", hears: door === "main" && name === "index.html" && hasVoice() }),
      "Content-Type": type,
      "Content-Length": (await stat(file)).size,
      "Cache-Control": html ? "no-store" : HASHED.test(name) ? "public, max-age=31536000, immutable" : "no-cache",
    };
    // Word on the web shows the button's icon from its own address.
    if (door === "word" && name.startsWith("word-icons/")) headers["Cross-Origin-Resource-Policy"] = "cross-origin";
    res.writeHead(200, headers);
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    res.setTimeout(60_000, () => res.destroy());
    // The headers are gone: a client that leaves in the middle is not an error to answer.
    await pipeline(createReadStream(file), res).catch(() => res.destroy());
  };
}
