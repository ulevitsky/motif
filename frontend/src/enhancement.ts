// Pure review helpers shared by the editor and automated checks.
export function lockedFragments(text: string): string[] {
  return text.split("\n").filter(line => line.length > 0);
}

export function canAccept(mode: string, target: string, side: string): boolean {
  return mode !== "validate" && (target === "both" || target === side);
}

export function selectPrompts(original: { positive: string; negative: string },
  edited: { positive: string; negative: string }, positive: boolean, negative: boolean) {
  return { positive: positive ? edited.positive : original.positive,
    negative: negative ? edited.negative : original.negative };
}

export function acceptanceEdits(side: "positive" | "negative", candidates: { positive: string; negative: string },
  previouslyApplied: { positive: string; negative: string }) {
  return selectPrompts(previouslyApplied, candidates, side === "positive", side === "negative");
}

export function preservesLocks(original: string, edited: string, fragments: string[]) {
  return fragments.every(fragment => fragment.length > 0 && original.includes(fragment) &&
    edited.split(fragment).length >= original.split(fragment).length);
}

// Word-level LCS, bounded to keep long prompt reviews responsive.
export function textDiff(original: string, enhanced: string): { kind: "same" | "add" | "remove"; text: string }[] {
  const a = original.match(/\s+|[^\s]+/g) ?? [];
  const b = enhanced.match(/\s+|[^\s]+/g) ?? [];
  if (a.length * b.length > 1_000_000) return [{ kind: "remove", text: original }, { kind: "add", text: enhanced }];
  const rows = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    rows[i][j] = a[i] === b[j] ? rows[i + 1][j + 1] + 1 : Math.max(rows[i + 1][j], rows[i][j + 1]);
  const output: ReturnType<typeof textDiff> = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      output.push({ kind: "same", text: a[i++] });
      j++;
    }
    else if (j < b.length && (i === a.length || rows[i][j + 1] >= rows[i + 1][j])) output.push({ kind: "add", text: b[j++] });
    else output.push({ kind: "remove", text: a[i++] });
  }
  return output;
}
