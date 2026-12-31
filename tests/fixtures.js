// Made-up book data and campaign. Nothing here comes from the game's books or a real save.
const req = (mode, want, ...names) => ({ mode, want, names, min: 1 });
export const book = {
  app: "gloomhaven-tracker-book", format: 1, pictures: { "Test Goblin": "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==" },
  lists: {
    scenarios: [[1, "Test Cellar", "A-1", "Campaign", ""], [2, "Test Attic", "A-2", "Campaign", ""], [3, "Test Garden", "A-3", "Campaign", ""], [4, "Test Shed", "A-4", "Personal", ""]],
    unlocks: { 1: [2], 2: [3] }, requirements: { 3: [req("all", false, ["global", "Test Curse"])] }, lastCampaign: 3, chooser: 2,
    achievements: [["Test Honour", "party", [1], [], 0], ["Test Curse", "global", [], [], 1]],
    setup: { 1: [["T1a"], [["Test Goblin", [1, 0, 2, 1, 3, 2]]], [], [], [["Test Crate", 2]], { "Test door": 1 }, 3] },
    townRecords: [{ pages: "1–2", req: { ret: 1 }, gives: [{ scen: 4 }] }, { pages: "3–4", req: { pros: 9 } }],
    classes: ["Tester", "Checker"]
  }
};
const by = "u_oldtrackerid";
export const save = {
  app: "gloomhaven-tracker", format: 1, exportedAt: "2026-01-01T00:00:00.000Z",
  collections: {
    ledger: { a1: { track: "rep", delta: 1, reason: "", by, at: 1 }, a2: { track: "pros", delta: 4, reason: "é <b>", by, at: 2 }, a3: { track: "gold", delta: 10, reason: "", by, at: 3 } },
    achievements: { "party-test-honour": { name: "Test Honour", kind: "party", src: "book", by, at: 4 } },
    progress: { 1: { done: true } }, notes: {},
    retirements: { r1: { name: "Pat", cls: "Tester", player: "Sam", level: 4, perks: null, quest: "", notes: "", done: true, by, at: 5 } },
    townrecords: { e1: { read: true, by, at: 6 } }, party: { info: { name: "Test party", by, at: 7 } }
  }
};
const icon = btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 9L4.500 0 9 9z"/></svg>');
export const classFile = {
  app: "gloomhaven-tracker-classes", format: 1,
  items: [{ id: 1, name: "Test Boots", slot: "legs", cost: 20, count: 1, prosperity: 1, text: { lines: [{ t: "Test your step.", d: 0 }], tags: ["Spent after use"] } }, { id: 2, name: "Test Hat", slot: "head", cost: 30, count: 2, prosperity: 2 }, { id: 90, name: "Test Secret Hat", slot: "head", cost: 50, count: 1 }],
  quests: [
    { id: 701, name: "Test the <b> Waters", box: "checker", goals: [{ text: "Test puddles crossed", count: 2 }, { text: "Test lake crossed", count: 1, after: [1] }] },
    { id: 702, name: "Test of Riches", envelope: "Q", goals: [{ text: "Gold owned", count: 30, from: "gold" }, { text: "Test gifts", count: 40, from: "donated" }, { text: "Leg items", count: 1, from: "slots:legs|head" }] }],
  classes: [
    { id: "test-er", names: ["Tester", "Quality Person"], hand: 9, hp: [6, 7, 8, 9, 10, 11, 12, 13, 14], icon, perks: [{ text: "Remove two <b> cards", count: 1 }, { text: "Add one test card", count: 2 }],
      cards: [{ id: 11, name: "Test Poke", level: 1, initiative: 20 }, { id: 12, name: "Test Trick", level: "X", initiative: 30 }, { id: 13, name: "Test Hop", level: 2, initiative: 60, text: {
        top: { lines: [{ t: "Attack 9 <b>", d: 0 }, { t: "Range 8", d: 1 }, { hex: "0,1,a|1,0,t|1,1,t", d: 1 }], tags: ["7 experience"] }, bottom: { lines: [{ t: "Move 9", d: 0 }], tags: [], lost: 1 } } }, { id: 14, name: "Test Jab", level: 2, initiative: 15 }, { id: 15, name: "Test Slam", level: 3, initiative: 80 }] },
    { id: "checker", names: ["Checker"], hand: 8, hp: [5, 6, 7, 8, 9, 10, 11, 12, 13], icon, perks: [{ text: "Add one check card", count: 1 }], cards: [] }
  ]
};

