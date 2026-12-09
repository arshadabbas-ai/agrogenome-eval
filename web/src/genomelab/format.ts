/** Display-only layout for sequence strings; never used for copy or export. */
export const SEQUENCE_PREVIEW_LIMIT = 6_000;
export const LINE_WIDTH = 60;
export const GROUP_WIDTH = 10;

export function formatSequence(
  sequence: string,
  limit = SEQUENCE_PREVIEW_LIMIT,
): string {
  const shown = sequence.slice(0, limit);
  const lastStart = Math.max(
    1,
    Math.floor((shown.length - 1) / LINE_WIDTH) * LINE_WIDTH + 1,
  );
  const width = String(lastStart).length;
  const lines: string[] = [];
  for (let start = 0; start < shown.length; start += LINE_WIDTH) {
    const line = shown.slice(start, start + LINE_WIDTH);
    const groups = line.match(new RegExp(`.{1,${GROUP_WIDTH}}`, "g")) ?? [];
    lines.push(`${String(start + 1).padStart(width, " ")}  ${groups.join(" ")}`);
  }
  return lines.join("\n");
}
