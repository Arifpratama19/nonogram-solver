// "Gridlock" — nonogram solver: exact DP line solving, queue propagation,
// belief propagation, and cell DFS (BP-guided on medium instances).
// Node 22, stdlib only, fully deterministic (budgets by node count, no clock).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// ---- exact line solver -----------------------------------------------------
// A line is a clue (block lengths) over n cells. DP states are (i,k):
// i = completed blocks, k = length of the current open block (0 = in a gap).
function makeLine(clue, n) {
  const m = clue.length;
  const maxB = m ? Math.max(...clue) : 0;
  const S = (m + 1) * (maxB + 1);
  const states = [];
  const trans0 = new Int32Array(S).fill(-1);
  const trans1 = new Int32Array(S).fill(-1);
  const accepting = new Uint8Array(S);
  for (let i = 0; i <= m; i++) {
    const bi = i < m ? clue[i] : 0;
    for (let k = 0; k <= bi; k++) {
      if (i === m && k > 0) continue;
      const s = i * (maxB + 1) + k;
      states.push(s);
      if (k === 0) trans0[s] = s;
      else if (k === bi) trans0[s] = (i + 1) * (maxB + 1);
      if (k === 0) { if (i < m) trans1[s] = i * (maxB + 1) + 1; }
      else if (k < bi) trans1[s] = i * (maxB + 1) + (k + 1);
    }
  }
  accepting[m * (maxB + 1)] = 1;
  if (m > 0) accepting[(m - 1) * (maxB + 1) + clue[m - 1]] = 1;
  return { clue, n, m, maxB, S, states: Int32Array.from(states), trans0, trans1, accepting };
}

function makeWS(maxN, maxS) {
  return {
    pref: new Float64Array((maxN + 1) * maxS),
    suf: new Float64Array((maxN + 1) * maxS),
    forced: new Int8Array(maxN),
    marg1: new Float64Array(maxN),
  };
}

// Forward+backward counting DP over a line against known cells (-1/0/1).
// If wantMarg, fills ws.forced (forced value or -1) and ws.marg1 (P(cell=1)).
// Returns the number of consistent placements (0 = infeasible).
function lineTotal(line, known, ws, wantMarg) {
  const n = line.n, S = line.S, states = line.states, ns = states.length;
  const t0 = line.trans0, t1 = line.trans1, acc = line.accepting;
  const pref = ws.pref, suf = ws.suf;
  const need = (n + 1) * S;
  pref.fill(0, 0, need); suf.fill(0, 0, need);
  pref[0] = 1;
  for (let j = 0; j < n; j++) {
    const kj = known[j];
    const base = j * S, nb = base + S;
    if (kj === 0) {
      for (let si = 0; si < ns; si++) {
        const s = states[si], v = pref[base + s];
        if (v !== 0) { const t = t0[s]; if (t >= 0) pref[nb + t] += v; }
      }
    } else if (kj === 1) {
      for (let si = 0; si < ns; si++) {
        const s = states[si], v = pref[base + s];
        if (v !== 0) { const t = t1[s]; if (t >= 0) pref[nb + t] += v; }
      }
    } else {
      for (let si = 0; si < ns; si++) {
        const s = states[si], v = pref[base + s];
        if (v !== 0) {
          const a = t0[s]; if (a >= 0) pref[nb + a] += v;
          const b = t1[s]; if (b >= 0) pref[nb + b] += v;
        }
      }
    }
  }
  const nbEnd = n * S;
  for (let si = 0; si < ns; si++) { const s = states[si]; suf[nbEnd + s] = acc[s]; }
  for (let j = n - 1; j >= 0; j--) {
    const kj = known[j];
    const base = j * S, nb = base + S;
    if (kj === 0) {
      for (let si = 0; si < ns; si++) { const s = states[si]; const t = t0[s]; suf[base + s] = t >= 0 ? suf[nb + t] : 0; }
    } else if (kj === 1) {
      for (let si = 0; si < ns; si++) { const s = states[si]; const t = t1[s]; suf[base + s] = t >= 0 ? suf[nb + t] : 0; }
    } else {
      for (let si = 0; si < ns; si++) {
        const s = states[si];
        const a = t0[s], b = t1[s];
        suf[base + s] = (a >= 0 ? suf[nb + a] : 0) + (b >= 0 ? suf[nb + b] : 0);
      }
    }
  }
  let total = 0;
  for (let si = 0; si < ns; si++) { const s = states[si]; if (acc[s]) total += pref[nbEnd + s]; }
  if (total === 0 || !wantMarg) return total;
  const forced = ws.forced, marg1 = ws.marg1;
  for (let j = 0; j < n; j++) {
    if (known[j] !== -1) { forced[j] = known[j]; marg1[j] = known[j]; continue; }
    let p0 = 0, p1 = 0;
    const base = j * S, nb = base + S;
    for (let si = 0; si < ns; si++) {
      const s = states[si], v = pref[base + s];
      if (v !== 0) {
        const a = t0[s]; if (a >= 0) p0 += v * suf[nb + a];
        const b = t1[s]; if (b >= 0) p1 += v * suf[nb + b];
      }
    }
    marg1[j] = p1 / (p0 + p1);
    forced[j] = p0 === 0 ? 1 : p1 === 0 ? 0 : -1;
  }
  return total;
}

