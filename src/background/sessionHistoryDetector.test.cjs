const assert = require("node:assert/strict");
const test = require("node:test");

const detector = import("./sessionHistoryDetector.js");
const urls = (first, count, project = "a") =>
  Array.from({ length: count }, (_, n) => `https://${project}.example.test/${first + n}`);

function session(id, date, windows, extra = {}) {
  return {
    id,
    name: id,
    date,
    tag: [],
    windows: Object.fromEntries(
      windows.map((tabs, w) => [
        `${id}-window-${w}`,
        Object.fromEntries(
          tabs.map((url, index) => [`${id}-tab-${index}`, { url, title: url, index }])
        )
      ])
    ),
    ...extra
  };
}

const chromiumPlaceholder = url =>
  `chrome-extension://${"a".repeat(32)}/replaced/index.html?state=redirect&url=${encodeURIComponent(url)}`;
const firefoxPlaceholder = url =>
  `moz-extension://11111111-2222-4333-8444-555555555555/replaced/replaced.html?url=${encodeURIComponent(url)}&state=open_faild`;

async function search(reference, candidates) {
  const { createHistorySearch } = await detector;
  const search = createHistorySearch(reference);
  for (const candidate of candidates) search.consider(candidate);
  return search.finish();
}

test("400 retained distinct URLs link a 500 → 1400 expansion", async () => {
  const older = session("old", 1, [urls(0, 500)], { tabsNumber: 1 });
  const newer = session("new", 2, [urls(100, 1400)]);
  const { entries } = await search(newer, [older]);
  assert.deepEqual(
    entries.map(({ session }) => session.id),
    ["old"]
  );
  assert.equal(entries[0].evidence.sharedDistinct, 400);
  assert.equal(entries[0].session.tabsNumber, 500);
  assert.deepEqual(
    entries[0].session.windows[0].tabs.filter(tab => tab.missing).map(tab => tab.url),
    urls(0, 100)
  );
});

test("preserving 400 of 500 older URLs can link an expansion to 1800", async () => {
  const older = session("old", 1, [urls(0, 500)]);
  const newer = session("new", 2, [urls(100, 1800)]);
  const { entries } = await search(newer, [older]);
  assert.deepEqual(entries.map(({ session }) => session.id), ["old"]);
  assert.equal(entries[0].evidence.sharedDistinct, 400);
});

test("rejects 177 shared URLs out of 950 and keeps searching for a true link", async () => {
  const shared = [...urls(0, 177), ...urls(0, 18)];
  const unrelatedTabs = [...shared, ...urls(0, 773, "other"), ...urls(0, 55, "other")];
  const falseMatch = session(
    "unrelated",
    2,
    Array.from({ length: 9 }, (_, i) => unrelatedTabs.slice(i * 114, (i + 1) * 114))
  );
  const referenceTabs = [...shared, ...urls(0, 434, "reference")];
  const reference = session("reference", 3, [referenceTabs]);
  const earlier = session("earlier", 1, [referenceTabs]);
  const { entries, uncertain } = await search(reference, [falseMatch, earlier]);

  assert.deepEqual(entries.map(({ session }) => session.id), ["earlier"]);
  assert.deepEqual(uncertain, []);
});

test("window previews prefer saved names and useful tab labels over browser pages", async () => {
  const reference = session(
    "new",
    2,
    [
      urls(0, 1),
      urls(1, 2),
      ["about:blank", chromiumPlaceholder("https://example.test/")],
      ["about:blank"]
    ],
    { windowsInfo: { "new-window-0": { title: "Work" }, "new-window-1": { title: " " } } }
  );
  const [named, untitled, withBlankTab] = Object.values(reference.windows);
  Object.values(named)[0].active = true;
  Object.assign(Object.values(untitled)[1], { active: true, title: "Active tab" });
  const [blank, withoutTitle] = Object.values(withBlankTab);
  blank.active = true;
  withoutTitle.title = "";

  const result = await search(reference, []);
  assert.deepEqual(
    result.reference.windows.map(window => window.labels),
    [
      ["Work", "https://a.example.test/0"],
      ["Active tab", "https://a.example.test/1"],
      ["https://example.test/"],
      ["about:blank"]
    ]
  );
});

