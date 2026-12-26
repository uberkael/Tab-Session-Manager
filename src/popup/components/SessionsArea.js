import React, { Component } from "react";
import ReactDOM from "react-dom";
import browser from "webextension-polyfill";
import { getSettings } from "src/settings/settings";
import { sendOpenMessage } from "../actions/controlSessions";
import SessionItem from "./SessionItem";
import { matchesSessionFilters } from "../../common/sessionFilters";
import "../styles/SessionsArea.scss";
import "../styles/SessionHistoryModalContent.scss";

const message = (key, substitutions) => browser.i18n.getMessage(key, substitutions);

const matchesFilter = (tags, filterValue) => {
  if (tags.includes("temp")) return false;
  switch (filterValue) {
    case "_displayAll":
      return true;
    case "_user":
      return (
        !tags.includes("regular") && !tags.includes("winClose") && !tags.includes("browserExit")
      );
    case "_auto":
      return tags.includes("regular") || tags.includes("winClose") || tags.includes("browserExit");
    default:
      return tags.includes(filterValue);
  }
};

const matchesSearch = (searchWords, sessionId, searchedSessionIds) => {
  if (searchWords.join() === "") return true;
  return searchedSessionIds.includes(sessionId);
};

const newestSort = (a, b) => b.date - a.date;
const alphabeticallySort = (a, b) => {
  if (a.name.toLowerCase() > b.name.toLowerCase()) return 1;
  else if (a.name.toLowerCase() < b.name.toLowerCase()) return -1;
};
const namelessSort = (a, b) => {
  //名前の無いセッションを最後に，同じ名前なら新しい順に
  if (a.name == "" && b.name != "") return 1;
  else if (a.name != "" && b.name == "") return -1;
  else if (a.name == b.name) return newestSort(a, b);
};
const tabsSort = (a, b) => b.tabsNumber - a.tabsNumber;

export const getSortedSessions = (
  sessions,
  sortValue,
  filterValue,
  searchWords,
  searchedSessionIds,
  sessionFilters
) => {
  const sortedSessions = sessions.filter(
    session =>
      (!sessionFilters || matchesSessionFilters(session, sessionFilters)) &&
      matchesFilter(session.tag, filterValue) &&
      matchesSearch(searchWords, session.id, searchedSessionIds)
  );

  switch (sortValue) {
    case "newest":
      sortedSessions.sort(newestSort);
      break;
    case "oldest":
      sortedSessions.sort(newestSort);
      sortedSessions.reverse();
      break;
    case "aToZ":
      sortedSessions.sort(alphabeticallySort);
      sortedSessions.sort(namelessSort);
      break;
    case "zToA":
      sortedSessions.sort(alphabeticallySort);
      sortedSessions.reverse();
      sortedSessions.sort(namelessSort);
      break;
    case "tabsAsc":
      sortedSessions.sort(tabsSort).reverse();
      break;
    case "tabsDes":
      sortedSessions.sort(tabsSort);
      break;
  }

  return sortedSessions;
};

export default class SessionsArea extends Component {
  selectedItemRef = React.createRef();

  scrollTo = top => {
    const sessionsArea = this.props.sessionsAreaRef.current;
    sessionsArea.scrollTo(0, top);
  };

  handleSessionSelect = id => {
    this.props.selectSession(id);
  };

  handleKeyDown = e => {
    const { selectSession, optionsAreaRef, saveAreaRef, selectedSessionId } = this.props;

    if (e.key === "ArrowUp") {
      if (this.prevSession) selectSession(this.prevSession.id);
      e.preventDefault();
    } else if (e.key === "ArrowDown") {
      if (this.nextSession) selectSession(this.nextSession.id);
      e.preventDefault();
    } else if (e.key === "Tab" && e.shiftKey) {
      optionsAreaRef.focus();
      e.preventDefault();
    } else if (e.key === "Tab" && !e.shiftKey) {
      saveAreaRef.focus();
      e.preventDefault();
    } else if (e.key === "Enter" && e.shiftKey) {
      const openBehavior = getSettings("openButtonBehavior");
      sendOpenMessage(selectedSessionId, openBehavior);
    } else if (e.key !== "Enter" && !e.shiftKey) {
      this.props.toggleSearchBar(true);
    }
  };

  componentDidUpdate(prevProps) {
    const { filterValue, sortValue, searchWords, isInitSessions } = this.props;
    const { prevFilterValue, prevSortValue, prevSearchWords } = this;

    if (
      prevProps.sessionFilters !== this.props.sessionFilters ||
      filterValue !== prevFilterValue ||
      sortValue !== prevSortValue ||
      searchWords.join() !== prevSearchWords.join()
    )
      this.scrollTo(0);
    this.prevFilterValue = filterValue;
    this.prevSortValue = sortValue;
    this.prevSearchWords = searchWords;

    if (!isInitSessions) {
      const selectedItemTop = ReactDOM.findDOMNode(this.selectedItemRef?.current)?.offsetTop;
      this.scrollTo(selectedItemTop);
    }
  }

