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
  // One goes from one part of the page to the next by their names.
  const parts = [...document.querySelectorAll("main, nav, [role='region'], [role='grid'], section[aria-label]")].filter(seen).map((node) => node.getAttribute("aria-label") ?? "").filter(Boolean);
  for (const name of new Set(parts)) if (parts.filter((one) => one === name).length > 1) found.push(`two parts of the page have one name: ${name}`);
  const controls = "button, a[href], input:not([type='hidden']):not([type='file']), select, textarea, [role='button'], [role='switch'], [role='radio'], [role='tab'], [contenteditable='true']";
  const least = touch ? 44 : 24;
  for (const node of document.querySelectorAll(controls)) {
    if (!seen(node)) continue;
    if (!nameOf(node)) found.push(`no name: ${show(node)}`);
    if (/^(.+?)[,:]? \1$/.test(nameOf(node))) found.push(`its name is said twice: ${show(node)}`);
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

  // A line of words has its whole height: its box does not take its foot.
  for (const node of document.querySelectorAll("body *")) {
    if (![...node.childNodes].some((one) => one.nodeType === 3 && one.textContent.trim()) || !seen(node)) continue;
    const { overflowY, webkitLineClamp } = getComputedStyle(node);
    if (/hidden|clip/.test(overflowY) && webkitLineClamp === "none" && node.scrollHeight > node.clientHeight + 1) {
      found.push(`words cut: ${show(node)} ${node.clientHeight} of ${node.scrollHeight} px`);
    }
  }

  // A press goes to what is under it: no control covers another, and between two decisions each owns its own side.
  const words = [];
  /** What slides it, if something does. */
  const frameOf = (node) => {
    let at = node.parentElement;
    while (at && !(/auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight)) at = at.parentElement;
    return at;
  };
  const at = (x, y) => document.elementFromPoint(x, y)?.closest(controls);
  const coverOf = (node) => {
    const box = node.getBoundingClientRect();
    for (let x = box.left + 1; x < box.right; x += 1) {
      const over = at(x, (box.top + box.bottom) / 2);
      if (over && over !== node && !over.contains(node) && !node.contains(over)) return { over, at: Math.round(x - box.left) };
    }
    return null;
  };
  for (const node of document.querySelectorAll(controls)) {
    if (!seen(node) || node.isContentEditable) continue;
    const box = node.getBoundingClientRect();
    const y = (box.top + box.bottom) / 2;
    if (node.matches(".ct-button")) words.push([node, box]);
    if (!node.matches(".ct-button, .ct-icon-button")) continue;
    let cover = coverOf(node);
    const frame = cover && frameOf(node);
    if (frame && frame !== frameOf(cover.over)) {
      // Brought to the middle of its frame, as one would do with a finger: covered there, it is covered.
      const was = frame.scrollTop;
      const room = frame.getBoundingClientRect();
      frame.scrollTop += y - (room.top + room.bottom) / 2;
      cover = coverOf(node);
      frame.scrollTop = was;
    }
    if (cover) found.push(`covered at ${cover.at} of ${Math.round(box.width)} px: ${show(node)} by ${show(cover.over)}`);
  }
  for (const [node, box] of words) {
    const y = (box.top + box.bottom) / 2;
    const next = words.filter(([, b]) => b.left >= box.right && b.top < y && b.bottom > y).sort((a, b) => a[1].left - b[1].left)[0];
    if (!next || next[1].left - box.right > 60) continue;
    const middle = (box.right + next[1].left) / 2;
    // Two acts on a ground of their own, neither of which decides against the other (« Add a folder », « Add a file »), may stand
    // 8 px apart. One that is solid, that destroys or that is only its words keeps 16 px from any other: « Send » beside
    // « Don't send », « Hold to delete » beside « Keep », « Accept all » beside « Reject all ».
    const least = [node, next[0]].every((one) => one.matches(".ct-button-quiet")) ? 8 : 16;
    if (next[1].left - box.right < least - 0.1) found.push(`too near: ${show(node)} and ${show(next[0])}`);
    for (let x = box.right + 1; x < next[1].left; x += 1) {
      const got = at(x, y);
      if ((got === next[0] && x < middle - 1) || (got === node && x > middle + 1)) {
        found.push(`a press beside ${show(x < middle ? node : next[0])} goes to ${show(got)}`);
        break;
      }
    }
  }
  return found;
}