// ---- puzzle helpers ---------------------------------------------------------
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [W, H] = lines[0].split(/\s+/).map(Number);
  const clue = (l) => (l.trim() === '0' || l.trim() === '' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + H).map(clue);
  const cols = lines.slice(1 + H, 1 + H + W).map(clue);
  return { W, H, rows, cols };
}

function clueOf(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) { if (c) run++; else if (run > 0) { out.push(run); run = 0; } }
  if (run > 0) out.push(run);
  return out;
}

function verifyGrid(p, grid) {
  for (let y = 0; y < p.H; y++) {
    const row = [];
    for (let x = 0; x < p.W; x++) row.push(grid[y * p.W + x]);
    const c = clueOf(row);
    if (c.length !== p.rows[y].length || c.some((v, i) => v !== p.rows[y][i])) return false;
  }
  for (let x = 0; x < p.W; x++) {
    const col = [];
    for (let y = 0; y < p.H; y++) col.push(grid[y * p.W + x]);
    const c = clueOf(col);
    if (c.length !== p.cols[x].length || c.some((v, i) => v !== p.cols[x][i])) return false;
  }
  return true;
}

// ---- cell DFS with propagation ----------------------------------------------
// Branches on the first unknown cell (row-major), value order by the average
// of the row/column marginals from the most recent line solves. Trail undo.
class FastDFS {
  constructor(p, nodeCap, opts = {}) {
    this.p = p; this.W = p.W; this.H = p.H;
    this.belief = opts.belief || null; // Float64Array P(cell=1) from BP, or null
    this.order = opts.order || 'rowmajor'; // 'rowmajor' | 'conf'
    this.grid = new Int8Array(p.W * p.H).fill(-1);
    this.rowLines = p.rows.map((c) => makeLine(c, p.W));
    this.colLines = p.cols.map((c) => makeLine(c, p.H));
    let Smax = 0;
    for (const l of [...this.rowLines, ...this.colLines]) if (l.S > Smax) Smax = l.S;
    this.ws = makeWS(Math.max(p.W, p.H), Smax);
    this.rowKnown = new Int8Array(p.W);
    this.colKnown = new Int8Array(p.H);
    this.rowMarg = Array.from({ length: p.H }, () => new Float64Array(p.W).fill(0.5));
    this.colMarg = Array.from({ length: p.W }, () => new Float64Array(p.H).fill(0.5));
    this.trail = [];
    this.q = [];
    this.inQ = new Uint8Array(p.H + p.W);
    this.nodes = 0;
    this.nodeCap = nodeCap;
    this.unknown = p.W * p.H;
  }

  setCell(idx, v) {
    if (this.grid[idx] !== -1) return this.grid[idx] === v;
    this.trail.push(idx, this.grid[idx]);
    this.grid[idx] = v;
    this.unknown--;
    return true;
  }

