import log from "loglevel";
import Sessions from "./sessions";
import { createHistorySearch } from "./sessionHistoryDetector.js";
import { notifySessionRemoved } from "./save";
import { recordChange } from "./undo";
import { matchesSessionFilters, validSessionFilters } from "../common/sessionFilters";

const logDir = "background/sessionHistory";

// Session records are JSON-shaped, but structured cloning also preserves
// undefined properties and special numeric values. Distinguish those from
// their JSON equivalents when checking for changes.
function serialize(session) {
  return JSON.stringify(session, (_key, value) => {
    if (value === undefined) return "\0undefined";
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return `\0${value}`;
      if (Object.is(value, -0)) return "\0-0";
    }
    if (typeof value === "string" && value.startsWith("\0")) return `\0${value}`;
    return value;
  });
}

const encoder = new TextEncoder();
async function revisionOf(serialized) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(serialized));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function isEligible(session) {
  return session && Number.isFinite(session.date) && !session.tag?.includes("temp");
}

export async function findSessionHistory(id) {
  const started = performance.now();
  let recordsRead = 0;
  let search;
  await Sessions.visitHistory(
    id,
    reference => {
      if (reference) recordsRead++;
      if (!isEligible(reference)) return false;
      search = createHistorySearch(reference);
      return true;
    },
    candidate => {
      recordsRead++;
      search.consider(candidate);
      return !search.stopped;
    }
  );

  if (!search) {
    return {
      reference: null,
      entries: [],
      partials: [],
      ambiguity: null,
      metrics: { recordsRead, pairsCompared: 0, elapsedMs: performance.now() - started }
    };
  }

  const { reference, entries, partials, ambiguity, pairsCompared, reviewedRecords } = search.finish();
  const reviewed = [
    reference,
    ...entries.map(entry => entry.session),
    ...partials.map(entry => entry.session)
  ];
  if (ambiguity) reviewed.push(ambiguity.session);
  await Promise.all(
    reviewed.map(async session => {
      session.revision = await revisionOf(serialize(reviewedRecords.get(session.id)));
    })
  );
  return {
    reference,
    entries,
    partials,
    ambiguity,
    metrics: { recordsRead, pairsCompared, elapsedMs: performance.now() - started }
  };
}

function isRevisionToken(token) {
  return (
    typeof token?.id === "string" &&
    token.id !== "" &&
    typeof token.revision === "string" &&
    /^[0-9a-f]{64}$/.test(token.revision)
  );
}

export async function deleteSessionHistory(reference, selected) {
  const stale = { status: "stale", deleted: [] };
  if (!isRevisionToken(reference) || !Array.isArray(selected) || selected.length === 0) {
    return stale;
  }
  const ids = new Set([reference.id]);
  for (const token of selected) {
    if (!isRevisionToken(token) || ids.has(token.id)) return stale;
    ids.add(token.id);
  }

  let records;
  try {
    const before = await Sessions.readHistorySnapshots([...ids]);
    if (
      before.some(
        (record, index) => !isEligible(record) || (index > 0 && record.date >= before[0].date)
      )
    ) {
      return stale;
    }
    const tokens = [reference, ...selected];
    const snapshots = await Promise.all(
      before.map(async (record, index) => {
        const serialized = serialize(record);
        return (await revisionOf(serialized)) === tokens[index].revision
          ? { id: record.id, serialized }
          : null;
      })
    );
    if (snapshots.some(snapshot => !snapshot)) return stale;
    records = await Sessions.deleteSnapshots(
      snapshots,
      (record, snapshot) => serialize(record) === snapshot.serialized,
      reference.id
    );
  } catch (error) {
    log.error(logDir, "deleteSessionHistory()", error);
    return { status: "failed", deleted: [] };
  }
  return finishDeletion(records);
}

export async function deleteFilteredSessions(selected, filters) {
  const stale = { status: "stale", deleted: [] };
  if (!validSessionFilters(filters) || !Array.isArray(selected) || !selected.length)
    return stale;

  const ids = new Set();
  for (const session of selected) {
    if (typeof session?.id !== "string" || !session.id || ids.has(session.id)) return stale;
    ids.add(session.id);
  }

  try {
    const records = await Sessions.deleteSnapshots(
      selected,
      (record, snapshot) =>
        isEligible(record) &&
        matchesSessionFilters(record, filters) &&
        record.windowsNumber === snapshot.windowsNumber &&
        record.tabsNumber === snapshot.tabsNumber &&
        record.lastEditedTime === snapshot.lastEditedTime &&
        record.date === snapshot.date &&
        record.name === snapshot.name &&
        JSON.stringify(record.tag) === JSON.stringify(snapshot.tag)
    );
    return finishDeletion(records);
  } catch (error) {
    log.error(logDir, "deleteFilteredSessions()", error);
    return { status: "failed", deleted: [] };
  }
}

async function finishDeletion(records) {
  if (!records) return { status: "stale", deleted: [] };

  const deleted = [];
  const syncFailed = [];
  for (const record of records) {
    deleted.push(record.id);
    try {
      await notifySessionRemoved(record.id);
    } catch (error) {
      syncFailed.push(record.id);
      log.error(logDir, "notifySessionRemoved()", error);
    }
    try {
      await recordChange(record, null);
    } catch (error) {
      log.error(logDir, "recordChange()", error);
    }
  }
  return { status: "deleted", deleted, ...(syncFailed.length ? { syncFailed } : {}) };
}
