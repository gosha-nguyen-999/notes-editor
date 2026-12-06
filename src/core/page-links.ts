export interface PageLink {
  from: number;
  to: number;
  target: string;
  label: string | null;
  displayText: string;
}

function computeFencedLines(lines: string[]): boolean[] {
  const inFence: boolean[] = new Array(lines.length).fill(false);
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].endsWith("\r") ? lines[i].slice(0, -1) : lines[i];
    if (fenceLen === 0) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (open) {
        const marker = open[1];
        const rest = line.slice(open[0].length);
        if (marker[0] !== "`" || !rest.includes("`")) {
          fenceChar = marker[0];
          fenceLen = marker.length;
          inFence[i] = true;
        }
      }
    } else {
      inFence[i] = true;
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
    }
  }

  return inFence;
}

function isEscaped(text: string, index: number, lineStart: number): boolean {
  let backslashes = 0;
  let pos = index - 1;
  while (pos >= lineStart && text[pos] === "\\") {
    backslashes++;
    pos--;
  }
  return backslashes % 2 === 1;
}

function findMatchingBackticks(
  text: string,
  from: number,
  lineEnd: number,
  tickCount: number,
): number {
  let i = from;
  while (i < lineEnd) {
    if (text[i] === "`") {
      let end = i;
      while (end < lineEnd && text[end] === "`") {
        end++;
      }
      if (end - i === tickCount) {
        return end;
      }
      i = end;
    } else {
      i++;
    }
  }
  return -1;
}

function parseLinkContent(
  inner: string,
): { target: string; label: string | null; displayText: string } | null {
  const pipeIdx = inner.indexOf("|");
  const rawTarget = pipeIdx === -1 ? inner : inner.slice(0, pipeIdx);
  const rawLabel = pipeIdx === -1 ? null : inner.slice(pipeIdx + 1);

  const trimmedTarget = rawTarget.normalize("NFC").trim();
  if (trimmedTarget.length === 0) {
    return null;
  }

  const segments = trimmedTarget.split("/").map((seg) => seg.trim());
  if (segments.some((seg) => seg.length === 0)) {
    return null;
  }

  const target = segments.join("/");
  let label: string | null = null;
  if (rawLabel !== null) {
    const trimmedLabel = rawLabel.normalize("NFC").trim();
    if (trimmedLabel.length > 0) {
      label = trimmedLabel;
    }
  }

  const displayText = label !== null ? label : segments[segments.length - 1];
  return { target, label, displayText };
}

/** All valid `[[target]]` and `[[target|label]]` links in `text`, sorted by `from`. */
export function findPageLinks(text: string): PageLink[] {
  const lines = text.split("\n");
  const inFence = computeFencedLines(lines);
  const results: PageLink[] = [];

  let lineStart = 0;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx];
    const lineEnd =
      lineStart +
      (rawLine.endsWith("\r") ? rawLine.length - 1 : rawLine.length);

    if (!inFence[lineIdx]) {
      let i = lineStart;
      while (i < lineEnd) {
        const ch = text[i];

        // Skip inline backtick code spans on the same line
        if (ch === "`" && !isEscaped(text, i, lineStart)) {
          let tickEnd = i;
          while (tickEnd < lineEnd && text[tickEnd] === "`") {
            tickEnd++;
          }
          const tickCount = tickEnd - i;
          const closeEnd = findMatchingBackticks(
            text,
            tickEnd,
            lineEnd,
            tickCount,
          );
          if (closeEnd !== -1) {
            i = closeEnd;
          } else {
            i = tickEnd;
          }
          continue;
        }

        // Check for [[...]]
        if (ch === "[" && i + 1 < lineEnd && text[i + 1] === "[") {
          const escaped = isEscaped(text, i, lineStart);
          const isEmbed =
            i > lineStart &&
            text[i - 1] === "!" &&
            !isEscaped(text, i - 1, lineStart);

          if (!escaped && !isEmbed) {
            let k = i + 2;
            let foundClose = -1;
            while (k < lineEnd) {
              const c = text[k];
              if (c === "[") {
                break;
              }
              if (c === "]") {
                if (k + 1 < lineEnd && text[k + 1] === "]") {
                  foundClose = k;
                }
                break;
              }
              k++;
            }

            if (foundClose !== -1) {
              const parsed = parseLinkContent(text.slice(i + 2, foundClose));
              if (parsed !== null) {
                results.push({
                  from: i,
                  to: foundClose + 2,
                  target: parsed.target,
                  label: parsed.label,
                  displayText: parsed.displayText,
                });
                i = foundClose + 2;
                continue;
              }
            }
          }
        }

        i++;
      }
    }

    lineStart += rawLine.length + 1;
  }

  return results;
}

/** Formats a page link: `[[target]]`, or `[[target|label]]` when `label` is non-empty after trimming (both NFC). */
export function formatPageLink(target: string, label?: string | null): string {
  const normTarget = target
    .normalize("NFC")
    .trim()
    .split("/")
    .map((seg) => seg.trim())
    .join("/");
  const normLabel = label != null ? label.normalize("NFC").trim() : "";
  return normLabel.length > 0
    ? `[[${normTarget}|${normLabel}]]`
    : `[[${normTarget}]]`;
}

/** Text left behind when removing a link: `link.displayText`. */
export function unwrapPageLink(link: PageLink): string {
  return link.displayText;
}

/** Rewrites every page link in `text` whose target is `fromPath` or inside `fromPath` (matched segment-by-segment,
 *  NFC and case-insensitively) so that prefix becomes `toPath`, keeping any custom `|label` intact. */
export function remapPageLinks(
  text: string,
  fromPath: string,
  toPath: string,
): string {
  if (!fromPath || !toPath) {
    return text;
  }

  const links = findPageLinks(text);
  if (links.length === 0) {
    return text;
  }

  const fromSegs = fromPath
    .normalize("NFC")
    .split("/")
    .map((seg) => seg.toLowerCase());
  const normTo = toPath.normalize("NFC");

  let out = "";
  let pos = 0;
  let changed = false;

  for (const link of links) {
    const targetSegs = link.target.split("/");
    if (targetSegs.length < fromSegs.length) {
      continue;
    }

    let matches = true;
    for (let j = 0; j < fromSegs.length; j++) {
      if (targetSegs[j].toLowerCase() !== fromSegs[j]) {
        matches = false;
        break;
      }
    }

    if (!matches) {
      continue;
    }

    const rest = targetSegs.slice(fromSegs.length);
    const newTarget = rest.length > 0 ? `${normTo}/${rest.join("/")}` : normTo;
    const replacement = formatPageLink(newTarget, link.label);

    out += text.slice(pos, link.from) + replacement;
    pos = link.to;
    changed = true;
  }

  if (!changed) {
    return text;
  }

  return out + text.slice(pos);
}