test("follows intermediate versions through growth, shrinkage and interleaved histories", async () => {
  const a0 = session("A0", 1, [urls(0, 100)]);
  const b0 = session("B0", 2, [urls(0, 150, "b")]);
  const a1 = session("A1", 3, [urls(20, 280)]);
  const b1 = session("B1", 4, [urls(0, 160, "b")]);
  const a2 = session("A2", 5, [[...urls(100, 150), ...urls(300, 20)]]);
  const a3 = session("A3", 6, [[...urls(100, 30), ...urls(0, 160, "c")]]);
  const { entries, pairsCompared, uncertain } = await search(a2, [b1, a1, b0, a0]);
  assert.deepEqual(
    entries.map(({ session, evidence }) => [session.id, evidence.sharedDistinct]),
    [
      ["A1", 150],
      ["A0", 80]
    ]
  );
  assert.equal(pairsCompared, 4);
  assert.deepEqual(uncertain, []);
  assert.deepEqual((await search(a2, [a0])).entries, []);
  assert.deepEqual((await search(a3, [a2])).entries, []);
});

test("does not promote a whole window included in a broader unrelated capture", async () => {
  const old = session("single", 2, [urls(0, 100)]);
  const current = session("global", 3, [urls(0, 80, "other"), urls(0, 100).reverse()]);
  const nextCandidate = session("older", 1, [urls(0, 30)]);
  const { entries, uncertain, pairsCompared } = await search(current, [old, nextCandidate]);
  assert.deepEqual(entries, []);
  assert.equal(uncertain[0].session.id, "single");
  assert.equal(uncertain[0].reason, "inclusion");
  assert.equal(uncertain[0].evidence.exactWindows, 1);
  assert.equal(pairsCompared, 2);

  const otherGlobal = session("other global", 2, [urls(0, 100), urls(0, 250, "unrelated")]);
  const result = await search(current, [otherGlobal]);
  assert.deepEqual(result.entries, []);
  assert.equal(result.uncertain[0].reason, "inclusion");
});

test("keeps a marginal save separate and accepts an older exact match", async () => {
  const current = session("current", 3, [urls(0, 40)]);
  const marginal = session("marginal", 2, [[...urls(0, 12), ...urls(0, 8, "other")]]);
  const exact = session("exact", 1, [urls(0, 40)]);
  const { entries, uncertain } = await search(current, [marginal, exact]);
  assert.deepEqual(entries.map(({ session }) => session.id), ["exact"]);
  assert.equal(uncertain[0].reason, "weakOverlap");
  assert.equal(uncertain[0].session.id, "marginal");
  assert.equal(uncertain[0].newerId, "current");
});

test("continues past tiny partial saves and links the next large version", async () => {
  const current = session("current", 5, [urls(0, 1000), urls(1000, 903)]);
  const subset = session("subset", 4, [urls(0, 12), urls(1000, 10)]);
  const previous = session("previous", 3, [urls(0, 1000), urls(1000, 854)]);
  const earlier = session("earlier", 2, [urls(0, 1000), urls(1000, 535)]);
  const { entries, uncertain, pairsCompared } = await search(current, [
    subset,
    previous,
    earlier
  ]);

  assert.deepEqual(entries.map(({ session }) => session.id), ["previous", "earlier"]);
  assert.deepEqual(uncertain.map(({ session, newerId }) => [session.id, newerId]), [
    ["subset", "current"]
  ]);
  assert.equal(pairsCompared, 3);

  const unrelated = session("other", 1, [urls(0, 1900, "other")]);
  const fallback = await search(current, [subset, unrelated]);
  assert.deepEqual(fallback.entries, []);
  assert.equal(fallback.uncertain[0].session.id, subset.id);
  assert.equal(fallback.pairsCompared, 2);
});

test("keeps multiple kinds of doubtful saves without breaking the chain", async () => {
  const current = session("current", 4, [urls(0, 22), urls(22, 400)]);
  const subset = session("subset", 3, [urls(0, 22)]);
  const uncertain = session("uncertain", 2, [urls(0, 22), urls(0, 48, "other")]);
  const older = session("older", 1, [urls(0, 22), urls(22, 400)]);
  const result = await search(current, [subset, uncertain, older]);
  assert.deepEqual(result.entries.map(({ session }) => session.id), ["older"]);
  assert.deepEqual(
    result.uncertain.map(({ session, reason, newerId }) => [session.id, reason, newerId]),
    [
      [subset.id, "partial", current.id],
      [uncertain.id, "inclusion", current.id]
    ]
  );
  assert.equal(result.pairsCompared, 3);
});

test("consecutive partial restores do not displace the last full version", async () => {
  const versions = [1000, 900, 800, 200, 100, 700, 600].map((count, i) => {
    const start = i === 3 ? 400 : i === 4 ? 550 : 0;
    return session(`A${5 - i}`, 7 - i, [urls(start, count)]);
  });
  const [reference, ...candidates] = versions;
  const { entries, uncertain } = await search(reference, candidates);
  assert.deepEqual(entries.map(({ session }) => session.id), ["A4", "A3", "A0", "A-1"]);
  assert.deepEqual(
    uncertain.map(({ session, newerId }) => [session.id, newerId]),
    [
      ["A2", "A3"],
      ["A1", "A3"]
    ]
  );
  assert.equal(entries[2].evidence.sharedDistinct, 700);
});

