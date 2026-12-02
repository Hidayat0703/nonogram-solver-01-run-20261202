import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const inputRoot = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputRoot = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const UNKNOWN = -1;
const EMPTY = 0;
const FILLED = 1;

function parsePuzzle(text) {
  const lines = text.trim().split(/\n/);
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const readClue = (line) => line.trim() === '0' ? [] : line.trim().split(/\s+/).map(Number);
  const rows = lines.slice(1, height + 1).map(readClue);
  const cols = lines.slice(height + 1, height + width + 1).map(readClue);
  return { width, height, rows, cols };
}

function solveLine(line, clue) {
  const length = line.length;
  const blocks = clue.length;
  const emptyPrefix = new Int32Array(length + 1);
  const filledPrefix = new Int32Array(length + 1);
  for (let i = 0; i < length; i++) {
    emptyPrefix[i + 1] = emptyPrefix[i] + (line[i] === EMPTY ? 1 : 0);
    filledPrefix[i + 1] = filledPrefix[i] + (line[i] === FILLED ? 1 : 0);
  }
  const canBeFilled = (a, b) => emptyPrefix[b] === emptyPrefix[a];
  const prefixWidth = length + 1;
  const prefix = new Float64Array((blocks + 1) * prefixWidth);
  const suffix = new Float64Array((blocks + 1) * prefixWidth);
  const p = (j, at) => prefix[j * prefixWidth + at];
  const s = (j, at) => suffix[j * prefixWidth + at];

  prefix[0] = 1;
  for (let at = 1; at <= length; at++) {
    prefix[at] = line[at - 1] !== FILLED ? p(0, at - 1) : 0;
  }
  for (let j = 1; j <= blocks; j++) {
    const size = clue[j - 1];
    for (let at = 1; at <= length; at++) {
      let ways = line[at - 1] !== FILLED ? p(j, at - 1) : 0;
      const start = at - size;
      if (start >= 0 && canBeFilled(start, at)) {
        if (j === 1) ways += p(0, start);
        else if (start > 0 && line[start - 1] !== FILLED) ways += p(j - 1, start - 1);
      }
      prefix[j * prefixWidth + at] = ways;
    }
  }
  suffix[blocks * prefixWidth + length] = 1;
  for (let at = length - 1; at >= 0; at--) {
    suffix[blocks * prefixWidth + at] = line[at] !== FILLED ? s(blocks, at + 1) : 0;
  }
  for (let j = blocks - 1; j >= 0; j--) {
    const size = clue[j];
    for (let at = length - 1; at >= 0; at--) {
      let ways = line[at] !== FILLED ? s(j, at + 1) : 0;
      const end = at + size;
      if (end <= length && canBeFilled(at, end)) {
        if (j === blocks - 1) ways += s(blocks, end);
        else if (end < length && line[end] !== FILLED) ways += s(j + 1, end + 1);
      }
      suffix[j * prefixWidth + at] = ways;
    }
  }
  const total = p(blocks, length);
  if (total === 0) return null;

  const fillDiff = new Float64Array(length + 1);
  for (let j = 0; j < blocks; j++) {
    const size = clue[j];
    for (let start = 0; start + size <= length; start++) {
      const end = start + size;
      if (!canBeFilled(start, end)) continue;
      const left = j === 0
        ? p(0, start)
        : start > 0 && line[start - 1] !== FILLED ? p(j, start - 1) : 0;
      if (left === 0) continue;
      const right = j === blocks - 1
        ? s(blocks, end)
        : end < length && line[end] !== FILLED ? s(j + 1, end + 1) : 0;
      if (right === 0) continue;
      const ways = left * right;
      fillDiff[start] += ways;
      fillDiff[end] -= ways;
    }
  }
  const probability = new Float64Array(length);
  let active = 0;
  for (let at = 0; at < length; at++) {
    active += fillDiff[at];
    probability[at] = active / total;
  }
  const result = new Int8Array(length);
  for (let at = 0; at < length; at++) {
    if (probability[at] === 0) result[at] = EMPTY;
    else if (probability[at] === 1) result[at] = FILLED;
    else result[at] = UNKNOWN;
  }
  return { cells: result, probability, ways: total };
}

function propagate(puzzle, grid, changedCell, rowProb, colProb, rowWays, colWays) {
  const { width, height, rows, cols } = puzzle;
  const dirtyRows = new Uint8Array(height);
  const dirtyCols = new Uint8Array(width);
  if (changedCell < 0) {
    dirtyRows.fill(1);
    dirtyCols.fill(1);
  } else {
    dirtyRows[Math.floor(changedCell / width)] = 1;
    dirtyCols[changedCell % width] = 1;
  }
  const row = new Int8Array(width);
  const col = new Int8Array(height);
  let remainingRows = changedCell < 0 ? height : 1;
  let remainingCols = changedCell < 0 ? width : 1;
  while (remainingRows > 0 || remainingCols > 0) {
    for (let y = 0; y < height; y++) {
      if (!dirtyRows[y]) continue;
      dirtyRows[y] = 0;
      remainingRows--;
      for (let x = 0; x < width; x++) row[x] = grid[y * width + x];
      const solved = solveLine(row, rows[y]);
      if (solved === null) return false;
      rowWays[y] = solved.ways;
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        rowProb[index] = solved.probability[x];
        if (grid[index] !== solved.cells[x]) {
          grid[index] = solved.cells[x];
          if (!dirtyCols[x]) {
            dirtyCols[x] = 1;
            remainingCols++;
          }
        }
      }
    }
    for (let x = 0; x < width; x++) {
      if (!dirtyCols[x]) continue;
      dirtyCols[x] = 0;
      remainingCols--;
      for (let y = 0; y < height; y++) col[y] = grid[y * width + x];
      const solved = solveLine(col, cols[x]);
      if (solved === null) return false;
      colWays[x] = solved.ways;
      for (let y = 0; y < height; y++) {
        const index = y * width + x;
        colProb[index] = solved.probability[y];
        if (grid[index] !== solved.cells[y]) {
          grid[index] = solved.cells[y];
          if (!dirtyRows[y]) {
            dirtyRows[y] = 1;
            remainingRows++;
          }
        }
      }
    }
  }
  return true;
}

