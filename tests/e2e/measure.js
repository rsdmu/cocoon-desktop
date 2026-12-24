/* What an eye with a ruler would find in the page as it stands. Returns sentences, none when all is well. */
({ touch }) => {
  const found = [];
  const root = document.documentElement;
  const wide = window.innerWidth;
  if (root.scrollWidth > wide + 1) found.push(`the page scrolls sideways: ${root.scrollWidth} > ${wide}`);

  const ids = new Map();
  for (const node of document.querySelectorAll("[id]")) ids.set(node.id, (ids.get(node.id) ?? 0) + 1);
  for (const [id, n] of ids) if (n > 1) found.push(`id used ${n} times: ${id}`);

  const seen = (node) => {
    if (node.closest("[inert], [aria-hidden='true']")) return false;
    const box = node.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && node.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const textOf = (id) => document.getElementById(id)?.textContent ?? "";
  const nameOf = (node) =>
    (node.getAttribute("aria-label") || (node.getAttribute("aria-labelledby") ?? "").split(" ").map(textOf).join(" ") ||
      [...(node.labels ?? [])].map((label) => label.textContent).join(" ") || node.textContent || node.getAttribute("title") || "").trim();
  const show = (node) => `<${node.tagName.toLowerCase()} class="${node.className}"> « ${nameOf(node).slice(0, 40)} »`;
  /** What slides under a finger inside its own frame is in reach. */
  const slides = (node) => {
    for (let at = node.parentElement; at && at !== document.body; at = at.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(at).overflowX) && at.scrollWidth > at.clientWidth) return true;
    }
    return false;
  };
  const controls = "button, a[href], input:not([type='hidden']):not([type='file']), select, textarea, [role='button'], [role='switch'], [role='radio'], [role='tab'], [contenteditable='true']";
  const least = touch ? 44 : 24;
  for (const node of document.querySelectorAll(controls)) {
    if (!seen(node)) continue;
    if (!nameOf(node)) found.push(`no name: ${show(node)}`);
    const box = node.getBoundingClientRect();
    if ((box.left < -1 || box.right > wide + 1) && !slides(node)) found.push(`outside the window: ${show(node)} ${Math.round(box.left)}–${Math.round(box.right)}`);
    // A radio or a switch is pressed by its whole label; a link inside a sentence is as high as its line.
    // The words of a row carry its press over the whole of it, with an `::after`.
    const spread = getComputedStyle(node, "::after").position === "absolute" && getComputedStyle(node, "::after").inset === "0px";
    // A field is its box, a part of a segment is as high as its frame.
    const frame = node.closest(".ct-field-box, .ct-segment") ?? node.labels?.[0] ?? (spread ? node.offsetParent : null);
    const target = (frame ?? node).getBoundingClientRect();
    if (node.isContentEditable) continue; // a page to write on, not a button
    const inSentence = node.tagName === "A" && getComputedStyle(node).display === "inline";
    if (!inSentence && Math.min(Math.max(target.width, box.width), Math.max(target.height, box.height)) < least - 0.5) {
      found.push(`smaller than ${least} px: ${show(node)} ${Math.round(target.width)}×${Math.round(target.height)}`);
    }
  }
  return found;
}