  propagate() {
    const { W, H, ws } = this;
    while (this.q.length) {
      const id = this.q.pop(); this.inQ[id] = 0;
      if (id < H) {
        for (let x = 0; x < W; x++) this.rowKnown[x] = this.grid[id * W + x];
        const total = lineTotal(this.rowLines[id], this.rowKnown, ws, true);
        if (total === 0) return false;
        this.rowMarg[id].set(ws.marg1.subarray(0, W));
        const forced = ws.forced;
        for (let x = 0; x < W; x++) {
          if (forced[x] !== -1 && this.grid[id * W + x] === -1) {
            this.setCell(id * W + x, forced[x]);
            const cid = H + x; if (!this.inQ[cid]) { this.inQ[cid] = 1; this.q.push(cid); }
          }
        }
      } else {
        const x = id - H;
        for (let y = 0; y < H; y++) this.colKnown[y] = this.grid[y * W + x];
        const total = lineTotal(this.colLines[x], this.colKnown, ws, true);
        if (total === 0) return false;
        this.colMarg[x].set(ws.marg1.subarray(0, H));
        const forced = ws.forced;
        for (let y = 0; y < H; y++) {
          if (forced[y] !== -1 && this.grid[y * W + x] === -1) {
            this.setCell(y * W + x, forced[y]);
            if (!this.inQ[y]) { this.inQ[y] = 1; this.q.push(y); }
          }
        }
      }
    }
    return true;
  }

  pushAll() { for (let i = 0; i < this.H + this.W; i++) if (!this.inQ[i]) { this.inQ[i] = 1; this.q.push(i); } }

  pushLineOf(idx) {
    const y = (idx / this.W) | 0, x = idx % this.W;
    if (!this.inQ[y]) { this.inQ[y] = 1; this.q.push(y); }
    const cid = this.H + x;
    if (!this.inQ[cid]) { this.inQ[cid] = 1; this.q.push(cid); }
  }

  undoTo(mark) {
    while (this.trail.length > mark) {
      const old = this.trail.pop();
      const idx = this.trail.pop();
      this.grid[idx] = old;
      this.unknown++;
    }
    this.q.length = 0; this.inQ.fill(0);
  }

  dfs(depth) {
    this.nodes++;
    if (this.nodes > this.nodeCap) return 'cap';
    const mark = this.trail.length;
    if (!this.propagate()) { this.undoTo(mark); return false; }
    if (this.unknown === 0) return true;
    let idx = -1;
    if (this.order === 'conf' && this.belief) {
      // most confident (extreme-belief) unknown cell first
      let bestScore = -1;
      for (let i = 0; i < this.W * this.H; i++) {
        if (this.grid[i] !== -1) continue;
        const sc = Math.abs(this.belief[i] - 0.5);
        if (sc > bestScore) { bestScore = sc; idx = i; }
      }
    } else {
      for (let i = 0; i < this.W * this.H; i++) if (this.grid[i] === -1) { idx = i; break; }
    }
    const y = (idx / this.W) | 0, x = idx % this.W;
    const m = this.belief ? this.belief[idx] : (this.rowMarg[y][x] + this.colMarg[x][y]) / 2;
    const order = m >= 0.5 ? [1, 0] : [0, 1];
    for (const v of order) {
      const m2 = this.trail.length;
      this.setCell(idx, v);
      this.pushLineOf(idx);
      const res = this.dfs(depth + 1);
      if (res === true) return true;
      if (res === 'cap') { this.undoTo(mark); return 'cap'; }
      this.undoTo(m2);
    }
    this.undoTo(mark);
    return false;
  }

  solve() {
    this.pushAll();
    const r = this.dfs(0);
    return r === true;
  }
}

// Node budget by instance size (deterministic, never wall-clock).
// Medium instances use BP-guided DFS; a fresh solvable medium puzzle needs
// tens to a few thousand nodes, so the cap catches those while keeping the
// worst-case total well inside the 60s wall even on a slower sandbox.
// Small instances solve by propagation plus a few guesses; big ones (60-70)
// do not solve by DFS at any affordable budget, so their cap is a cheap
// lottery ticket for an unusually easy draw.
function nodeCapFor(p) {
  const s = Math.max(p.W, p.H);
  if (s <= 30) return 5000;
  if (s <= 50) return 8000;
  return 500;
}


