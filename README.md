# Sudoku

A browser Sudoku game with three levels, notes, hints and a step-by-step guide for expert puzzles. It is plain HTML, CSS and JavaScript, needs no install and works offline.

## Play

Open `index.html` in any modern browser.

- **Levels:** Beginner, Intermediate and Expert
- **Notes:** press *Notes* (or N) to pencil in candidates, or *Fill notes* to add them all
- **Hint:** names the technique, highlights the cells and explains the reasoning
- **Undo, mistakes and timer:** with an option to show mistakes as you play
- **Saves automatically:** reload the page and carry on
- **Keyboard:** arrows move, 1-9 enter, Backspace erases, N notes, H hint, Ctrl+Z undo

## How the levels are made

Every puzzle has exactly one solution and is checked by a logic solver, so it can be solved without guessing.

| Level | Clues | Techniques needed |
|---|---|---|
| Beginner | 36 | Hidden and naked singles |
| Intermediate | about 28-30 | Locked candidates, naked and hidden pairs |
| Expert | about 25-26 | Naked triple, X-Wing or XY-Wing |

If no expert puzzle is found within 8 seconds, the hardest one found is used instead.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page layout and the solving guide |
| `style.css` | Styles, including dark mode and phone layout |
| `sudoku-engine.js` | Generator, solution checker, logic solver and hints |
| `app.js` | Game screen, input, notes, undo, saving |
| `tests/engine-tests.html` | Engine tests: open in a browser and check that it says ALL PASSED |

## Tests

The tests check the board rules, the solver, each technique, and 22 generated puzzles across the three levels. For every puzzle they confirm a unique solution, verify each logic step against the answer, and finish the game using hints alone.
