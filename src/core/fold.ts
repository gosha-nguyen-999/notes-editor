const COMBINING_MARKS_RE = /\p{M}/gu;
const VIETNAMESE_D_RE = /[đĐ]/g;

/** For matching: NFC, lower case, Vietnamese (and other) accent marks removed, đ/Đ → d. */
export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(COMBINING_MARKS_RE, "")
    .replace(VIETNAMESE_D_RE, "d")
    .toLowerCase()
    .normalize("NFC");
}

/** True if every word of `query` (split on spaces) appears somewhere in `text`, after foldText on both. A blank query matches. */
export function matchesQuery(text: string, query: string): boolean {
  const foldedQuery = foldText(query).trim();
  if (foldedQuery === "") {
    return true;
  }

  const foldedText = foldText(text);
  const words = foldedQuery.split(/\s+/);
  return words.every((word) => foldedText.includes(word));
}