test("window splits, new browser IDs, old dates and placeholder URLs do not hide continuity", async () => {
  const old = session("old", 1, [urls(0, 40)]);
  const date = 190 * 24 * 60 * 60 * 1000;
  const current = session("current", date, [
    urls(0, 20).reverse(),
    urls(20, 20).map(chromiumPlaceholder)
  ]);
  const temp = session("temp", date - 1, [urls(0, 40)], { tag: ["temp"] });
  const sameDate = session("sameDate", date, [urls(0, 40)]);
  const { entries, pairsCompared } = await search(current, [sameDate, temp, old]);
  assert.deepEqual(
    entries.map(({ session }) => session.id),
    ["old"]
  );
  assert.equal(entries[0].evidence.exactWindows, 0);
  assert.equal(entries[0].evidence.sharedInOlderWindow, 40);
  assert.equal(entries[0].evidence.sharedInNewerWindow, 20);
  assert.equal(pairsCompared, 1);
});

test("links identical windows across plain saves and deferred tabs from Chrome and Firefox", async () => {
  const page = "https://example.test/read?key=a%20b&filter=yes#section";
  const windows = [[page, ...urls(0, 5)], urls(5, 6)];
  const plain = session("plain", 1, windows);
  const chrome = session("chrome", 2, windows.map(tabs => tabs.map(chromiumPlaceholder)));
  const firefox = session("firefox", 3, windows.map(tabs => tabs.map(firefoxPlaceholder)));

  const { entries, uncertain, reference } = await search(firefox, [chrome, plain]);
  assert.deepEqual(entries.map(({ session }) => session.id), ["chrome", "plain"]);
  assert.deepEqual(entries.map(({ evidence }) => evidence.exactWindows), [2, 2]);
  assert.equal(reference.windows[0].tabs[0].url, page);
  assert.deepEqual(uncertain, []);
});

test("does not interpret ordinary pages or malformed placeholders as original URLs", async () => {
  const placeholder = chromiumPlaceholder("https://example.test/");
  const otherUrls = [
    placeholder.replace("chrome-extension://", "https://"),
    placeholder.replace("/replaced/index.html", "/other/index.html"),
    placeholder.replace("state=redirect", "state=other"),
    placeholder.replace(/&url=.*/, ""),
    placeholder.replace(/url=.*/, "url=%ZZ"),
    placeholder.replace(/url=.*/, "url=relative")
  ];
  const { reference } = await search(session("reference", 1, [otherUrls]), []);
  assert.deepEqual(reference.windows[0].tabs.map(tab => tab.url), otherUrls);
});

test("matches an intact window only once and marks the extra copies in the other window", async () => {
  const core = urls(0, 20);
  const carry = urls(20, 5);
  const extra = urls(25, 15);
  const old = session("old", 1, [core, core, carry]);
  const current = session("new", 2, [core.slice().reverse(), [...carry, ...extra]]);
  const { entries } = await search(current, [old]);
  assert.equal(entries[0].evidence.exactWindows, 1);
  assert.equal(entries[0].evidence.sharedDistinct, 25);
  assert.equal(entries[0].evidence.sharedOccurrences, 25);
  assert.equal(entries[0].session.distinctUrls, 25);
  assert.equal(entries[0].session.tabsNumber, 45);
  assert.deepEqual(
    entries[0].session.windows.map(({ tabs }) => tabs.filter(tab => tab.missing).length),
    [0, 20, 0]
  );
});

test("repeated URLs and built-in tabs do not manufacture a strong link", async () => {
  const repeated = Array(450).fill("https://common.example.test/");
  const tabs = [...repeated, "about:blank", "chrome://newtab/", "about:newtab"];
  const old = session("old", 1, [tabs]);
  const current = session("new", 2, [tabs]);
  const { entries, uncertain } = await search(current, [old]);
  assert.deepEqual(entries, []);
  assert.deepEqual(uncertain, []);
});

test("checks actual URL counts when windows have matching fingerprints", async () => {
  const shared = urls(0, 5);
  const collision = session("collision", 2, [[...shared, "https://a.example.test/Aa"]]);
  const exact = session("exact", 1, [[...shared, "https://a.example.test/BB"]]);
  const current = session("new", 3, [[...shared, "https://a.example.test/BB"]]);
  const { entries } = await search(current, [collision, exact]);
  assert.deepEqual(
    entries.map(({ session }) => session.id),
    ["exact"]
  );
  assert.equal(entries[0].evidence.exactWindows, 1);
});