function solveInstance(p) {
  const s = Math.max(p.W, p.H);
  let dfs, belief = null;
  if (s > 30 && s <= 50) {
    // Medium: belief propagation first (25 sweeps is enough for the beliefs
    // to polarize); its beliefs guide the DFS branch order (most confident
    // cell first) and value order, which cuts the node count by an order of
    // magnitude on fresh medium puzzles versus line marginals alone.
    const bp = new BP(p);
    bp.run(25, 1e-4, 0.3);
    belief = new Float64Array(p.W * p.H);
    for (let i = 0; i < p.W * p.H; i++) belief[i] = bp.belief(i);
    dfs = new FastDFS(p, nodeCapFor(p), { belief, order: 'conf' });
  } else {
    dfs = new FastDFS(p, nodeCapFor(p));
  }
  if (dfs.solve()) return dfs.grid;
  // Best effort (scores 0 unless it happens to be a solution, but keeps the
  // instance answered in valid format): fill unknown cells from the BP
  // beliefs when available, else from the row marginals.
  const grid = dfs.grid.slice();
  for (let i = 0; i < p.W * p.H; i++) {
    if (grid[i] !== -1) continue;
    if (belief) grid[i] = belief[i] >= 0.5 ? 1 : 0;
    else {
      const y = (i / p.W) | 0, x = i % p.W;
      grid[i] = dfs.rowMarg[y][x] >= 0.5 ? 1 : 0;
    }
  }
  return grid;
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const ids = readdirSync(inputDir).filter((d) => /^i\d{3}$/.test(d)).sort();
  for (const id of ids) {
    const inPath = join(inputDir, id, 'puzzle.txt');
    if (!existsSync(inPath)) continue;
    const p = parsePuzzle(readFileSync(inPath, 'utf8'));
    const grid = solveInstance(p);
    const outDir = join(outputDir, id);
    mkdirSync(outDir, { recursive: true });
    const lines = [];
    for (let y = 0; y < p.H; y++) {
      let s = '';
      for (let x = 0; x < p.W; x++) s += grid[y * p.W + x] === 1 ? '#' : '.';
      lines.push(s);
    }
    writeFileSync(join(outDir, 'solution.txt'), lines.join('\n') + '\n', 'utf8');
  }
}

// ---- belief propagation ------------------------------------------------------
// Weighted line marginals: per-cell weights w0[j], w1[j] (probabilities).
// Fills ws.marg1 with P(cell=1); returns false iff no valid pattern has
// positive weight. Forward/backward normalized to avoid underflow.
function weightedMarginals(line, w0, w1, ws) {
  const n = line.n, S = line.S, states = line.states, ns = states.length;
  const t0 = line.trans0, t1 = line.trans1, acc = line.accepting;
  const pref = ws.pref, suf = ws.suf;
  const need = (n + 1) * S;
  pref.fill(0, 0, need); suf.fill(0, 0, need);
  pref[0] = 1;
  for (let j = 0; j < n; j++) {
    const base = j * S, nb = base + S;
    const a = w0[j], b = w1[j];
    let sum = 0;
    for (let si = 0; si < ns; si++) {
      const s = states[si], v = pref[base + s];
      if (v !== 0) {
        if (a !== 0) { const t = t0[s]; if (t >= 0) pref[nb + t] += v * a; }
        if (b !== 0) { const t = t1[s]; if (t >= 0) pref[nb + t] += v * b; }
      }
    }
    for (let si = 0; si < ns; si++) sum += pref[nb + states[si]];
    if (sum === 0) return false;
    const inv = 1 / sum;
    for (let si = 0; si < ns; si++) pref[nb + states[si]] *= inv;
  }
  const nbEnd = n * S;
  for (let si = 0; si < ns; si++) { const s = states[si]; suf[nbEnd + s] = acc[s] ? 1 : 0; }
  for (let j = n - 1; j >= 0; j--) {
    const base = j * S, nb = base + S;
    const a = w0[j], b = w1[j];
    let sum = 0;
    for (let si = 0; si < ns; si++) {
      const s = states[si];
      const t0s = t0[s], t1s = t1[s];
      suf[base + s] = (a !== 0 && t0s >= 0 ? a * suf[nb + t0s] : 0) + (b !== 0 && t1s >= 0 ? b * suf[nb + t1s] : 0);
      sum += suf[base + s];
    }
    if (sum === 0) return false;
    const inv = 1 / sum;
    for (let si = 0; si < ns; si++) suf[base + states[si]] *= inv;
  }
  const marg1 = ws.marg1;
  for (let j = 0; j < n; j++) {
    const base = j * S, nb = base + S;
    const a = w0[j], b = w1[j];
    let p0 = 0, p1 = 0;
    for (let si = 0; si < ns; si++) {
      const s = states[si], v = pref[base + s];
      if (v !== 0) {
        const t0s = t0[s]; if (a !== 0 && t0s >= 0) p0 += v * a * suf[nb + t0s];
        const t1s = t1[s]; if (b !== 0 && t1s >= 0) p1 += v * b * suf[nb + t1s];
      }
    }
    marg1[j] = p0 + p1 === 0 ? 0.5 : p1 / (p0 + p1);
  }
  return true;
}