  render() {
    const {
      sessions,
      selectedSessionId,
      historyReview,
      inspectHistorySession,
      toggleHistorySelection,
      toggleHistoryFilter,
      toggleAllHistorySelection,
      confirmHistoryDeletion,
      exitSessionHistory,
      filterValue,
      sortValue,
      searchWords,
      searchedSessionIds,
      isInitSessions,
      removeSession,
      error,
      sessionsAreaRef,
      openMenu,
      openSessionHistory,
      trackingSessions
    } = this.props;
    let sortedSessions = getSortedSessions(
      sessions,
      sortValue,
      filterValue,
      searchWords,
      searchedSessionIds,
      this.props.sessionFilters
    );

    if (historyReview?.only) {
      sortedSessions = sortedSessions.filter(session => historyReview.cards.has(session.id));
    }
    const positions = new Map(sortedSessions.map((session, index) => [session.id, index]));
    const count = historyReview?.selected.size ?? 0;
    const linkedCount = historyReview?.linkedCount ?? 0;
    let selectedLinked = 0;
    let hidden = 0;
    if (historyReview) {
      for (const id of historyReview.selected) {
        if (historyReview.cards.get(id)?.role === "earlier") selectedLinked++;
        if (!positions.has(id)) hidden++;
      }
    }
    const clearSelection = count > 0 && selectedLinked === linkedCount;

    const order = positions.get(selectedSessionId) ?? -1;
    const maxOrder = sortedSessions.length - 1;
    this.nextSession = sortedSessions[order < maxOrder ? order + 1 : maxOrder];
    this.prevSession = sortedSessions[order > 0 ? order - 1 : 0];

    const { sessionFilters, openSessionFilters, clearSessionFilters, confirmFilteredDeletion } =
      this.props;
    const filtering = sessionFilters || searchWords.join() !== "";
    const shouldShowNoSessionMessage =
      isInitSessions &&
      sortedSessions.length === 0 &&
      filterValue == "_displayAll" &&
      !filtering &&
      !error.isError;
    const shouldShowNoResultMessage =
      isInitSessions && sortedSessions.length === 0 && filtering && !error.isError;

    return (
      <>
        {this.props.isShowSearchBar && !historyReview && (
          <div className="sessionHistoryContent">
            <div className="historyActions searchFilterActions">
              <button type="button" onClick={openSessionFilters} aria-haspopup="dialog">
                {message("sessionFiltersLabel")}
                {sessionFilters && ` (${Object.keys(sessionFilters).length})`}
              </button>
              {sessionFilters && (
                <button
                  type="button"
                  onClick={event => {
                    event.currentTarget.previousElementSibling.focus();
                    clearSessionFilters();
                  }}
                >
                  {message("clear")}
                </button>
              )}
              {sessionFilters && (
                <button
                  type="button"
                  className="historyDelete"
                  disabled={!isInitSessions || !sortedSessions.length || error.isError}
                  onClick={() => confirmFilteredDeletion(sortedSessions)}
                >
                  {message("deleteFilteredLabel", [String(sortedSessions.length)])}
                </button>
              )}
            </div>
          </div>
        )}
        <div
          id="sessionsArea"
          className="scrollbar"
          ref={sessionsAreaRef}
          role="toolbar"
          tabIndex={0}
          onKeyDown={historyReview ? undefined : this.handleKeyDown}
        >
          {sessions.map(
            session =>
              positions.has(session.id) && (
                <SessionItem
                  session={session}
                  isSelected={selectedSessionId === session.id}
                  historyReview={Boolean(historyReview)}
                  historyRole={historyReview?.cards.get(session.id)?.role}
                  historyChecked={historyReview?.selected.has(session.id)}
                  toggleHistorySelection={toggleHistorySelection}
                  historyReady={historyReview?.status === "ready"}
                  isTracking={trackingSessions.includes(session.id)}
                  ref={selectedSessionId === session.id ? this.selectedItemRef : null}
                  order={positions.get(session.id)}
                  searchWords={searchWords}
                  removeSession={removeSession}
                  handleSessionSelect={
                    historyReview ? inspectHistorySession : this.handleSessionSelect
                  }
                  openMenu={openMenu}
                  openSessionHistory={openSessionHistory}
                  key={session.id}
                />
              )
          )}
          {shouldShowNoSessionMessage && (
            <div className="noSession">
              <p>{browser.i18n.getMessage("noSessionLabel")}</p>
              <p>{browser.i18n.getMessage("letsSaveLabel")}</p>
            </div>
          )}
          {shouldShowNoResultMessage && (
            <div className="noSession">
              <p>{browser.i18n.getMessage("noResultLabel")}</p>
            </div>
          )}
        </div>
        {historyReview && (
          <div className="sessionHistoryContent historyToolbar">
            <div className="historySummary">
              <p role="status">
                {message(
                  hidden ? "sessionHistoryHiddenCountLabel" : "sessionHistorySelectedCountLabel",
                  hidden ? [String(count), String(hidden)] : [String(count)]
                )}
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={historyReview.only}
                  onChange={toggleHistoryFilter}
                />
                {message("sessionHistoryOnlyMatchesLabel")}
              </label>
            </div>
            <div className="historyActions">
              <button
                type="button"
                className="historyDelete"
                disabled={!count}
                onClick={confirmHistoryDeletion}
              >
                {message("sessionHistoryDeleteSelectedLabel")}
              </button>
              <button
                type="button"
                disabled={historyReview.status !== "ready" || (!linkedCount && !count)}
                onClick={() => toggleAllHistorySelection(clearSelection)}
              >
                {message(
                  clearSelection
                    ? "sessionHistoryClearSelectionLabel"
                    : historyReview.uncertainIds?.size
                      ? "sessionHistorySelectLinkedLabel"
                      : "sessionHistorySelectAllLabel"
                )}
              </button>
              <button type="button" onClick={exitSessionHistory}>
                {message("sessionHistoryExitLabel")}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }
}
