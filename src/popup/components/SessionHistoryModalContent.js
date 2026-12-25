import React, { Component, useState } from "react";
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
const revisionToken = ({ id, revision }) => ({ id, revision });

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

function VersionList({ sessions }) {
  return (
    <ul className="historyVersionList">
      {sessions.map(session => (
        <li key={session.id}>{sessionIdentity(session)}</li>
      ))}
    </ul>
  );
}

export default class SessionHistoryModalContent extends Component {
  state = { step: "loading" };
  heading = React.createRef();
  active = false;

  componentDidMount() {
    this.active = true;
    this.findHistory();
  }

  componentDidUpdate(_prevProps, prevState) {
    if (prevState.step !== this.state.step) this.heading.current.focus();
  }

  componentWillUnmount() {
    this.active = false;
  }

  findHistory = async (stale = false) => {
    if (this.state.history) this.props.onHistoryChange(null);
    this.setState({ step: "loading", history: null, selected: new Set(), stale });
    let history;
    try {
      history = await browser.runtime.sendMessage({
        message: "findSessionHistory",
        id: this.props.sessionId
      });
    } catch {
      if (this.active) this.setState({ step: "searchFailed" });
      return;
    }
    if (!this.active) return;
    this.props.onHistoryChange(history);
    if (!history) this.setState({ step: "searchFailed" });
    else this.setState({ step: history.reference ? "review" : "unavailable", history });
  };

  retrySearch = () => this.findHistory(this.state.stale);

  toggleSession = id => {
    this.setState(({ selected }) => {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { selected: next };
    });
  };

  showReview = () => this.setState({ step: "review" });
  showConfirmation = () => this.setState({ step: "confirm", stale: false });

  sessionsFor = ids => {
    const sessions = [];
    for (const { session } of this.state.history.entries) {
      if (ids.has(session.id)) sessions.push(session);
    }
    return sessions;
  };

  deleteSelected = async () => {
    const reference = revisionToken(this.state.history.reference);
    const selected = this.sessionsFor(this.state.selected).map(revisionToken);
    this.setState({ step: "deleting" });
    let result;
    try {
      result = await browser.runtime.sendMessage({
        message: "deleteSessionHistory",
        reference,
        selected
      });
    } catch {
      if (this.active) this.setState({ step: "deleteUnknown" });
      return;
    }
    if (!this.active) return;
    switch (result?.status) {
      case "stale":
        this.findHistory(true);
        break;
      case "deleted":
        this.setState({ step: "deleted", result });
        break;
      case "failed":
        this.setState({ step: "deleteFailed" });
        break;
      default:
        this.setState({ step: "deleteUnknown" });
    }
  };

  renderHeading = (label, substitutions) => (
    <h3 ref={this.heading} tabIndex={-1}>
      {message(label, substitutions)}
    </h3>
  );

  renderActions = (label = "closeLabel", onClick = this.props.closeModal, primary) => (
    <div className="historyActions">
      <button type="button" onClick={onClick}>
        {message(label)}
      </button>
      {primary}
    </div>
  );

  renderStatus = (label, actions) => (
    <>
      {this.renderHeading(label)}
      {actions}
    </>
  );

