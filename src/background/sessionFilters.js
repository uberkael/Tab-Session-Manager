import log from "loglevel";
import Sessions from "./sessions";
import { notifySessionRemoved } from "./save";
import { recordChange } from "./undo";
import { matchesSessionFilters, validSessionFilters } from "../common/sessionFilters";

const logDir = "background/sessionFilters";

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
        record &&
        Number.isFinite(record.date) &&
        !record.tag?.includes("temp") &&
        matchesSessionFilters(record, filters) &&
        record.windowsNumber === snapshot.windowsNumber &&
        record.tabsNumber === snapshot.tabsNumber &&
        record.lastEditedTime === snapshot.lastEditedTime &&
        record.date === snapshot.date &&
        record.name === snapshot.name &&
        JSON.stringify(record.tag) === JSON.stringify(snapshot.tag),
      null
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
