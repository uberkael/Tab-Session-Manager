import React from "react";
import browser from "webextension-polyfill";
import moment from "moment";
import { getSettings } from "src/settings/settings";
import generateWindowsInfo from "../actions/generateWindowsInfo";
import "../styles/SessionFilters.scss";

const message = (key, substitutions) => browser.i18n.getMessage(key, substitutions);
const formatDate = date => moment(date).format(getSettings("dateFormat"));

function sessionName({ name }) {
  return typeof name === "string" && name.trim() ? name : "_";
}

export default function SessionFiltersConfirm({ sessions, result, confirm, close }) {
  const busy = result?.status === "pending";
  const deleted = result?.status === "deleted";
  const errorLabel = {
    failed: "failedDeleteSessionsLabel",
    stale: "sessionFiltersStaleLabel",
    unknown: "failedDeleteSessionsLabel"
  }[result?.status];
  const affected = deleted
    ? sessions.filter(session => result.deleted.includes(session.id))
    : sessions;
  const syncFailed =
    deleted && result.syncFailed?.length
      ? affected.filter(session => result.syncFailed.includes(session.id))
      : null;

  return (
    <div className="sessionFiltersConfirm">
      {busy ? (
        <p role="status" tabIndex={-1} ref={node => node?.focus()}>
          {message("sessionFiltersDeletingLabel")}
        </p>
      ) : (
        <>
          <p role="status">
            {message(errorLabel || (deleted ? "sessionFiltersDeletedLabel" : "filteredDeleteCountLabel"), [
              String(affected.length)
            ])}
          </p>
          {!errorLabel && (
            <ul className="filteredSessionList scrollbar">
              {affected.map(session => (
                <li key={session.id}>
                  {sessionName(session)} · {formatDate(session.date)} ·{" "}
                  {generateWindowsInfo(session.windowsNumber, session.tabsNumber)}
                </li>
              ))}
            </ul>
          )}
          {syncFailed && (
            <div className="filterNotice">
              <p>{message("sessionFiltersSyncFailedLabel", [String(syncFailed.length)])}</p>
              <ul className="filteredSessionList">
                {syncFailed.map(session => (
                  <li key={session.id}>{sessionName(session)}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="filterActions">
            <button type="button" onClick={close} autoFocus={Boolean(result)}>
              {message("closeLabel")}
            </button>
            {!result && (
              <button type="button" className="filterDelete" onClick={confirm}>
                {message("remove")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