  renderReview() {
    const { history, selected } = this.state;
    const { reference, entries, ambiguity } = history;
    return (
      <>
        <section className="historySnapshot" data-history-role="reference">
          {this.renderHeading("sessionHistoryReferenceLabel")}
          <SavedSession session={reference} />
        </section>
        <section>
          <h3>{message("sessionHistoryEarlierLabel")}</h3>
          {entries.length === 0 ? (
            <p>{message("sessionHistoryEmptyLabel")}</p>
          ) : (
            <ol className="historyChain">
              {entries.map(({ session, evidence }, index) => (
                <li className="historySnapshot" data-history-role="earlier" key={session.id}>
                  <SavedSession session={session} />
                  <LinkEvidence
                    evidence={evidence}
                    newer={index ? entries[index - 1].session : reference}
                  />
                  <label className="historySelect">
                    <input
                      type="checkbox"
                      checked={selected.has(session.id)}
                      aria-label={`${message("sessionHistorySelectLabel")}: ${sessionIdentity(session)}`}
                      onChange={() => this.toggleSession(session.id)}
                    />
                    {message("sessionHistorySelectLabel")}
                  </label>
                </li>
              ))}
            </ol>
          )}
        </section>
        {ambiguity && (
          <section className="historySnapshot" data-history-role="uncertain">
            <h3>{message("sessionHistoryAmbiguityLabel")}</h3>
            <p>
              {message(
                ambiguity.reason === "inclusion"
                  ? "sessionHistoryInclusionLabel"
                  : "sessionHistoryWeakOverlapLabel"
              )}
            </p>
            <SavedSession session={ambiguity.session} />
            <LinkEvidence
              evidence={ambiguity.evidence}
              newer={entries.length ? entries[entries.length - 1].session : reference}
            />
          </section>
        )}
        {this.renderActions(
          "cancelLabel",
          this.props.closeModal,
          entries.length > 0 && (
            <button type="button" disabled={!selected.size} onClick={this.showConfirmation}>
              {message("sessionHistoryReviewDeletionLabel")}
            </button>
          )
        )}
      </>
    );
  }

  renderConfirmation() {
    const selected = this.sessionsFor(this.state.selected);
    return (
      <>
        {this.renderHeading("sessionHistoryConfirmLabel")}
        <p>{message("sessionHistoryDeleteCountLabel", [String(selected.length)])}</p>
        <VersionList sessions={selected} />
        {getSettings("signedInEmail") && <p>{message("sessionHistorySyncLabel")}</p>}
        {this.renderActions(
          "sessionHistoryBackLabel",
          this.showReview,
          <button type="button" className="historyDelete" onClick={this.deleteSelected}>
            {message("remove")}
          </button>
        )}
      </>
    );
  }

  renderResult() {
    const { result } = this.state;
    const sessions = this.sessionsFor(new Set(result.deleted));
    const syncFailed = result.syncFailed?.length
      ? this.sessionsFor(new Set(result.syncFailed))
      : null;
    return (
      <>
        {this.renderHeading("sessionHistoryDeletedLabel", [String(result.deleted.length)])}
        <VersionList sessions={sessions} />
        {syncFailed && (
          <div className="historyNotice">
            <p>{message("sessionHistorySyncFailedLabel", [String(syncFailed.length)])}</p>
            <VersionList sessions={syncFailed} />
          </div>
        )}
        {this.renderActions()}
      </>
    );
  }

  renderStep() {
    switch (this.state.step) {
      case "loading":
        return this.renderStatus("sessionHistoryLoadingLabel", this.renderActions("cancelLabel"));
      case "review":
        return this.renderReview();
      case "confirm":
        return this.renderConfirmation();
      case "deleting":
        return this.renderHeading("sessionHistoryDeletingLabel");
      case "deleted":
        return this.renderResult();
      case "unavailable":
        return this.renderStatus("sessionHistoryUnavailableLabel", this.renderActions());
      case "deleteFailed":
        return this.renderStatus(
          "sessionHistoryDeleteFailedLabel",
          this.renderActions("sessionHistoryBackLabel", this.showReview)
        );
      case "deleteUnknown":
      case "searchFailed":
        return this.renderStatus(
          this.state.step === "searchFailed"
            ? "sessionHistorySearchFailedLabel"
            : "sessionHistoryDeleteUnknownLabel",
          this.renderActions(
            "closeLabel",
            this.props.closeModal,
            <button type="button" onClick={this.retrySearch}>
              {message("sessionHistoryRetryLabel")}
            </button>
          )
        );
    }
  }

  render() {
    return (
      <div className="sessionHistoryModalContent">
        {this.state.stale && (
          <p className="historyNotice" role="status">
            {message("sessionHistoryStaleLabel")}
          </p>
        )}
        {this.renderStep()}
      </div>
    );
  }
}
