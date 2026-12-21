/* Sudoku engine: generator, unique-solution checker, logic solver and hints.
   Works in the browser (window.Sudoku) and in Node (module.exports). */
(function (root) {
  'use strict';

  const ALL = 0x1ff;
  const ROWI = new Uint8Array(81);
  const COLI = new Uint8Array(81);
  const BOXI = new Uint8Array(81);
  for (let i = 0; i < 81; i++) {
    ROWI[i] = (i / 9) | 0;
    COLI[i] = i % 9;
    BOXI[i] = ((ROWI[i] / 3) | 0) * 3 + ((COLI[i] / 3) | 0);
  }

  // Units 0-8 are rows, 9-17 columns, 18-26 boxes.
  const UNITS = [];
  for (let r = 0; r < 9; r++) UNITS.push([...Array(9)].map((_, c) => r * 9 + c));
  for (let c = 0; c < 9; c++) UNITS.push([...Array(9)].map((_, r) => r * 9 + c));
  for (let b = 0; b < 9; b++) {
    const r0 = ((b / 3) | 0) * 3, c0 = (b % 3) * 3, cells = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) cells.push((r0 + r) * 9 + c0 + c);
    UNITS.push(cells);
  }
  const UNIT_NAMES = UNITS.map((_, u) =>
    (u < 9 ? 'row ' : u < 18 ? 'column ' : 'box ') + ((u % 9) + 1));

  const PEERS = [];
  const SEES = []; // SEES[i][j] = 1 when j shares a unit with i
  for (let i = 0; i < 81; i++) {
    const seen = new Uint8Array(81);
    for (const u of [ROWI[i], 9 + COLI[i], 18 + BOXI[i]]) for (const j of UNITS[u]) if (j !== i) seen[j] = 1;
    SEES.push(seen);
    PEERS.push([...Array(81).keys()].filter(j => seen[j]));
  }

  const POP = new Uint8Array(512);
  for (let m = 1; m < 512; m++) POP[m] = POP[m >> 1] + (m & 1);
  const bit = d => 1 << (d - 1);
  const digits = mask => { const out = []; for (let d = 1; d <= 9; d++) if (mask & bit(d)) out.push(d); return out; };
  const cellName = i => 'R' + (ROWI[i] + 1) + 'C' + (COLI[i] + 1);
  const cellWords = i => 'row ' + (ROWI[i] + 1) + ', column ' + (COLI[i] + 1);
  const listCells = cells => {
    const names = cells.map(cellName);
    return names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  };
  const listElims = elims => {
    const byCell = new Map();
    for (const [i, d] of elims) byCell.set(i, (byCell.get(i) || []).concat(d));
    return [...byCell].map(([i, ds]) => cellName(i) + ' (' + ds.join(', ') + ')').join(', ');
  };

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function mulberry32(seed) {
    let t = seed >>> 0;
    return function () {
      t = (t + 0x6d2b79f5) >>> 0;
      let x = Math.imul(t ^ (t >>> 15), 1 | t);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- Brute-force solver (counts solutions) ---------- */
  function solveCount(grid, limit, rng) {
    limit = limit || 2;
    const g = grid.slice();
    const rows = new Uint16Array(9), cols = new Uint16Array(9), boxes = new Uint16Array(9);
    for (let i = 0; i < 81; i++) {
      const d = g[i];
      if (!d) continue;
      const b = bit(d);
      if ((rows[ROWI[i]] | cols[COLI[i]] | boxes[BOXI[i]]) & b) return { count: 0, solution: null };
      rows[ROWI[i]] |= b; cols[COLI[i]] |= b; boxes[BOXI[i]] |= b;
    }
    let count = 0, solution = null;
    function rec() {
      let best = -1, bestMask = 0, bestPop = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = ALL & ~(rows[ROWI[i]] | cols[COLI[i]] | boxes[BOXI[i]]);
        const p = POP[m];
        if (p < bestPop) { best = i; bestMask = m; bestPop = p; if (p <= 1) break; }
      }
      if (best === -1) {
        count++;
        if (!solution) solution = g.slice();
        return count >= limit;
      }
      if (bestPop === 0) return false;
      const ds = digits(bestMask);
      if (rng) shuffle(ds, rng);
      const r = ROWI[best], c = COLI[best], bx = BOXI[best];
      for (const d of ds) {
        const b = bit(d);
        g[best] = d; rows[r] |= b; cols[c] |= b; boxes[bx] |= b;
        if (rec()) return true;
        rows[r] &= ~b; cols[c] &= ~b; boxes[bx] &= ~b;
      }
      g[best] = 0;
      return false;
    }
    rec();
    return { count, solution };
  }

  function generateSolution(rng) {
    return solveCount(new Array(81).fill(0), 1, rng || Math.random).solution;
  }

  // Remove clues in symmetric pairs while the solution stays unique.
  function makePuzzle(solution, minClues, rng) {
    const p = solution.slice();
    let clues = 81;
    for (const i of shuffle([...Array(41).keys()], rng)) {
      if (clues <= minClues) break;
      const cells = i === 40 ? [40] : [i, 80 - i];
      if (clues - cells.length < minClues) continue;
      const saved = cells.map(k => p[k]);
      cells.forEach(k => { p[k] = 0; });
      if (solveCount(p, 2).count !== 1) cells.forEach((k, n) => { p[k] = saved[n]; });
      else clues -= cells.length;
    }
    return p;
  }

  /* ---------- Logic solver ---------- */
  function createState(grid) {
    const g = grid.slice();
    const cand = new Uint16Array(81);
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      let m = ALL;
      for (const p of PEERS[i]) if (g[p]) m &= ~bit(g[p]);
      cand[i] = m;
    }
    return { g, cand };
  }

  function applyStep(s, step) {
    for (const [i, d] of step.elims) s.cand[i] &= ~bit(d);
    if (step.place) {
      const { i, d } = step.place;
      s.g[i] = d; s.cand[i] = 0;
      for (const p of PEERS[i]) s.cand[p] &= ~bit(d);
    }
  }

  const emptyWith = (s, cells, b) => cells.filter(i => !s.g[i] && (s.cand[i] & b));

  function hiddenSingle(s) {
    for (let k = 0; k < 27; k++) {
      const u = (k + 18) % 27; // boxes first, then rows, then columns
      for (let d = 1; d <= 9; d++) {
        const where = emptyWith(s, UNITS[u], bit(d));
        if (where.length === 1) {
          const i = where[0];
          return {
            name: 'Hidden single', tier: 1, place: { i, d }, elims: [], cells: UNITS[u].slice(),
            text: 'In ' + UNIT_NAMES[u] + ', ' + d + ' can only go in ' + cellWords(i) + '.'
          };
        }
      }
    }
    return null;
  }

  function nakedSingle(s) {
    for (let i = 0; i < 81; i++) {
      if (!s.g[i] && POP[s.cand[i]] === 1) {
        const d = digits(s.cand[i])[0];
        return {
          name: 'Naked single', tier: 1, place: { i, d }, elims: [], cells: [i],
          text: cellWords(i)[0].toUpperCase() + cellWords(i).slice(1) +
            ' can only be ' + d + '. Every other number is ruled out by its row, column or box, or by the notes cleared so far.'
        };
      }
    }
    return null;
  }

  function lockedCandidates(s) {
    // Pointing: inside a box, a digit is confined to one row or column.
    for (let u = 18; u < 27; u++) {
      for (let d = 1; d <= 9; d++) {
        const b = bit(d), where = emptyWith(s, UNITS[u], b);
        if (where.length < 2) continue;
        for (const [idx, base, label] of [[ROWI, 0, 'row'], [COLI, 9, 'column']]) {
          if (!where.every(i => idx[i] === idx[where[0]])) continue;
          const line = base + idx[where[0]];
          const elims = emptyWith(s, UNITS[line], b).filter(i => BOXI[i] !== u - 18).map(i => [i, d]);
          if (elims.length) {
            return {
              name: 'Locked candidates (pointing)', tier: 2, place: null, elims, cells: where,
              text: 'In ' + UNIT_NAMES[u] + ', ' + d + ' can only go in ' + UNIT_NAMES[line] +
                ' (' + listCells(where) + '). So ' + d + ' cannot go anywhere else in ' + label + ' ' +
                (idx[where[0]] + 1) + '. Remove it from ' + listCells(elims.map(e => e[0])) + '.'
            };
          }
        }
      }
    }
    // Claiming: inside a row or column, a digit is confined to one box.
    for (let u = 0; u < 18; u++) {
      for (let d = 1; d <= 9; d++) {
        const b = bit(d), where = emptyWith(s, UNITS[u], b);
        if (where.length < 2 || !where.every(i => BOXI[i] === BOXI[where[0]])) continue;
        const box = 18 + BOXI[where[0]];
        const elims = emptyWith(s, UNITS[box], b).filter(i => !where.includes(i) &&
          (u < 9 ? ROWI[i] !== u : COLI[i] !== u - 9)).map(i => [i, d]);
        if (elims.length) {
          return {
            name: 'Locked candidates (claiming)', tier: 2, place: null, elims, cells: where,
            text: 'In ' + UNIT_NAMES[u] + ', ' + d + ' can only go inside ' + UNIT_NAMES[box] +
              '. So ' + d + ' cannot go in the other cells of ' + UNIT_NAMES[box] +
              '. Remove it from ' + listCells(elims.map(e => e[0])) + '.'
          };
        }
      }
    }
    return null;
  }

  function nakedPair(s) {
    for (let u = 0; u < 27; u++) {
      const twos = UNITS[u].filter(i => !s.g[i] && POP[s.cand[i]] === 2);
      for (let a = 0; a < twos.length; a++) {
        for (let b = a + 1; b < twos.length; b++) {
          const x = twos[a], y = twos[b], m = s.cand[x];
          if (s.cand[y] !== m) continue;
          const elims = [];
          for (const i of UNITS[u]) {
            if (i === x || i === y || s.g[i]) continue;
            for (const d of digits(s.cand[i] & m)) elims.push([i, d]);
          }
          if (elims.length) {
            const [d1, d2] = digits(m);
            return {
              name: 'Naked pair', tier: 2, place: null, elims, cells: [x, y],
              text: cellName(x) + ' and ' + cellName(y) + ' can only be ' + d1 + ' or ' + d2 +
                '. Those two numbers must go in these two cells, so remove ' + d1 + ' and ' + d2 +
                ' from the rest of ' + UNIT_NAMES[u] + ': ' + listElims(elims) + '.'
            };
          }
        }
      }
    }
    return null;
  }

  function hiddenPair(s) {
    for (let u = 0; u < 27; u++) {
      const pos = [];
      for (let d = 1; d <= 9; d++) pos[d] = emptyWith(s, UNITS[u], bit(d));
      for (let d1 = 1; d1 <= 9; d1++) {
        if (pos[d1].length !== 2) continue;
        for (let d2 = d1 + 1; d2 <= 9; d2++) {
          if (pos[d2].length !== 2 || pos[d2][0] !== pos[d1][0] || pos[d2][1] !== pos[d1][1]) continue;
          const keep = bit(d1) | bit(d2), elims = [];
          for (const i of pos[d1]) for (const d of digits(s.cand[i] & ~keep)) elims.push([i, d]);
          if (elims.length) {
            return {
              name: 'Hidden pair', tier: 2, place: null, elims, cells: pos[d1].slice(),
              text: 'In ' + UNIT_NAMES[u] + ', ' + d1 + ' and ' + d2 + ' can only go in ' +
                listCells(pos[d1]) + '. So those two cells must hold ' + d1 + ' and ' + d2 +
                '. Remove their other candidates: ' + listElims(elims) + '.'
            };
          }
        }
      }
    }
    return null;
  }

  function nakedTriple(s) {
    for (let u = 0; u < 27; u++) {
      const cs = UNITS[u].filter(i => !s.g[i] && POP[s.cand[i]] >= 2 && POP[s.cand[i]] <= 3);
      for (let a = 0; a < cs.length; a++) for (let b = a + 1; b < cs.length; b++) for (let c = b + 1; c < cs.length; c++) {
        const trio = [cs[a], cs[b], cs[c]];
        const m = s.cand[trio[0]] | s.cand[trio[1]] | s.cand[trio[2]];
        if (POP[m] !== 3) continue;
        const elims = [];
        for (const i of UNITS[u]) {
          if (trio.includes(i) || s.g[i]) continue;
          for (const d of digits(s.cand[i] & m)) elims.push([i, d]);
        }
        if (elims.length) {
          const ds = digits(m);
          return {
            name: 'Naked triple', tier: 3, place: null, elims, cells: trio,
            text: listCells(trio) + ' only contain ' + ds.join(', ') + ' between them. Those three numbers ' +
              'must fill these three cells, so remove them from the rest of ' + UNIT_NAMES[u] + ': ' +
              listElims(elims) + '.'
          };
        }
      }
    }
    return null;
  }

  function xWing(s) {
    for (let d = 1; d <= 9; d++) {
      const b = bit(d);
      for (const byRow of [true, false]) {
        const lines = [];
        for (let k = 0; k < 9; k++) {
          const where = emptyWith(s, UNITS[byRow ? k : 9 + k], b);
          if (where.length === 2) lines.push({ k, where, cross: where.map(i => byRow ? COLI[i] : ROWI[i]) });
        }
        for (let a = 0; a < lines.length; a++) for (let c = a + 1; c < lines.length; c++) {
          const A = lines[a], C = lines[c];
          if (A.cross[0] !== C.cross[0] || A.cross[1] !== C.cross[1]) continue;
          const corners = A.where.concat(C.where), elims = [];
          for (const x of A.cross) {
            for (const i of emptyWith(s, UNITS[byRow ? 9 + x : x], b)) if (!corners.includes(i)) elims.push([i, d]);
          }
          if (elims.length) {
            const lineWord = byRow ? 'rows' : 'columns', crossWord = byRow ? 'columns' : 'rows';
            const crossNames = A.cross.map(x => x + 1).join(' and ');
            return {
              name: 'X-Wing', tier: 3, place: null, elims, cells: corners,
              text: 'In ' + lineWord + ' ' + (A.k + 1) + ' and ' + (C.k + 1) + ', ' + d + ' can only go in ' +
                crossWord + ' ' + crossNames + ' (' + listCells(corners) + '). Whichever way it falls, ' + d +
                ' takes both of those ' + crossWord + ', so remove it from the other cells in ' + crossWord +
                ' ' + crossNames + ': ' + listCells(elims.map(e => e[0])) + '.'
            };
          }
        }
      }
    }
    return null;
  }

  function xyWing(s) {
    for (let pivot = 0; pivot < 81; pivot++) {
      if (s.g[pivot] || POP[s.cand[pivot]] !== 2) continue;
      const [a, b] = digits(s.cand[pivot]);
      for (const [x, y] of [[a, b], [b, a]]) {
        for (const p1 of PEERS[pivot]) {
          const m1 = s.cand[p1];
          if (s.g[p1] || POP[m1] !== 2 || !(m1 & bit(x)) || (m1 & bit(y))) continue;
          const z = digits(m1 & ~bit(x))[0];
          for (const p2 of PEERS[pivot]) {
            if (p2 === p1 || s.g[p2] || s.cand[p2] !== (bit(y) | bit(z))) continue;
            const elims = [];
            for (let i = 0; i < 81; i++) {
              if (s.g[i] || i === pivot || i === p1 || i === p2) continue;
              if (SEES[p1][i] && SEES[p2][i] && (s.cand[i] & bit(z))) elims.push([i, z]);
            }
            if (elims.length) {
              return {
                name: 'XY-Wing', tier: 3, place: null, elims, cells: [pivot, p1, p2],
                text: cellName(pivot) + ' is ' + x + ' or ' + y + '. If it is ' + x + ', ' + cellName(p1) +
                  ' must be ' + z + '. If it is ' + y + ', ' + cellName(p2) + ' must be ' + z +
                  '. Either way one of them is ' + z + ', so remove ' + z + ' from cells that see both: ' +
                  listCells(elims.map(e => e[0])) + '.'
              };
            }
          }
        }
      }
    }
    return null;
  }

  const TECHNIQUES = [hiddenSingle, nakedSingle, lockedCandidates, nakedPair, hiddenPair, nakedTriple, xWing, xyWing];

  function findStep(s) {
    for (const t of TECHNIQUES) {
      const step = t(s);
      if (step) return step;
    }
    return null;
  }

  // Solve with logic only. Pass the solution to verify every step (used by tests).
  function rate(grid, solution) {
    const s = createState(grid);
    const counts = {};
    let maxTier = 0, steps = 0, advanced = 0, valid = true;
    for (;;) {
      if (s.g.every(v => v)) break;
      const step = findStep(s);
      if (!step) break;
      if (solution) {
        if (step.place && solution[step.place.i] !== step.place.d) valid = false;
        for (const [i, d] of step.elims) if (solution[i] === d) valid = false;
      }
      applyStep(s, step);
      counts[step.name] = (counts[step.name] || 0) + 1;
      maxTier = Math.max(maxTier, step.tier);
      if (step.tier >= 2) advanced++;
      steps++;
    }
    return { solved: s.g.every(v => v), maxTier, counts, steps, advanced, valid };
  }

  /* ---------- Levels and generation ---------- */
  const LEVELS = {
    beginner: { label: 'Beginner', minClues: 36, tier: 1 },
    intermediate: { label: 'Intermediate', minClues: 28, tier: 2 },
    expert: { label: 'Expert', minClues: 17, tier: 3, maxClues: 26 }
  };

  const countClues = g => g.reduce((n, v) => n + (v ? 1 : 0), 0);

  function attempt(level, rng) {
    const cfg = LEVELS[level];
    const solution = generateSolution(rng);
    const puzzle = makePuzzle(solution, cfg.minClues, rng);
    const rating = rate(puzzle);
    return { level, puzzle, solution, rating, clues: countClues(puzzle) };
  }

  // Lower score is better; Infinity means "not usable".
  function score(level, a) {
    const r = a.rating, want = LEVELS[level].tier;
    if (!r.solved) return Infinity;
    const cfg = LEVELS[level];
    if (r.maxTier === want) return cfg.maxClues && a.clues > cfg.maxClues ? 50 + a.clues : 0;
    if (level === 'expert' && r.maxTier === 2) return 100 - r.advanced;
    if (level === 'intermediate' && r.maxTier === 1) return 200;
    return Infinity;
  }

  function* attempts(level, budgetMs, rng) {
    const start = Date.now();
    let best = null, bestScore = Infinity, tries = 0;
    for (;;) {
      const a = attempt(level, rng);
      tries++;
      const sc = score(level, a);
      if (sc < bestScore) { best = a; bestScore = sc; }
      if (bestScore === 0 || (best && Date.now() - start > budgetMs)) break;
      yield tries;
    }
    best.exact = bestScore === 0;
    best.tries = tries;
    return best;
  }

  const BUDGET = { beginner: 2000, intermediate: 4000, expert: 8000 };

  function generate(level, opts) {
    opts = opts || {};
    const it = attempts(level, opts.budgetMs || BUDGET[level], opts.rng || Math.random);
    for (;;) { const n = it.next(); if (n.done) return n.value; }
  }

  async function generateAsync(level, opts) {
    opts = opts || {};
    const it = attempts(level, opts.budgetMs || BUDGET[level], opts.rng || Math.random);
    for (;;) {
      const n = it.next();
      if (n.done) return n.value;
      if (opts.onProgress) opts.onProgress(n.value);
      await new Promise(r => setTimeout(r, 0));
    }
  }

  /* ---------- Hints ---------- */
  function getHint(values, solution) {
    for (let i = 0; i < 81; i++) {
      if (values[i] && values[i] !== solution[i]) {
        return {
          type: 'mistake', i, title: 'Check this cell',
          text: 'The ' + values[i] + ' in ' + cellWords(i) + ' is not correct. Erase it and look again.'
        };
      }
    }
    if (values.every(v => v)) return null;
    const s = createState(values);
    const chain = [];
    for (let k = 0; k < 400; k++) {
      const step = findStep(s);
      if (!step) break;
      if (step.place) return { type: 'step', i: step.place.i, d: step.place.d, title: step.name, step, chain };
      applyStep(s, step);
      chain.push(step);
    }
    const i = values.findIndex(v => !v);
    return {
      type: 'reveal', i, d: solution[i], title: 'Reveal one cell', chain: [],
      text: 'No step was found with the techniques in this guide. ' + cellWords(i)[0].toUpperCase() +
        cellWords(i).slice(1) + ' is ' + solution[i] + '.'
    };
  }

  function candidatesFor(values, i) {
    if (values[i]) return 0;
    let m = ALL;
    for (const p of PEERS[i]) if (values[p]) m &= ~bit(values[p]);
    return m;
  }

  const api = {
    ROWI, COLI, BOXI, UNITS, UNIT_NAMES, PEERS, LEVELS, bit, digits, cellName, cellWords,
    solveCount, generateSolution, makePuzzle, createState, findStep, applyStep, rate,
    generate, generateAsync, getHint, candidatesFor, countClues, mulberry32,
    techniques: { hiddenSingle, nakedSingle, lockedCandidates, nakedPair, hiddenPair, nakedTriple, xWing, xyWing }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Sudoku = api;
})(typeof self !== 'undefined' ? self : this);
