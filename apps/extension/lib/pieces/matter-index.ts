// P3 A1, step 2 (docs/plans/P3.md): every attached word on the page has a place in one compact
// record, with no bodies. Each word is a box (document px, f32) and where its text is (the
// block's index in the reading, and its start and end, UTF-16), grouped by its text line, so a
// zone read or a wake check asks the record instead of walking the page. Lines are added in id
// order; sealing trims the arrays to their contents.

/** A word as recorded: its box, document px, its block (index in the reading), start and end, and its line. */
export type IndexedWord = { x: number; y: number; w: number; h: number; block: number; start: number; end: number; line: number };
type Box = { x: number; y: number; w: number; h: number };

/** Four f32 for the box, three i32 for the text and one for the line. */
export const WORD_BYTES = 32;
/** A line's id, first word and count, i32 each. */
const LINE_BYTES = 12;

export const createMatterIndex = (capacity = 1024) => {
  let box = new Float32Array(capacity * 4);
  let text = new Int32Array(capacity * 4);
  let lineId = new Int32Array(Math.max(16, capacity >> 3));
  let lineFirst = new Int32Array(lineId.length);
  let lineCount = new Int32Array(lineId.length);
  let n = 0;
  let lines = 0;
  let sealed = false;

  const find = (id: number): number => {
    let lo = 0;
    let hi = lines - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const v = lineId[mid]!;
      if (v === id) return mid;
      if (v < id) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  };
  const grow = <T extends Float32Array | Int32Array>(a: T, size: number): T => {
    const b = new (a.constructor as new (n: number) => T)(size);
    b.set(a.subarray(0, Math.min(a.length, size)));
    return b;
  };

  return {
    /** Records a line's words once; a line already recorded is left as it is. */
    addLine(line: number, words: readonly Omit<IndexedWord, "line">[]): void {
      if (find(line) >= 0) return;
      if (sealed) throw new Error("the matter index is sealed");
      if (lines > 0 && line < lineId[lines - 1]!) throw new Error("lines are added in id order");
      if (lines === lineId.length) {
        lineId = grow(lineId, lines * 2);
        lineFirst = grow(lineFirst, lines * 2);
        lineCount = grow(lineCount, lines * 2);
      }
      if (n + words.length > box.length / 4) {
        const size = Math.max(n + words.length, (box.length / 4) * 2);
        box = grow(box, size * 4);
        text = grow(text, size * 4);
      }
      lineId[lines] = line;
      lineFirst[lines] = n;
      lineCount[lines] = words.length;
      lines++;
      for (const w of words) {
        box.set([w.x, w.y, w.w, w.h], n * 4);
        text.set([w.block, w.start, w.end, line], n * 4);
        n++;
      }
    },
    hasLine: (line: number): boolean => find(line) >= 0,
    /** The line's recorded words whose box lies inside `z`, left to right as recorded. */
    wordsOn(line: number, z: Box): IndexedWord[] {
      const i = find(line);
      if (i < 0) return [];
      const out: IndexedWord[] = [];
      for (let k = lineFirst[i]!, end = k + lineCount[i]!; k < end; k++) {
        const x = box[k * 4]!, y = box[k * 4 + 1]!, w = box[k * 4 + 2]!, h = box[k * 4 + 3]!;
        if (x < z.x || y < z.y || x + w > z.x + z.w || y + h > z.y + z.h) continue;
        out.push({ x, y, w, h, block: text[k * 4]!, start: text[k * 4 + 1]!, end: text[k * 4 + 2]!, line: text[k * 4 + 3]! });
      }
      return out;
    },
    /** Trims the arrays to what they hold; nothing more can be added until `clear`. */
    seal(): void {
      box = grow(box, n * 4);
      text = grow(text, n * 4);
      lineId = grow(lineId, lines);
      lineFirst = grow(lineFirst, lines);
      lineCount = grow(lineCount, lines);
      sealed = true;
    },
    clear(): void {
      n = 0;
      lines = 0;
      sealed = false;
      box = new Float32Array(capacity * 4);
      text = new Int32Array(capacity * 4);
      lineId = new Int32Array(Math.max(16, capacity >> 3));
      lineFirst = new Int32Array(lineId.length);
      lineCount = new Int32Array(lineId.length);
    },
    words: (): number => n,
    lines: (): number => lines,
    sealed: (): boolean => sealed,
    /** What the record holds now, bytes: its arrays as allocated. */
    bytes: (): number => box.byteLength + text.byteLength + lineId.byteLength + lineFirst.byteLength + lineCount.byteLength,
  };
};

export type MatterIndex = ReturnType<typeof createMatterIndex>;
export { LINE_BYTES };
