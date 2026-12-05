export interface Toggle {
  detailsLine: number;
  summaryLine: number;
  closeLine: number;
  title: string;
  defaultOpen: boolean;
  depth: number;
  parent: number | null;
}

export function decodeTitle(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

export function isOpen(t: Toggle, peeked: boolean): boolean {
  return peeked ? !t.defaultOpen : t.defaultOpen;
}

function computeFencedLines(lines: string[]): boolean[] {
  const inFence: boolean[] = new Array(lines.length).fill(false);
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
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

const DETAILS_OPEN_RE = /^[ \t]*<details([ \t]+open)?[ \t]*>[ \t]*$/i;
const DETAILS_CLOSE_RE = /^[ \t]*<\/details>[ \t]*$/i;
const SUMMARY_RE = /^[ \t]*<summary>(.*)<\/summary>[ \t]*$/i;

interface OpenFrame {
  detailsLine: number;
  defaultOpen: boolean;
  summaryLine: number | null;
  title: string;
  waitingForSummary: boolean;
}

interface RawToggle {
  detailsLine: number;
  summaryLine: number;
  closeLine: number;
  title: string;
  defaultOpen: boolean;
}

/** Toggles in document order. Tags must be alone on their line (spaces allowed); none inside fenced code.
 *  A toggle without a summary line, or never closed, is ignored. */
export function findToggles(doc: string): Toggle[] {
  const lines = doc.split("\n");
  const inFence = computeFencedLines(lines);

  const stack: OpenFrame[] = [];
  const raw: RawToggle[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (inFence[i]) continue;
    const line = lines[i];
    const lineNum = i + 1;

    if (stack.length > 0 && stack[stack.length - 1].waitingForSummary) {
      if (line.trim() === "") {
        continue;
      }
      const top = stack[stack.length - 1];
      top.waitingForSummary = false;
      const sm = SUMMARY_RE.exec(line);
      if (sm) {
        top.summaryLine = lineNum;
        top.title = decodeTitle(sm[1]);
        continue;
      }
      // Not a summary line: fall through so <details> or </details> on this line is still processed
    }

    const dm = DETAILS_OPEN_RE.exec(line);
    if (dm) {
      stack.push({
        detailsLine: lineNum,
        defaultOpen: dm[1] !== undefined,
        summaryLine: null,
        title: "",
        waitingForSummary: true,
      });
      continue;
    }

    if (DETAILS_CLOSE_RE.test(line)) {
      if (stack.length > 0) {
        const frame = stack.pop()!;
        if (frame.summaryLine !== null) {
          raw.push({
            detailsLine: frame.detailsLine,
            summaryLine: frame.summaryLine,
            closeLine: lineNum,
            title: frame.title,
            defaultOpen: frame.defaultOpen,
          });
        }
      }
    }
  }

  raw.sort((a, b) => a.detailsLine - b.detailsLine);

  const result: Toggle[] = [];
  const ancestors: number[] = [];

  for (const r of raw) {
    while (
      ancestors.length > 0 &&
      result[ancestors[ancestors.length - 1]].closeLine < r.detailsLine
    ) {
      ancestors.pop();
    }
    const parent =
      ancestors.length > 0 ? ancestors[ancestors.length - 1] : null;
    const depth = ancestors.length;
    const idx = result.length;
    result.push({
      detailsLine: r.detailsLine,
      summaryLine: r.summaryLine,
      closeLine: r.closeLine,
      title: r.title,
      defaultOpen: r.defaultOpen,
      depth,
      parent,
    });
    ancestors.push(idx);
  }

  return result;
}
