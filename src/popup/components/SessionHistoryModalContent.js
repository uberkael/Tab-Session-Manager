import React, { useState } from "react";
import browser from "webextension-polyfill";
import moment from "moment";
import { getSettings } from "src/settings/settings";
import { generateTagLabel } from "../actions/generateTagLabel";
import generateWindowsInfo from "../actions/generateWindowsInfo";
import "../styles/SessionHistoryModalContent.scss";

const message = (key, substitutions) => browser.i18n.getMessage(key, substitutions);
const formatDate = date => moment(date).format(getSettings("dateFormat"));
const sessionName = ({ name }) =>
  typeof name === "string" && name.trim() ? name : message("sessionHistoryUnnamedLabel");
const sessionIdentity = session => `${sessionName(session)} · ${formatDate(session.date)}`;

const SavedWindow = React.memo(function SavedWindow({ window: { labels, tabs }, index }) {
  const [expanded, setExpanded] = useState(false);
  const windowLabel = `${message("windowLabel")} ${index + 1}`;
  const [heading, ...preview] = labels;

  return (
    <li>
      <button
        type="button"
        className="historyWindowButton"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span className="historyWindowSummary">
          <strong>{heading || windowLabel}</strong>
          <span className="historyMetadata">
            {heading && `${windowLabel} · `}
            {`${tabs.length} ${message(tabs.length === 1 ? "tabLabel" : "tabsLabel")}`}
          </span>
          {preview.map(label => (
            <span className="historyMetadata" key={label}>
              {label}
            </span>
          ))}
        </span>
      </button>
      {expanded && (
        <ul className="historyTabs">
          {tabs.map(({ title, url, missing }, tabIndex) => (
            <li key={tabIndex}>
              {title && <div>{title}</div>}
              <div className="historyUrl">{url}</div>
              {missing && (
                <span className="historyMissingTab">
                  {message("sessionHistoryMissingTabLabel")}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
});

const SavedSession = React.memo(function SavedSession({ session }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div>
      <strong>{sessionName(session)}</strong>
      <div className="historyMetadata">
        {formatDate(session.date)} ·{" "}
        {generateWindowsInfo(session.windowsNumber, session.tabsNumber)}
      </div>
      {session.tag.length > 0 && (
        <div className="historyMetadata">{session.tag.map(generateTagLabel).join(", ")}</div>
      )}
      {Number.isFinite(session.sessionStartTime) && (
        <div className="historyMetadata">
          {message("sessionHistoryStartTimeLabel", [formatDate(session.sessionStartTime)])}
        </div>
      )}
      {session.windows.length > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`${message("sessionHistoryInspectLabel")}: ${sessionIdentity(session)}`}
          onClick={() => setExpanded(!expanded)}
        >
          {message("sessionHistoryInspectLabel")}
        </button>
      )}
      {expanded && (
        <ul className="historyWindows">
          {session.windows.map((window, index) => (
            <SavedWindow key={index} window={window} index={index} />
          ))}
        </ul>
      )}
    </div>
  );
});

function LinkEvidence({ evidence, newer }) {
  return (
    <p className="historyEvidence">
      {message("sessionHistoryComparedWithLabel", [sessionIdentity(newer)])}
      <br />
      {message("sessionHistoryEvidenceLabel", [
        String(evidence.sharedDistinct),
        String(evidence.sharedOccurrences),
        String(evidence.exactWindows)
      ])}
      <br />
      {message("sessionHistoryWindowOverlapLabel", [
        String(evidence.sharedInOlderWindow),
        String(evidence.sharedInNewerWindow)
      ])}
    </p>
  );
}

function VersionList({ sessions, uncertainId }) {
  return (
    <ul className="historyVersionList">
      {sessions.map(session => (
        <li key={session.id}>
          {sessionIdentity(session)}
          {session.id === uncertainId && ` · ${message("sessionHistoryUncertainLabel")}`}
        </li>
      ))}
    </ul>
  );
}

export function SessionHistoryInspection({ review, retry }) {
  const card = review.cards.get(review.focusedId);
  const statusLabel = {
    loading: "sessionHistoryLoadingLabel",
    unavailable: "sessionHistoryUnavailableLabel",
    failed: "sessionHistorySearchFailedLabel",
    unknown: "sessionHistoryDeleteUnknownLabel"
  }[review.status];

  return (
    <div className="sessionHistoryContent historyInspection scrollbar">
      <h3>{message("sessionHistoryEarlierLabel")}</h3>
      {review.stale && (
        <p className="historyNotice" role="status">
          {message("sessionHistoryStaleLabel")}
        </p>
      )}
      {statusLabel && <p role="status">{message(statusLabel)}</p>}
      {(review.status === "failed" || review.status === "unknown") && (
        <button type="button" onClick={retry}>
          {message("sessionHistoryRetryLabel")}
        </button>
      )}
      {review.status === "ready" && card?.session && (
        <>
          {review.linkedCount === 0 && <p>{message("sessionHistoryEmptyLabel")}</p>}
          <section className="historySnapshot" data-history-role={card.role}>
            <h3>
              {message(
                {
                  reference: "sessionHistoryReferenceLabel",
                  earlier: "sessionHistoryEarlierLabel",
                  uncertain: card.deferred
                    ? "sessionHistoryUncertainLabel"
                    : "sessionHistoryAmbiguityLabel"
                }[card.role]
              )}
            </h3>
            {card.reason && (
              <p>
                {message(
                  card.reason === "inclusion"
                    ? "sessionHistoryInclusionLabel"
                    : "sessionHistoryWeakOverlapLabel"
                )}
              </p>
            )}
            <SavedSession key={card.session.id} session={card.session} />
            {card.evidence && <LinkEvidence evidence={card.evidence} newer={card.newer} />}
          </section>
        </>
      )}
    </div>
  );
}

export default function SessionHistoryModalContent({ sessions, uncertainId, confirm, close, result }) {
  const busy = result?.status === "pending";
  const deleted = result?.status === "deleted";
  const failed = result?.status === "failed";
  const affected = deleted
    ? sessions.filter(session => result.deleted.includes(session.id))
    : sessions;
  const syncFailed =
    deleted && result.syncFailed?.length
      ? affected.filter(session => result.syncFailed.includes(session.id))
      : null;

  return (
    <div className="sessionHistoryContent">
      {busy ? (
        <p role="status" tabIndex={-1} ref={node => node?.focus()}>
          {message("sessionHistoryDeletingLabel")}
        </p>
      ) : (
        <>
          <p role="status">
            {message(
              deleted
                ? "sessionHistoryDeletedLabel"
                : failed
                  ? "sessionHistoryDeleteFailedLabel"
                  : "sessionHistoryDeleteCountLabel",
              [String(affected.length)]
            )}
          </p>
          {!failed && <VersionList sessions={affected} uncertainId={uncertainId} />}
          {!result && getSettings("signedInEmail") && <p>{message("sessionHistorySyncLabel")}</p>}
          {syncFailed && (
            <div className="historyNotice">
              <p>{message("sessionHistorySyncFailedLabel", [String(syncFailed.length)])}</p>
              <VersionList sessions={syncFailed} />
            </div>
          )}
          <div className="historyActions">
            <button type="button" onClick={close} autoFocus={Boolean(result)}>
              {message(deleted ? "closeLabel" : "sessionHistoryBackLabel")}
            </button>
            {!result && (
              <button type="button" className="historyDelete" onClick={confirm}>
                {message("remove")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