function chooseBranch(puzzle, grid, rowProb, colProb, rowWays, colWays) {
  const { width, height } = puzzle;
  let choice = -1;
  let bestWays = Infinity;
  let bestConfidence = Infinity;
  let preferred = EMPTY;
  const consider = (line, isRow, ways) => {
    if (ways <= 1 || ways > bestWays) return;
    const span = isRow ? width : height;
    for (let at = 0; at < span; at++) {
      const index = isRow ? line * width + at : at * width + line;
      if (grid[index] !== UNKNOWN) continue;
      const probability = isRow ? rowProb[index] : colProb[index];
      const confidence = Math.abs(probability - 0.5);
      if (ways < bestWays || confidence < bestConfidence || (confidence === bestConfidence && index < choice)) {
        bestWays = ways;
        bestConfidence = confidence;
        choice = index;
        preferred = probability >= 0.5 ? FILLED : EMPTY;
      }
    }
  };
  for (let y = 0; y < height; y++) consider(y, true, rowWays[y]);
  for (let x = 0; x < width; x++) consider(x, false, colWays[x]);
  return { cell: choice, preferred };
}

function verify(puzzle, grid) {
  const { width, height, rows, cols } = puzzle;
  const clueOf = (values) => {
    const result = [];
    let run = 0;
    for (const value of values) {
      if (value === FILLED) run++;
      else if (run) { result.push(run); run = 0; }
    }
    if (run) result.push(run);
    return result;
  };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < height; y++) if (!same(clueOf(grid.slice(y * width, (y + 1) * width)), rows[y])) return false;
  for (let x = 0; x < width; x++) {
    const values = new Int8Array(height);
    for (let y = 0; y < height; y++) values[y] = grid[y * width + x];
    if (!same(clueOf(values), cols[x])) return false;
  }
  return true;
}

function nodeLimit(area) {
  if (area <= 700) return 12000;
  if (area <= 1400) return 18000;
  if (area <= 2500) return 12000;
  if (area <= 4500) return 3500;
  return 1800;
}

function solvePuzzle(puzzle) {
  const grid = new Int8Array(puzzle.width * puzzle.height);
  grid.fill(UNKNOWN);
  const rowProb = new Float64Array(grid.length);
  const colProb = new Float64Array(grid.length);
  const rowWays = new Float64Array(puzzle.height);
  const colWays = new Float64Array(puzzle.width);
  let nodes = 0;
  const limit = nodeLimit(puzzle.width * puzzle.height);
  const visit = (state, changedCell, rowOdds, colOdds, rowCounts, colCounts) => {
    if (++nodes > limit) return null;
    if (!propagate(puzzle, state, changedCell, rowOdds, colOdds, rowCounts, colCounts)) return null;
    const branch = chooseBranch(puzzle, state, rowOdds, colOdds, rowCounts, colCounts);
    const cell = branch.cell;
    if (cell < 0) return verify(puzzle, state) ? state : null;
    const other = branch.preferred === FILLED ? EMPTY : FILLED;
    for (const value of [branch.preferred, other]) {
      const next = state.slice();
      next[cell] = value;
      const answer = visit(next, cell, rowOdds.slice(), colOdds.slice(), rowCounts.slice(), colCounts.slice());
      if (answer !== null) return answer;
    }
    return null;
  };
  const answer = visit(grid, -1, rowProb, colProb, rowWays, colWays);
  return answer ?? grid;
}

function gridText(puzzle, grid) {
  const rows = [];
  for (let y = 0; y < puzzle.height; y++) {
    let line = '';
    for (let x = 0; x < puzzle.width; x++) line += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    rows.push(line);
  }
  return rows.join('\n') + '\n';
}

const ids = readdirSync(inputRoot).sort();
const puzzles = ids.map((id) => ({ id, puzzle: parsePuzzle(readFileSync(join(inputRoot, id, 'puzzle.txt'), 'utf8')) }));
puzzles.sort((a, b) => a.puzzle.width * a.puzzle.height - b.puzzle.width * b.puzzle.height || a.id.localeCompare(b.id));
for (const { id, puzzle } of puzzles) {
  const answer = solvePuzzle(puzzle);
  mkdirSync(join(outputRoot, id), { recursive: true });
  writeFileSync(join(outputRoot, id, 'solution.txt'), gridText(puzzle, answer));
}
