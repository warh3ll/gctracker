# Gloomhaven campaign tracker

A shared tracker for Gloomhaven and Jaws of the Lion parties: characters, reputation, prosperity, achievements, scenarios, setup lists, retirements and notes. GitHub Pages serves the page. The campaign lives in a private Firebase database that only invited players can open.

An unofficial fan tool. Gloomhaven belongs to Cephalofair Games.

## This repository is public

Never commit book scans, artwork, the book data file, save codes, backups, players' addresses or a Firebase service account key. `.gitignore` blocks the usual file names, but check before you commit. The Firebase web settings in `js/firebase-config.js` are fine to publish; `firestore.rules` protects the data.

## Setting it up

1. In the [Firebase console](https://console.firebase.google.com/), create a project on the free Spark plan.
2. Authentication: turn on the **Google** sign-in method. For players without a Google account, also turn on **Email/Password** and, under it, **Email link (passwordless sign-in)**; the free plan sends 5 of those emails a day. Then add `warh3ll.github.io` under Settings > Authorized domains.
3. Firestore Database: create a database in production mode. In its **Rules** tab, replace everything with the contents of `firestore.rules` and publish.
4. In Firestore's **Data** tab, start a collection called `members`. Add a document whose ID is your own Google address in lowercase, with one text field: `role` = `owner`.
5. The web app settings from Project settings are already in `js/firebase-config.js`. Replace them if you move to another Firebase project.
6. In this repository's Settings > Pages, deploy from the `main` branch, root folder.
7. Open <https://warh3ll.github.io/gctracker/> and sign in. On the Data page, load the book data file and the class data file, and restore your save code. Then create an invite link under Players on the Party page and send it to your party. Anyone who opens it and signs in joins as a player until you turn it off. Removing a player turns it off too.

The free plan has no automatic backups, so make a save code after each session (Data > Back up & restore). A save code holds the party that's open, so make one for each party.

## More than one party

The button at the top of the menu switches between your parties and starts new ones. Any player can start a party, and runs it: they invite its players, and only those players can open it. The book and class data are shared by all parties, and only the tracker's owner can load them. The page opens the party you used last.

A new party plays Gloomhaven or Jaws of the Lion. A Jaws of the Lion party hides what that game doesn't have (reputation, prosperity, donations, achievements, personal quests, retirements and Town Records), and its shop follows the completed scenarios.

The person who runs a later party can delete it on the Data page. That closes it for everyone but erases nothing: they can bring it back from the menu. The first party can't be deleted. To erase a deleted party for good, remove its record under `parties` in the Firebase console, together with everything under it.

In Firestore, the first party's records are at the top level, and later parties are under `parties/{id}`. `accounts/{user id}` lists the later parties someone has joined.

## How it fits together

| File | What it does |
| --- | --- |
| `index.html`, `css/style.css` | The page |
| `js/app.js` | Pages, rules and sign-in screens |
| `js/store.js` | Everything that talks to Firebase |
| `js/character.js` | Character sheet rules shared by all classes |
| `js/perks.js` | Class icons and perk lists, read from the private class data file |
| `js/gear.js` | Skills (ability cards) and items on a character's page |
| `tools/stamp.mjs` | Puts a version on the script and stylesheet addresses in `index.html`. Run `npm run stamp` after changing one |
| `tools/class-data.mjs`, `tools/card-text.mjs`, `tools/jotl.mjs` | Build the private class data file and the Jaws of the Lion file, with the card texts written out in words |
| `js/goals.js` | Personal quests: finding them and counting their requirements |
| `js/feed.js` | The list of updates shown on Home and in the log |
| `js/savecode.js` | Reading, writing and checking save codes |
| `firestore.rules` | Who can read and change what. Publish it again in the console whenever it changes |

## Class data

Class icons, perks, ability cards, items and personal quests aren't in this repository. `node tools/class-data.mjs <folder>` builds a private file from the open-source [Gloomhaven Secretariat](https://github.com/Lurkars/gloomhavensecretariat) project. The folder has to be outside this repository. The campaign owner loads the file on the Data page. A file built before the card texts were added still works, but the character pages can't show what the cards say. The same goes for files from before the personal quests: players can still type theirs in.

## Jaws of the Lion

`node tools/class-data.mjs <folder> jotl` builds one private file with that game's classes, cards, items and scenarios. The tracker's owner loads it on the Data page, under Jaws of the Lion.

## Tests

`npm install`, then `npm test`. The emulator tests need Java 25 and a Chromium browser, with its path in `CHROME_PATH`. They use made-up data. To test with your real files, keep them outside this folder and set `PAGE_BOOK` and `PAGE_SAVE` to their paths.
