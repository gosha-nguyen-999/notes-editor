export interface SampleOptions {
  pages?: number;
  depth?: number;
  seed?: number;
}

export const SAMPLE_DEFAULTS = { pages: 450, depth: 8, seed: 1 };
export const LONG_PAGE = "Daily checklist";

const TOP_TOPICS = [
  "Work",
  "Personal",
  "Projects",
  "Reading",
  "Travel",
  "Ideas",
  "Archive",
  "Kế hoạch",
  "Ghi chú",
  "Health",
];

const CHILD_WORDS = [
  "Notes",
  "Sprint",
  "Review",
  "Plan",
  "Draft",
  "Summary",
  "Tasks",
  "Meeting",
  "Research",
  "Log",
  "Checklist",
  "Tài liệu",
  "Họp tuần",
  "Nhật ký",
  "Roadmap",
  "Specs",
];

const PARAGRAPHS = [
  "Keep the scope focused and avoid adding extra moving parts before the core flow feels solid.",
  "Ghi chú ngắn gọn cho việc cần làm trong tuần này, ưu tiên những mục quan trọng trước.",
  "Follow up with the team after testing the latest build on both desktop and phone.",
  "Kiểm tra lại danh sách công việc và cập nhật tiến độ trước buổi họp chiều thứ sáu.",
  "Plain markdown files stay fast to search, easy to diff, and safe to read without any special tool.",
  "Tổng hợp ý tưởng mới, liên kết tham khảo và các bước tiếp theo cho quý tới.",
];

const BULLETS = [
  "Review open items before Friday afternoon",
  "Chuẩn bị tài liệu cho buổi trao đổi tiếp theo",
  "Keep notes concise so headings and lists are easy to scan",
  "Kiểm tra đồng bộ ngoại tuyến trên điện thoại",
  "Sort tasks by impact and effort",
  "Cập nhật việc cần làm trong ngày",
];

const TASKS = [
  "Check sync status after offline edits",
  "Hoàn thành việc cần làm buổi sáng",
  "Organise nested pages and clear old drafts",
  "Đọc lại ghi chú cuộc họp và chốt hành động",
  "Confirm shortcuts match muscle memory",
  "Sắp xếp lại danh sách đọc cuối tuần",
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)];
}

function buildDailyChecklist(rng: () => number): string {
  const lines: string[] = [];
  lines.push(`# ${LONG_PAGE}`);
  lines.push("");
  lines.push("Routine checklist nested up to five levels for typing and folding checks.");
  lines.push("");

  let section = 1;
  while (lines.length < 500) {
    const remaining = 500 - lines.length;
    if (remaining >= 10) {
      lines.push(`## Block ${section} — Việc cần làm`);
      lines.push(`- [${rng() > 0.5 ? "x" : " "}] Section ${section} goal: ${pick(rng, TASKS)}`);
      lines.push(`  - [${rng() > 0.5 ? "x" : " "}] Step ${section}.1: ${pick(rng, TASKS)}`);
      lines.push(`    - [${rng() > 0.5 ? "x" : " "}] Detail ${section}.1.1: ${pick(rng, BULLETS)}`);
      lines.push(`      - [${rng() > 0.5 ? "x" : " "}] Sub-detail ${section}.1.1.1: ${pick(rng, TASKS)}`);
      lines.push(`        - [${rng() > 0.5 ? "x" : " "}] Leaf ${section}.1.1.1.1: ${pick(rng, BULLETS)}`);
      lines.push(`        - [${rng() > 0.5 ? "x" : " "}] Leaf ${section}.1.1.1.2: ${pick(rng, TASKS)}`);
      lines.push(`      - [${rng() > 0.5 ? "x" : " "}] Sub-detail ${section}.1.1.2: ${pick(rng, BULLETS)}`);
      lines.push(`    - [${rng() > 0.5 ? "x" : " "}] Detail ${section}.1.2: ${pick(rng, TASKS)}`);
      lines.push("");
      section += 1;
    } else {
      const level = Math.min(4, (lines.length % 5));
      const pad = " ".repeat(level * 2);
      lines.push(`${pad}- [${rng() > 0.5 ? "x" : " "}] Extra check ${lines.length}: ${pick(rng, TASKS)}`);
    }
  }

  return `${lines.slice(0, 500).join("\n")}\n`;
}

