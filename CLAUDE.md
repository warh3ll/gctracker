# Gloomhaven campaign tracker

A static page (plain HTML, CSS and JavaScript modules, no build step) on GitHub Pages, with its data in Firebase. README.md covers the setup and what each file does.

## Workflow

Claude manages the branches, commits and pull requests. The user decides what gets merged.

1. Start each piece of work on a new branch from an up-to-date `main`. Never commit directly to `main`.
2. Keep each pull request to one step that works on its own. Commit, push and open it without asking.
3. When it's ready, summarize for the user: what was built, how it was tested, what wasn't tested, and any manual step. Link the pull request.
4. **Merge only when the user says to, after that summary.** Approval covers that pull request only. If it changes after the summary, other than in ways the user asked for, summarize again before merging.
5. Squash merge, delete the branch, and update local `main`.

Merging publishes: GitHub Pages serves `main`, so a merge changes the live site the party uses.

## Never affect the party's current data

No change may alter, delete, hide or reinterpret what the party has already recorded. This comes before every other goal.

- Only add: new collections and new optional fields. Never rename, move, convert or remove existing records or fields, and never run a migration or write to old records when the page loads.
- Read old records exactly as they are, and handle fields they lack. Totals, completed scenarios, achievements, retirements, Town Records and notes must come out the same before and after a change.
- Never connect to the live database for testing or development. Use the emulator and made-up data.
- Rule changes must not cut members off from existing data.
- Save codes made before a change must still restore, and restoring one must not silently delete kinds of data the code is too old to contain.
- Test each change that touches data against records in the old format, and state in the summary how existing data was kept safe.
- If a request can't be done without affecting existing data, stop and ask the user.

## Ask the user

Ask before going ahead when a choice affects how the party uses the tracker, who can see or change what, or data that already exists, and when a request can be read in more than one way. Give the options and a recommendation. Settle ordinary implementation details without asking, and mention them in the summary if they matter.

## This repository is public

- Never commit book text, artwork, class icons, perk lists, the book data file, save codes, backups, players' names or addresses, or service account keys. Check the staged files before every commit.
- Anything taken from the game's books or cards belongs in the private book data file, which the owner loads into Firestore. Tests use the made-up data in `tests/fixtures.js`.
- Pull request text and screenshots are public too. Only use screenshots of made-up data.

## Data and rules

- The live campaign has no automatic backups. Before a merge that touches data or rules, remind the user to make a save code.
- `firestore.rules` isn't deployed by merging. The user publishes it by hand in the Firebase console. When it changes, say so at the top of the summary, and say whether to publish before or after the merge.
- Rules decide who can do what. Hiding a button isn't protection. Each permission change needs tests in `tests/rules.test.js` for what is allowed and what is refused.
- A new campaign collection must be added to `firestore.rules` (twice: for the first party and under `parties/{party}`), to `COLLECTIONS` and `ADDED` in `js/savecode.js`, and to `BK_COLS` in `js/app.js`. Otherwise backups silently leave it out.
- Escape everything users type with `esc()` before putting it in HTML.

## Tests

- After changing anything in `js/` or `css/`, run `npm run stamp`. It updates the version in `index.html`, so browsers don't mix old and new files.
- `npm install`, then `npm test`. `npm run test:unit` needs no emulator.
- The emulator tests need Java and a Chromium browser, with its path in `CHROME_PATH`. If they can't run, say so in the summary.
- For layout changes, check phone and desktop widths, and light and dark mode.
- Update README.md in the same pull request when setup steps or page names change.