// Loopy belief propagation over the cell/line factor graph. Messages are
// P(cell=1) from each line factor; the row DP's weights are the column
// messages and vice versa. Beliefs combine both messages.
class BP {
  constructor(p) {
    this.p = p; this.W = p.W; this.H = p.H;
    this.rowLines = p.rows.map((c) => makeLine(c, p.W));
    this.colLines = p.cols.map((c) => makeLine(c, p.H));
    let Smax = 0;
    for (const l of [...this.rowLines, ...this.colLines]) if (l.S > Smax) Smax = l.S;
    this.ws = makeWS(Math.max(p.W, p.H), Smax);
    this.fixed = new Int8Array(p.W * p.H).fill(-1);
    this.msgRow = new Float64Array(p.W * p.H).fill(0.5);
    this.msgCol = new Float64Array(p.W * p.H).fill(0.5);
    this.w0 = new Float64Array(Math.max(p.W, p.H));
    this.w1 = new Float64Array(Math.max(p.W, p.H));
  }

  sweep(damping) {
    const { W, H, ws } = this;
    let maxCh = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x, f = this.fixed[idx];
        if (f === 1) { this.w0[x] = 0; this.w1[x] = 1; }
        else if (f === 0) { this.w0[x] = 1; this.w1[x] = 0; }
        else { const mc = this.msgCol[idx]; this.w0[x] = 1 - mc; this.w1[x] = mc; }
      }
      if (!weightedMarginals(this.rowLines[y], this.w0, this.w1, ws)) return -1;
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        const nv = ws.marg1[x];
        const old = this.msgRow[idx];
        const upd = damping * old + (1 - damping) * nv;
        if (Math.abs(upd - old) > maxCh) maxCh = Math.abs(upd - old);
        this.msgRow[idx] = upd;
      }
    }
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        const idx = y * W + x, f = this.fixed[idx];
        if (f === 1) { this.w0[y] = 0; this.w1[y] = 1; }
        else if (f === 0) { this.w0[y] = 1; this.w1[y] = 0; }
        else { const mr = this.msgRow[idx]; this.w0[y] = 1 - mr; this.w1[y] = mr; }
      }
      if (!weightedMarginals(this.colLines[x], this.w0, this.w1, ws)) return -1;
      for (let y = 0; y < H; y++) {
        const idx = y * W + x;
        const nv = ws.marg1[y];
        const old = this.msgCol[idx];
        const upd = damping * old + (1 - damping) * nv;
        if (Math.abs(upd - old) > maxCh) maxCh = Math.abs(upd - old);
        this.msgCol[idx] = upd;
      }
    }
    return maxCh;
  }

  run(maxIter = 25, tol = 1e-4, damping = 0.3) {
    for (let i = 0; i < maxIter; i++) {
      const ch = this.sweep(damping);
      if (ch < 0) return { converged: false, iters: i, reason: 'infeasible' };
      if (ch < tol) return { converged: true, iters: i + 1 };
    }
    return { converged: false, iters: maxIter, reason: 'maxiter' };
  }

  belief(idx) {
    const a = this.msgRow[idx], b = this.msgCol[idx];
    const p1 = a * b, p0 = (1 - a) * (1 - b);
    if (p0 + p1 === 0) return 0.5;
    return p1 / (p0 + p1);
  }
}

main();
