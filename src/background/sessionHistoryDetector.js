const isInformative = url =>
  !/^(?:about:|chrome(?:-extension)?:\/\/|edge:\/\/|moz-extension:\/\/)/i.test(url);

// Imported and synced snapshots can hold placeholders from another installation.
// Resolve them for comparison only; never use their embedded URL to navigate here.
function originalUrl(url) {
  const match = /^(?:chrome|moz)-extension:\/\/[^/?#]+\/replaced\/(?:index|replaced)\.html\?([^#]*)/.exec(url);
  if (!match) return url;
  const query = match[1];
  if (!/(?:^|&)state=(?:redirect|open_faild)(?:&|$)/.test(query)) return url;
  const target = /(?:^|&)url=([^&]+)/.exec(query);
  if (!target) return url;
  try {
    const decoded = decodeURIComponent(target[1]);
    return /^[a-z][a-z0-9+.-]*:/i.test(decoded) ? decoded : url;
  } catch {
    return url;
  }
}

function addCount(counts, url, amount = 1) {
  counts.set(url, (counts.get(url) || 0) + amount);
}

function profile(session) {
  const counts = new Map();
  const windows = [];
  let tabsNumber = 0;
  let informative = 0;

  for (const [id, window] of Object.entries(session.windows || {})) {
    const tabs = [];
    const windowCounts = new Map();
    let complete = true;
    let activeTab;
    for (const tab of Object.values(window)) {
      const url = typeof tab.url === "string" ? originalUrl(tab.url) : "";
      const savedTab = { title: tab.title, url, index: tab.index };
      tabs.push(savedTab);
      if (tab.active) activeTab = savedTab;
      if (!url) {
        complete = false;
        continue;
      }
      if (!counts.has(url) && isInformative(url)) informative++;
      addCount(counts, url);
      addCount(windowCounts, url);
    }
    tabsNumber += tabs.length;
    windows.push({ id, tabs, activeTab, counts: windowCounts, complete });
  }

  return { session, windows, counts, tabsNumber, informative };
}

function fingerprint(window) {
  if (window.fingerprint !== undefined) return window.fingerprint;
  // Commutative preliminary signature. A match always gets an exact count comparison.
  let sum = 0;
  for (const [url, count] of window.counts) {
    let hash = 0;
    for (let i = 0; i < url.length; i++) hash = (Math.imul(hash, 31) + url.charCodeAt(i)) | 0;
    sum = (sum + Math.imul(hash, count)) | 0;
  }
  window.fingerprint = sum;
  return sum;
}

function sameContents(a, b) {
  if (a.counts.size !== b.counts.size) return false;
  for (const [url, count] of a.counts) {
    if (b.counts.get(url) !== count) return false;
  }
  return true;
}

function matchWindows(older, newer) {
  const bySize = new Map();
  for (const window of newer.windows) {
    const size = window.tabs.length;
    if (!size || !window.complete) continue;
    if (!bySize.has(size)) bySize.set(size, { windows: [] });
    bySize.get(size).windows.push(window);
  }

  const matches = new Set();
  const matchedUrls = new Set();
  let matchedInformative = 0;
  for (const window of older.windows) {
    const bucket = bySize.get(window.tabs.length);
    if (!window.complete || !bucket) continue;
    if (!bucket.signatures) {
      bucket.signatures = new Map();
      for (const peer of bucket.windows) {
        const signature = fingerprint(peer);
        if (!bucket.signatures.has(signature)) bucket.signatures.set(signature, []);
        bucket.signatures.get(signature).push(peer);
      }
    }
    const peers = bucket.signatures.get(fingerprint(window));
    const match = peers?.findIndex(peer => sameContents(window, peer));
    if (match === undefined || match === -1) continue;
    // Each newer window can support at most one older window.
    peers[match] = peers[peers.length - 1];
    peers.pop();
    matches.add(window);
    for (const url of window.counts.keys()) {
      if (!matchedUrls.has(url) && isInformative(url)) matchedInformative++;
      matchedUrls.add(url);
    }
  }
  return { matches, matchedDistinct: matchedUrls.size, matchedInformative };
}

function mostSharedInOneWindow(windows, otherCounts) {
  let max = 0;
  for (const window of windows) {
    let shared = 0;
    for (const url of window.counts.keys()) {
      if (otherCounts.has(url)) shared++;
    }
    if (shared > max) max = shared;
  }
  return max;
}

function compare(older, newer) {
  let sharedDistinct = 0;
  let sharedOccurrences = 0;
  let informative = 0;
  const smaller = older.counts.size < newer.counts.size ? older.counts : newer.counts;
  const larger = smaller === older.counts ? newer.counts : older.counts;
  for (const [url, count] of smaller) {
    const other = larger.get(url);
    if (!other) continue;
    sharedDistinct++;
    sharedOccurrences += Math.min(count, other);
    if (isInformative(url)) informative++;
  }
  if (informative < 3) return {};

  const { matches, matchedDistinct, matchedInformative } = matchWindows(older, newer);
  const smallerCoverage = informative / Math.min(older.informative, newer.informative);
  const largerCoverage = informative / Math.max(older.informative, newer.informative);
  const evidence = {
    sharedDistinct,
    sharedOccurrences,
    exactWindows: matches.size
  };
  const result = { evidence, matches };

  // Shared content isolated in otherwise unrelated windows is not itself continuity.
  const largerWindowCount = Math.max(older.windows.length, newer.windows.length);
  const isolatedWindows =
    matches.size < largerWindowCount &&
    (matches.size === 1 || matches.size === Math.min(older.windows.length, newer.windows.length));
  if (isolatedWindows && matchedDistinct === sharedDistinct && largerCoverage <= 0.75) {
    result.reason = "inclusion";
  } else if (
    // A large retained core stands on its own. Smaller cores need coverage or intact structure.
    informative >= 80 ||
    (informative >= 15 && smallerCoverage >= 0.65 && largerCoverage >= 0.35) ||
    (informative >= 5 &&
      matches.size > 0 &&
      smallerCoverage >= 0.7 &&
      largerCoverage >= 0.6 &&
      matchedInformative >= 5) ||
    (matches.size === older.windows.length && matches.size === newer.windows.length)
  ) {
    result.clear = true;
  } else if (
    informative >= 8 &&
    smallerCoverage >= 0.5 &&
    (largerCoverage >= 0.25 || informative >= 20)
  ) {
    result.reason = "weakOverlap";
  }

  if (result.clear || result.reason) {
    evidence.sharedInOlderWindow = mostSharedInOneWindow(older.windows, newer.counts);
    evidence.sharedInNewerWindow = mostSharedInOneWindow(newer.windows, older.counts);
  }
  return result;
}

function windowLabels(title, activeTab, tabs) {
  const name = typeof title === "string" && title.trim();
  const labels = name ? [name] : [];
  const tabLabel = tab => (typeof tab.title === "string" && tab.title.trim()) || tab.url;
  if (!name && activeTab && isInformative(activeTab.url)) {
    const activeLabel = tabLabel(activeTab);
    if (activeLabel) labels.push(activeLabel);
  }
  let internalLabel;
  for (const tab of tabs) {
    const label = tabLabel(tab);
    if (!label) continue;
    if (!isInformative(tab.url)) {
      internalLabel ||= label;
      continue;
    }
    if (!labels.includes(label)) labels.push(label);
    if (labels.length === 3) break;
  }
  if (!labels.length && internalLabel) labels.push(internalLabel);
  return labels;
}

function summarize(profile, newer, matches) {
  const { session, windows, tabsNumber } = profile;
  const remaining = newer && new Map(newer.counts);
  const details = new Map();
  const addWindow = window => {
    const tabs = window.tabs.slice().sort((a, b) => a.index - b.index);
    details.set(window, {
      labels: windowLabels(session.windowsInfo?.[window.id]?.title, window.activeTab, tabs),
      tabs: tabs.map(({ title, url }) => {
        const count = remaining?.get(url);
        if (count) remaining.set(url, count - 1);
        return { title, url, missing: Boolean(remaining && url && !count) };
      })
    });
  };
  // When duplicates span windows, consume intact windows first so they stay intact in the review.
  if (matches) for (const window of matches) addWindow(window);
  for (const window of windows) if (!matches?.has(window)) addWindow(window);
  return {
    id: session.id,
    name: session.name,
    date: session.date,
    tag: session.tag || [],
    sessionStartTime: session.sessionStartTime,
    windowsNumber: windows.length,
    tabsNumber,
    distinctUrls: profile.counts.size,
    windows: windows.map(window => details.get(window))
  };
}

export function createHistorySearch(reference) {
  let current = profile(reference);
  const referenceSummary = summarize(current);
  const reviewedRecords = new Map([[reference.id, reference]]);
  const entries = [];
  let ambiguity = null;
  let partial;
  let pairsCompared = 0;

  function reportAmbiguity(older, evidence, reason, deferred = false) {
    reviewedRecords.set(older.session.id, older.session);
    return { session: summarize(older), evidence, reason, deferred };
  }

  return {
    consider(candidate) {
      if (
        ambiguity ||
        !(candidate.date < current.session.date) ||
        candidate.tag?.includes("temp") ||
        reviewedRecords.has(candidate.id)
      )
        return;
      const older = profile(candidate);
      pairsCompared++;
      const { clear, reason, evidence, matches } = compare(older, current);
      if (clear) {
        entries.push({ session: summarize(older, current, matches), evidence });
        reviewedRecords.set(candidate.id, candidate);
        current = older;
        partial = undefined;
      } else if (reason) {
        // A small slice of a much larger save can share most of its own tabs
        // without explaining the larger session. Don't let it hide older links.
        if (older.informative < 80 && 10 * older.informative <= current.informative) {
          partial ??= { older, evidence, reason };
        } else {
          ambiguity = reportAmbiguity(older, evidence, reason);
          partial = undefined;
        }
      }
    },
    finish() {
      const unresolved =
        partial && reportAmbiguity(partial.older, partial.evidence, partial.reason, true);
      return {
        reference: referenceSummary,
        entries,
        ambiguity: ambiguity ?? unresolved ?? null,
        pairsCompared,
        reviewedRecords
      };
    },
    get stopped() {
      return ambiguity !== null;
    }
  };
}