function buildTypicalPage(title: string, rng: () => number): string {
  const targetLines = 100 + Math.floor(rng() * 151); // 100..250 inclusive
  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push("");
  lines.push(pick(rng, PARAGRAPHS));
  lines.push("");

  let section = 1;
  while (lines.length < targetLines) {
    const rem = targetLines - lines.length;
    if (rem >= 12) {
      lines.push(`## Section ${section}`);
      lines.push("");
      lines.push(pick(rng, PARAGRAPHS));
      lines.push("");
      lines.push(`- ${pick(rng, BULLETS)}`);
      lines.push(`  - ${pick(rng, BULLETS)}`);
      lines.push(`- [${rng() > 0.5 ? "x" : " "}] ${pick(rng, TASKS)}`);
      lines.push(`  - [${rng() > 0.5 ? "x" : " "}] ${pick(rng, TASKS)}`);
      if (section % 3 === 0 && targetLines - lines.length >= 6) {
        lines.push("<details>");
        lines.push(`<summary>Extra notes ${section}</summary>`);
        lines.push("");
        lines.push(pick(rng, PARAGRAPHS));
        lines.push("");
        lines.push("</details>");
      }
      lines.push("");
      section += 1;
    } else {
      lines.push(`- [${rng() > 0.5 ? "x" : " "}] ${pick(rng, TASKS)} (${lines.length})`);
    }
  }

  return `${lines.slice(0, targetLines).join("\n")}\n`;
}

/** Deterministically generates a full-scale notes tree for performance checks. */
export function generateSampleNotes(o?: SampleOptions): Record<string, string> {
  const totalPages = Math.max(1, Math.floor(o?.pages ?? SAMPLE_DEFAULTS.pages));
  const maxDepth = Math.max(
    1,
    Math.min(totalPages, Math.floor(o?.depth ?? SAMPLE_DEFAULTS.depth)),
  );
  const seed = o?.seed ?? SAMPLE_DEFAULTS.seed;
  const rng = mulberry32(seed);

  const files: Record<string, string> = {};
  const usedByParent = new Map<string, Set<string>>();
  const nodesByDepth: string[][] = Array.from({ length: maxDepth + 1 }, () => []);

  const reserve = (parent: string, desired: string): string => {
    let taken = usedByParent.get(parent);
    if (!taken) {
      taken = new Set<string>();
      usedByParent.set(parent, taken);
    }
    let name = desired.normalize("NFC");
    let n = 2;
    while (taken.has(name.toLowerCase())) {
      name = `${desired} ${n}`.normalize("NFC");
      n += 1;
    }
    taken.add(name.toLowerCase());
    return parent === "" ? name : `${parent}/${name}`;
  };

  // 1. Always create LONG_PAGE at the root
  const longPath = reserve("", LONG_PAGE);
  files[`${longPath}.md`] = buildDailyChecklist(rng);
  nodesByDepth[1].push(longPath);

  if (totalPages === 1) {
    return files;
  }

  // 2. Build one guaranteed deep spine reaching exact maxDepth
  let spineParent = "";
  for (let d = 1; d <= maxDepth && Object.keys(files).length < totalPages; d++) {
    const baseName =
      d === 1 ? pick(rng, TOP_TOPICS) : `${pick(rng, CHILD_WORDS)} ${d}`;
    const pagePath = reserve(spineParent, baseName);
    const title = pagePath.slice(pagePath.lastIndexOf("/") + 1);
    files[`${pagePath}.md`] = buildTypicalPage(title, rng);
    nodesByDepth[d].push(pagePath);
    spineParent = pagePath;
  }

  // 3. Seed several top-level roots so the tree looks realistic
  const extraRoots = Math.min(8, Math.max(0, totalPages - Object.keys(files).length));
  for (let i = 0; i < extraRoots; i++) {
    const baseName = TOP_TOPICS[(i + Math.floor(rng() * TOP_TOPICS.length)) % TOP_TOPICS.length];
    const pagePath = reserve("", baseName);
    files[`${pagePath}.md`] = buildTypicalPage(pagePath, rng);
    nodesByDepth[1].push(pagePath);
  }

  // 4. Fill remaining pages across depths 1..maxDepth
  let seq = 1;
  while (Object.keys(files).length < totalPages) {
    // Pick a depth weighted toward shallower levels (1..maxDepth)
    const roll = rng();
    let chosenDepth: number;
    if (maxDepth === 1 || roll < 0.08) {
      chosenDepth = 1;
    } else {
      const candidateDepths: number[] = [];
      for (let d = 2; d <= maxDepth; d++) {
        if (nodesByDepth[d - 1].length > 0) {
          candidateDepths.push(d);
        }
      }
      // Bias slightly toward depths 2..5 while still populating deep levels
      const idx = Math.floor(Math.pow(rng(), 1.35) * candidateDepths.length);
      chosenDepth = candidateDepths[Math.min(candidateDepths.length - 1, idx)];
    }

    const parent =
      chosenDepth === 1
        ? ""
        : pick(rng, nodesByDepth[chosenDepth - 1].filter((p) => p !== LONG_PAGE));
    const safeParent =
      chosenDepth > 1 && !parent ? nodesByDepth[chosenDepth - 1][0] : parent;

    const baseName = `${pick(rng, CHILD_WORDS)} ${seq}`;
    seq += 1;
    const pagePath = reserve(safeParent, baseName);
    const title = pagePath.slice(pagePath.lastIndexOf("/") + 1);
    files[`${pagePath}.md`] = buildTypicalPage(title, rng);
    nodesByDepth[chosenDepth].push(pagePath);
  }

  return files;
}
