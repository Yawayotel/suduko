(function () {
  'use strict';
  const S = window.Sudoku;
  const $ = id => document.getElementById(id);
  const SAVE_KEY = 'sudoku-game-v1';
  const SETTINGS_KEY = 'sudoku-settings-v1';

  const boardEl = $('board'), numpadEl = $('numpad');
  const cells = [], padButtons = [];
  let game = null;        // current puzzle state
  let selected = -1;
  let notesMode = false;
  let hint = null;        // hint currently shown
  let busy = false;
  let chosenLevel = 'beginner';
  let settings = { showMistakes: true };

  /* ---------- Storage ---------- */
  function save() {
    try { if (game) localStorage.setItem(SAVE_KEY, JSON.stringify(game)); } catch (e) { /* storage unavailable */ }
  }
  function load() {
    try {
      const g = JSON.parse(localStorage.getItem(SAVE_KEY));
      const ok = g && Array.isArray(g.puzzle) && g.puzzle.length === 81 && Array.isArray(g.solution) &&
        g.solution.length === 81 && Array.isArray(g.values) && g.values.length === 81 &&
        Array.isArray(g.notes) && g.notes.length === 81 && S.LEVELS[g.level];
      if (!ok) return null;
      g.history = Array.isArray(g.history) ? g.history.slice(-200) : [];
      return g;
    } catch (e) { return null; }
  }
  try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}); } catch (e) { /* ignore */ }

  /* ---------- Build the board ---------- */
  for (let i = 0; i < 81; i++) {
    const r = S.ROWI[i], c = S.COLI[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cell' + (c % 3 === 2 && c < 8 ? ' br' : '') + (r % 3 === 2 && r < 8 ? ' bb' : '') +
      (c === 8 ? ' c9' : '') + (r === 8 ? ' r9' : '');
    btn.setAttribute('role', 'gridcell');
    btn.tabIndex = i === 0 ? 0 : -1;
    btn.addEventListener('click', () => select(i));
    boardEl.appendChild(btn);
    cells.push(btn);
  }
  for (let d = 1; d <= 9; d++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = d + '<small></small>';
    b.addEventListener('click', () => input(d));
    numpadEl.appendChild(b);
    padButtons.push(b);
  }
  const padErase = document.createElement('button');
  padErase.type = 'button';
  padErase.innerHTML = '⌫<small>erase</small>';
  padErase.setAttribute('aria-label', 'Erase');
  padErase.addEventListener('click', erase);
  numpadEl.appendChild(padErase);

  /* ---------- Game actions ---------- */
  function newGameState(gen) {
    return {
      level: gen.level, puzzle: gen.puzzle, solution: gen.solution, values: gen.puzzle.slice(),
      notes: new Array(81).fill(0), history: [], elapsed: 0, mistakes: 0, hints: 0, done: false,
      exact: gen.exact
    };
  }

  async function startNewGame(level) {
    if (busy) return;
    busy = true;
    $('busy').hidden = false;
    clearHint();
    try {
      const gen = await S.generateAsync(level);
      game = newGameState(gen);
      chosenLevel = level;
      selected = -1;
      save();
    } finally {
      busy = false;
      $('busy').hidden = true;
      render();
      const first = game ? game.values.findIndex(v => !v) : -1;
      if (first >= 0) select(first, true);
    }
  }

  function hasProgress() {
    return game && !game.done && game.values.some((v, i) => v && !game.puzzle[i]);
  }

  function requestNewGame() {
    if (hasProgress()) $('confirmDialog').showModal();
    else startNewGame(chosenLevel);
  }

  function select(i, focus) {
    selected = i;
    cells.forEach((c, k) => { c.tabIndex = k === i ? 0 : -1; });
    if (focus !== false) cells[i].focus();
    render();
  }

  function record(changed) {
    const entry = changed.map(i => [i, game.values[i], game.notes[i]]);
    game.history.push(entry);
    if (game.history.length > 200) game.history.shift();
  }

  function canEdit(i) {
    return game && !game.done && !busy && i >= 0 && !game.puzzle[i];
  }

  function input(d) {
    if (!canEdit(selected)) return;
    const i = selected;
    if (notesMode) {
      if (game.values[i]) return;
      record([i]);
      game.notes[i] ^= S.bit(d);
    } else {
      if (game.values[i] === d) return;
      const peers = S.PEERS[i].filter(p => !game.values[p] && (game.notes[p] & S.bit(d)));
      record([i].concat(peers));
      game.values[i] = d;
      game.notes[i] = 0;
      for (const p of peers) game.notes[p] &= ~S.bit(d);
      if (d !== game.solution[i]) game.mistakes++;
    }
    afterChange();
  }

  function erase() {
    if (!canEdit(selected)) return;
    const i = selected;
    if (!game.values[i] && !game.notes[i]) return;
    record([i]);
    game.values[i] = 0;
    game.notes[i] = 0;
    afterChange();
  }

  function undo() {
    if (!game || game.done || busy || !game.history.length) return;
    for (const [i, v, n] of game.history.pop()) { game.values[i] = v; game.notes[i] = n; }
    afterChange();
  }

  function fillNotes() {
    if (!game || game.done || busy) return;
    const empty = [];
    for (let i = 0; i < 81; i++) if (!game.values[i]) empty.push(i);
    if (!empty.length) return;
    record(empty);
    for (const i of empty) game.notes[i] = S.candidatesFor(game.values, i);
    afterChange();
  }

  function toggleNotes() {
    notesMode = !notesMode;
    render();
  }

  function afterChange() {
    clearHint();
    if (game.values.every((v, i) => v === game.solution[i])) {
      game.done = true;
      save();
      render();
      showWin();
      return;
    }
    save();
    render();
  }

  /* ---------- Hints ---------- */
  function showHint() {
    if (!game || game.done || busy) return;
    const h = S.getHint(game.values, game.solution);
    if (!h) return;
    game.hints++;
    hint = h;
    save();
    $('hintTitle').textContent = h.title;
    const chain = $('hintChain');
    chain.textContent = '';
    if (h.type === 'step') {
      $('hintText').textContent = h.step.text;
      if (h.chain.length) {
        const shown = h.chain.slice(-3);
        for (const st of shown) {
          const li = document.createElement('li');
          li.textContent = st.name + ': ' + st.text;
          chain.appendChild(li);
        }
        const li = document.createElement('li');
        li.textContent = 'Then: ' + h.step.text;
        chain.appendChild(li);
        const n = h.chain.length, plural = n === 1 ? '' : 's';
        const hasNotes = game.notes.some(x => x);
        $('hintText').textContent = 'First clear some notes: ' + n + ' step' + plural + ' using ' +
          [...new Set(h.chain.map(c => c.name))].join(', ') + '.' +
          (n > shown.length ? ' The last ' + shown.length + ' are shown below.' : '') +
          (hasNotes ? '' : ' Press Fill notes first so you can follow along.');
      }
      $('hintFill').textContent = 'Fill in ' + h.d;
    } else {
      $('hintText').textContent = h.text;
      $('hintFill').textContent = h.type === 'mistake' ? 'Erase it' : 'Fill in ' + h.d;
    }
    $('hintPanel').hidden = false;
    select(h.i);
  }

  function fillHint() {
    if (!hint || !game) return;
    const h = hint;
    selected = h.i;
    const wasNotes = notesMode;
    notesMode = false;
    if (h.type === 'mistake') erase(); else input(h.d);
    notesMode = wasNotes;
    clearHint();
    if (!game.done) select(h.i);
    else render();
  }

  function clearHint() {
    hint = null;
    $('hintPanel').hidden = true;
  }

  /* ---------- Rendering ---------- */
  const fmtTime = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

  function render() {
    document.querySelectorAll('.level').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === chosenLevel)));
    if (!game) return;
    $('levelLabel').textContent = S.LEVELS[game.level].label + (game.done ? ' · solved' : '');
    $('timer').textContent = fmtTime(game.elapsed);
    $('mistakes').textContent = game.mistakes;
    $('hints').textContent = game.hints;
    $('notes').setAttribute('aria-pressed', String(notesMode));
    $('notes').textContent = 'Notes: ' + (notesMode ? 'on' : 'off');
    numpadEl.classList.toggle('notes-on', notesMode);
    $('undo').disabled = !game.history.length || game.done;

    const sv = selected >= 0 ? game.values[selected] : 0;
    const focusCells = new Set(hint && hint.type === 'step' ? (hint.chain.length ? hint.chain[hint.chain.length - 1].cells : hint.step.cells) : []);
    for (let i = 0; i < 81; i++) {
      const v = game.values[i], el = cells[i], given = !!game.puzzle[i];
      const conflict = v && S.PEERS[i].some(p => game.values[p] === v);
      const wrong = settings.showMistakes && v && !given && v !== game.solution[i];
      const peer = selected >= 0 && i !== selected && (S.ROWI[i] === S.ROWI[selected] ||
        S.COLI[i] === S.COLI[selected] || S.BOXI[i] === S.BOXI[selected]);
      el.classList.toggle('given', given);
      el.classList.toggle('sel', i === selected);
      el.classList.toggle('peer', peer);
      el.classList.toggle('same', !!sv && v === sv && i !== selected);
      el.classList.toggle('conflict', !!conflict);
      el.classList.toggle('wrong', !!wrong);
      el.classList.toggle('target', !!hint && hint.i === i);
      el.classList.toggle('focus', focusCells.has(i));

      if (v) {
        if (el.dataset.show !== 'v' + v) { el.textContent = v; el.dataset.show = 'v' + v; }
      } else {
        const n = game.notes[i];
        const key = 'n' + n + (sv ? '-' + sv : '');
        if (el.dataset.show !== key) {
          el.textContent = '';
          if (n) {
            const box = document.createElement('span');
            box.className = 'notes';
            for (let d = 1; d <= 9; d++) {
              const sp = document.createElement('span');
              if (n & S.bit(d)) { sp.textContent = d; if (d === sv) sp.className = 'hl'; }
              box.appendChild(sp);
            }
            el.appendChild(box);
          }
          el.dataset.show = key;
        }
      }
      const rc = 'Row ' + (S.ROWI[i] + 1) + ', column ' + (S.COLI[i] + 1);
      const what = v ? (given ? 'clue ' + v : v + (wrong ? ', incorrect' : '')) :
        (game.notes[i] ? 'empty, notes ' + S.digits(game.notes[i]).join(' ') : 'empty');
      el.setAttribute('aria-label', rc + ': ' + what);
    }
    for (let d = 1; d <= 9; d++) {
      const used = game.values.filter(v => v === d).length;
      const left = Math.max(0, 9 - used);
      padButtons[d - 1].querySelector('small').textContent = left ? left + ' left' : 'done';
      padButtons[d - 1].disabled = game.done || (!notesMode && left === 0);
      padButtons[d - 1].setAttribute('aria-label', (notesMode ? 'Note ' : 'Enter ') + d + ', ' + left + ' left');
    }
    padErase.disabled = game.done;
  }

  function showWin() {
    $('winText').textContent = S.LEVELS[game.level].label + ' puzzle solved in ' + fmtTime(game.elapsed) +
      ' with ' + game.mistakes + ' mistake' + (game.mistakes === 1 ? '' : 's') + ' and ' +
      game.hints + ' hint' + (game.hints === 1 ? '' : 's') + '.';
    $('winDialog').showModal();
  }

  /* ---------- Timer ---------- */
  setInterval(() => {
    if (!game || game.done || busy || document.hidden) return;
    game.elapsed++;
    $('timer').textContent = fmtTime(game.elapsed);
    if (game.elapsed % 5 === 0) save();
  }, 1000);
  document.addEventListener('visibilitychange', save);

  /* ---------- Events ---------- */
  document.querySelectorAll('.level').forEach(b => b.addEventListener('click', () => {
    chosenLevel = b.dataset.level;
    render();
    requestNewGame();
  }));
  $('newGame').addEventListener('click', requestNewGame);
  $('confirmYes').addEventListener('click', () => { $('confirmDialog').close(); startNewGame(chosenLevel); });
  $('confirmNo').addEventListener('click', () => {
    $('confirmDialog').close();
    if (game) { chosenLevel = game.level; render(); }
  });
  $('confirmDialog').addEventListener('cancel', () => { if (game) { chosenLevel = game.level; render(); } });
  $('winNew').addEventListener('click', () => { $('winDialog').close(); startNewGame(chosenLevel); });
  $('winClose').addEventListener('click', () => $('winDialog').close());
  $('undo').addEventListener('click', undo);
  $('erase').addEventListener('click', erase);
  $('notes').addEventListener('click', toggleNotes);
  $('autoNotes').addEventListener('click', fillNotes);
  $('hint').addEventListener('click', showHint);
  $('hintFill').addEventListener('click', fillHint);
  $('hintClose').addEventListener('click', () => { clearHint(); render(); });
  const mistakesBox = $('showMistakes');
  mistakesBox.checked = settings.showMistakes;
  mistakesBox.addEventListener('change', () => {
    settings.showMistakes = mistakesBox.checked;
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
    render();
  });

  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || !game) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const moves = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 };
    if (moves[k] !== undefined) {
      e.preventDefault();
      const cur = selected < 0 ? 0 : selected;
      let r = S.ROWI[cur], c = S.COLI[cur];
      if (k === 'ArrowUp') r = (r + 8) % 9;
      if (k === 'ArrowDown') r = (r + 1) % 9;
      if (k === 'ArrowLeft') c = (c + 8) % 9;
      if (k === 'ArrowRight') c = (c + 1) % 9;
      select(r * 9 + c);
      return;
    }
    if (/^[1-9]$/.test(k)) { e.preventDefault(); input(+k); return; }
    if (k === 'Backspace' || k === 'Delete' || k === '0') { e.preventDefault(); erase(); return; }
    if (k === 'n' || k === 'N') { toggleNotes(); return; }
    if (k === 'h' || k === 'H') { showHint(); }
  });

  /* ---------- Start ---------- */
  const saved = load();
  if (saved && !saved.done) {
    game = saved;
    chosenLevel = saved.level;
    render();
  } else {
    startNewGame(saved ? saved.level : 'beginner');
  }
})();
