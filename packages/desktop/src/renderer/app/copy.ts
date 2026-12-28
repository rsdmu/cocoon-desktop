/** Refuses as the browser does: the caller says so. */
export async function toClipboard({ text, html }: { text: string; html?: string }): Promise<void> {
  if (!html || typeof ClipboardItem === "undefined" || !navigator.clipboard.write) return navigator.clipboard.writeText(text);
  const blob = (words: string, type: string) => new Blob([words], { type });
  await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob(text, "text/plain"), "text/html": blob(html, "text/html") })]);
}