// Jaws of the Lion, in the source project's format. Also made up.
const mon = (name, m) => ({ name, ...m });
export const jotlSource = {
  scenarios: [
    { index: "2", name: "Test Pond", flowChartGroup: "main", coordinates: { gridLocation: "B2" }, unlocks: ["3", "4"], rewards: { itemDesigns: ["1-2"], gold: 5 }, monsters: ["test-frog", "test-newt"], rooms: [
      { monster: [mon("test-frog", { type: "normal" }), mon("test-frog-scenario-2", { player2: "normal", player4: "elite" })] }, { monster: [mon("test-king", { type: "boss" })] }] },
    { index: "1", name: "Test Lane", flowChartGroup: "intro", unlocks: ["2"], monsters: ["test-frog"], rooms: [{}] },
    { index: "3", name: "Test Left", flowChartGroup: "main", blocks: ["4"], rewards: { items: ["3"] }, rooms: [] },
    { index: "4", name: "Test Right", flowChartGroup: "main", blocks: ["3"], rewards: { items: ["3"] }, rooms: [] },
    { index: "5", name: "Test End", flowChartGroup: "main", rooms: [] },
    { index: "6", name: "Test Errand", flowChartGroup: "city-events", rooms: [] }],
  conclusions: [{ index: "5-3", parent: "3", conclusion: true, unlocks: ["5"] }, { index: "5-4", parent: "4", conclusion: true, unlocks: ["5"] }, { index: "9", parent: "1", unlocks: ["6"] }]
};
export const jotlFile = {
  app: "gloomhaven-tracker-jotl", format: 1,
  lists: { scenarios: [[1, "Test Lane", "", "Campaign", ""], [2, "Test Pond", "B2", "Campaign", ""], [3, "Test Left", "", "Campaign", ""], [4, "Test Right", "", "Campaign", ""], [5, "Test End", "", "Campaign", ""], [6, "Test Errand", "", "City", ""]],
    unlocks: { 1: [2], 2: [3, 4], 3: [5], 4: [5] }, blocks: { 3: [4], 4: [3] }, requirements: {}, lastCampaign: 5, chooser: 0, achievements: [], townRecords: [], classes: ["Prowler"],
    setup: { 1: [[], [], [], ["Test Frog"], [], {}, 0], 2: [[], [["Test Frog", [2, 0, 1, 0, 1, 1]]], ["Test King"], ["Test Newt"], [], {}, 0], 3: [[], [], [], [], [], {}, 0], 4: [[], [], [], [], [], {}, 0], 5: [[], [], [], [], [], {}, 0], 6: [[], [], [], [], [], {}, 0] } },
  classFile: { app: "gloomhaven-tracker-classes", format: 1, quests: [], items: [{ id: 1, name: "Test Cap", slot: "head", cost: 20, count: 1, after: 2 }, { id: 2, name: "Test Socks", slot: "legs", cost: 15, count: 2, after: 2 }, { id: 3, name: "Test Medal", slot: "small", cost: 40, count: 1, gives: [3, 4] }, { id: 4, name: "Test Riddle Ring", slot: "small", cost: 40, count: 1 }],
    classes: [{ id: "prowler", names: ["Prowler"], hand: 9, hp: [6, 7, 8, 9, 10, 11, 12, 13, 14], icon, perks: [{ text: "Add one prowl card", count: 1 }], cards: [{ id: 21, name: "Test Creep", level: "A", initiative: 12 }, { id: 22, name: "Test Leap", level: 2, initiative: 40 }] }] }
};
