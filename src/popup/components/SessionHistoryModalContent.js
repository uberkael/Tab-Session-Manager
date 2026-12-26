import React from "react";
import browser from "webextension-polyfill";
import moment from "moment";
import { getSettings } from "src/settings/settings";
import { generateTagLabel } from "../actions/generateTagLabel";
import generateWindowsInfo from "../actions/generateWindowsInfo";
import DetailsContainer from "./DetailsContainer";
import "../styles/SessionHistoryModalContent.scss";

const message = (key, substitutions) => browser.i18n.getMessage(key, substitutions);
const formatDate = date => moment(date).format(getSettings("dateFormat"));
const sessionName = ({ name }) =>
  typeof name === "string" && name.trim() ? name : message("sessionHistoryUnnamedLabel");
const sessionIdentity = session => `${sessionName(session)} · ${formatDate(session.date)}`;

function SavedSessionMetadata({ session }) {
  return (
    <>
      <h2 className="historySessionName">{sessionName(session)}</h2>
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
    </>
  );
}

function MetricFraction({ label, matched, total }) {
  return (
    <div>
      <dt>{message(label)}</dt>
      <dd>
        <span className="historyFraction" role="math" aria-label={`${matched}/${total}`}>
          <span aria-hidden="true">{matched}</span>
          <span aria-hidden="true">{total}</span>
        </span>
      </dd>
    </div>
  );
}

function LinkEvidence({ evidence, session, newer }) {
  return (
    <div className="historyEvidence">
      <p className="historyMetadata">
        {message("sessionHistoryComparedWithLabel", [sessionIdentity(newer)])}
      </p>
      <p className="historyMetadata">{message("sessionHistoryRatioHintLabel")}</p>
      <dl className="historyMetrics">
        <MetricFraction
          label="tabsLabel"
          matched={evidence.sharedOccurrences}
          total={session.tabsNumber}
        />
        <MetricFraction
          label="sessionHistoryIdenticalWindowsLabel"
          matched={evidence.exactWindows}
          total={session.windowsNumber}
        />
        <MetricFraction
          label="sessionHistoryDistinctUrlsLabel"
          matched={evidence.sharedDistinct}
          total={session.distinctUrls}
        />
      </dl>
      <p className="historyMetadata">
        {message("sessionHistoryWindowOverlapLabel", [
          String(evidence.sharedInOlderWindow),
          String(evidence.sharedInNewerWindow)
        ])}
      </p>
    </div>
  );
}

function VersionList({ sessions, uncertainIds }) {
  return (
    <ul className="historyVersionList">
      {sessions.map(session => (
        <li key={session.id}>
          {sessionIdentity(session)}
          {uncertainIds?.has(session.id) && ` · ${message("sessionHistoryUncertainLabel")}`}
        </li>
      ))}
    </ul>
  );
}

export function SessionHistoryInspection({ review, retry, restart }) {
  const card = review.cards.get(review.focusedId);
  const statusLabel = {
    loading: "sessionHistoryLoadingLabel",
    unavailable: "sessionHistoryUnavailableLabel",
    failed: "sessionHistorySearchFailedLabel",
    unknown: "sessionHistoryDeleteUnknownLabel"
  }[review.status];

  return (
    <div key={review.focusedId} className="sessionHistoryContent historyInspection scrollbar">
      {statusLabel && <h3>{message("sessionHistoryEarlierLabel")}</h3>}
      {review.stale && (
        <p className="historyNotice" role="status">
          {message("sessionHistoryStaleLabel")}
        </p>
      )}
      {statusLabel && <p role="status">{message(statusLabel)}</p>}
      {(review.status === "failed" || review.status === "unknown") && (
        <button type="button" className="historyRetry" onClick={retry}>
          {message("sessionHistoryRetryLabel")}
        </button>
      )}
      {review.status === "ready" && card?.session && (
        <>
          {review.linkedCount === 0 && <p>{message("sessionHistoryEmptyLabel")}</p>}
          <section className="historySnapshot" data-history-role={card.role}>
            <div className="historyKind">
              {message(
                {
                  reference: "sessionHistoryReferenceLabel",
                  earlier: "sessionHistoryEarlierLabel",
                  uncertain: "sessionHistoryUncertainLabel"
                }[card.role]
              )}
            </div>
            <SavedSessionMetadata session={card.session} />
            {card.reason && (
              <p>
                {message(
                  {
                    partial: "sessionHistoryPartialLabel",
                    inclusion: "sessionHistoryInclusionLabel",
                    weakOverlap: "sessionHistoryWeakOverlapLabel"
                  }[card.reason]
                )}
              </p>
            )}
            {card.evidence && (
              <LinkEvidence evidence={card.evidence} session={card.session} newer={card.newer} />
            )}
            {card.canRestart && (
              <button type="button" className="historyRetry" onClick={() => restart(card.session.id)}>
                {message("sessionHistoryRestartFromVersionLabel")}
              </button>
            )}
          </section>
          {card.session.windows.length > 0 && (
            <>
              <h3 className="historyWindowsTitle">{message("sessionHistorySavedWindowsLabel")}</h3>
              <DetailsContainer session={card.session} readOnly />
            </>
          )}
        </>
      )}
    </div>
  );
}

export default function SessionHistoryModalContent({ sessions, uncertainIds, confirm, close, result }) {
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
          {!failed && <VersionList sessions={affected} uncertainIds={uncertainIds} />}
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
