import React, { Component } from "react";
import browser from "webextension-polyfill";
import browserInfo from "browser-info";
import openUrl from "../actions/openUrl";
import { sendOpenMessage } from "../actions/controlSessions";
import PlusIcon from "../icons/plus.svg";
import CollapseIcon from "../icons/collapse.svg";
import EditIcon from "../icons/edit.svg";
import WindowMenuItems from "./WindowMenuItems";
import WindowIcon from "../icons/window.svg";
import WindowIncognitoChromeIcon from "../icons/window_incognito_chrome.svg";
import WindowIncognitoFirefoxIcon from "../icons/window_incognito_firefox.svg";

import "../styles/DetailsContainer.scss";
import Highlighter from "react-highlight-words";

const FavIcon = props => (
  <img
    className="favIcon"
    src={props.favIconUrl || "/icons/favicon.png"}
    onError={e => {
      const target = e.target;
      setTimeout(() => (target.src = "/icons/favicon.png"), 0);
    }}
  />
);

const RemoveButton = props => (
  <button
    className="removeButton"
    onClick={props.handleClick}
    title={browser.i18n.getMessage("remove")}
  >
    <PlusIcon />
  </button>
);

const EditButton = props => (
  <button
    className="editButton"
    onClick={props.handleClick}
    title={browser.i18n.getMessage("editWindowLabel")}
  >
    <EditIcon />
  </button>
);

const TabContainer = props => {
  const { tab, windowId, allTabsNumber, searchWords, handleRemoveTab, readOnly } = props;
  const TabLabel = readOnly ? "div" : "button";
  const handleRemoveClick = () => {
    handleRemoveTab(windowId, tab.id);
  };

  const handleOpenClick = e => {
    if (e.button === 0) openUrl(tab.url, tab.title, true);
    else if (e.button === 1) openUrl(tab.url, tab.title, false);
  };

  return (
    <div className="tabContainer">
      <TabLabel
        className="tabButton"
        onMouseUp={readOnly ? undefined : handleOpenClick}
        title={`${tab.title || ""}\n${tab.url || ""}`}
      >
        <FavIcon favIconUrl={readOnly ? undefined : tab.favIconUrl} />
        {readOnly ? (
          <span className="tabSnapshot">
            {tab.title && <span className="tabTitle">{tab.title}</span>}
            <span className="tabUrl">{tab.url}</span>
            {tab.missing && (
              <span className="missingTab">
                {browser.i18n.getMessage("sessionHistoryMissingTabLabel")}
              </span>
            )}
          </span>
        ) : (
          <span className="tabTitle">
            <Highlighter
              searchWords={searchWords}
              textToHighlight={tab.title || ""}
              autoEscape={true}
            />
          </span>
        )}
      </TabLabel>
      {!readOnly && (
        <div className="buttonsContainer">
          {allTabsNumber > 1 && <RemoveButton handleClick={handleRemoveClick} />}
        </div>
      )}
    </div>
  );
};

class WindowContainer extends Component {
  constructor(props) {
    super(props);
    this.state = { isCollapsed: Boolean(props.readOnly) };
  }

  getTabsNumberText = () => {
    const tabLabel = browser.i18n.getMessage("tabLabel");
    const tabsLabel = browser.i18n.getMessage("tabsLabel");
    const tabsNumber = this.props.tabs.length;
    const tabsNumberText = `${tabsNumber} ${tabsNumber > 1 ? tabsLabel : tabLabel}`;
    return tabsNumberText;
  };

  handleRemoveClick = () => {
    const { windowId, handleRemoveWindow } = this.props;
    handleRemoveWindow(windowId);
  };

  handleOpenClick = () => {
    const { sessionId, windowId } = this.props;
    sendOpenMessage(sessionId, "openInNewWindow", windowId);
  };

  handleEditClick = e => {
    const { sessionId, windowId } = this.props;
    const rect = e.target.getBoundingClientRect();
    const { x, y } = { x: e.pageX || rect.x, y: e.pageY || rect.y };
    this.props.openMenu(x, y, <WindowMenuItems sessionId={sessionId} windowId={windowId} />);
    e.preventDefault();
  };

  toggleCollapsed = () => {
    const isCollapsed = !this.state.isCollapsed;
    this.setState({ isCollapsed: isCollapsed });
  };

  render() {
    const {
      windowTitle,
      windowId,
      tabs,
      windowsNumber,
      allTabsNumber,
      searchWords,
      handleRemoveTab,
      readOnly,
      preview,
      missingCount
    } = this.props;
    const isIncognito = tabs[0]?.incognito;
    const title =
      windowTitle || tabs.find(tab => tab.active)?.title || browser.i18n.getMessage("windowLabel");
    const previewText = this.state.isCollapsed && preview?.length > 1
      ? preview.slice(1).join(" · ")
      : "";

    return (
      <div className={`windowContainer ${this.state.isCollapsed ? "isCollapsed" : ""}`}>
        <div className="windowInfo" onContextMenu={readOnly ? undefined : this.handleEditClick}>
          <div className="leftWrapper">
            <button
              className="collapseButton"
              onClick={this.toggleCollapsed}
              aria-expanded={!this.state.isCollapsed}
              aria-label={title}
            >
              <CollapseIcon />
            </button>
            <div className="windowIcon">
              {isIncognito ? (
                browserInfo().name === "Chrome" ? (
                  <WindowIncognitoChromeIcon />
                ) : (
                  <WindowIncognitoFirefoxIcon />
                )
              ) : (
                <WindowIcon />
              )}
            </div>
            <button
              className="windowTitle"
              onClick={readOnly ? this.toggleCollapsed : this.handleOpenClick}
              aria-expanded={readOnly ? !this.state.isCollapsed : undefined}
              title={readOnly ? title : browser.i18n.getMessage("openInNewWindowLabel")}
            >
              {title}
            </button>
            <span className="tabsNumber">{this.getTabsNumberText()}</span>
          </div>
          {!readOnly && (
            <div className="buttonsContainer">
              <EditButton handleClick={this.handleEditClick} />
              {windowsNumber > 1 && <RemoveButton handleClick={this.handleRemoveClick} />}
            </div>
          )}
        </div>
        {missingCount > 0 && (
          <div className="missingTabCount">
            {browser.i18n.getMessage("sessionHistoryMissingCountLabel", [String(missingCount)])}
          </div>
        )}
        {previewText && (
          <div className="windowPreview" title={previewText}>
            {previewText}
          </div>
        )}
        {!this.state.isCollapsed && (
          <div className="tabs">
            {tabs.map((tab, index) => (
              <TabContainer
                tab={tab}
                windowId={windowId}
                allTabsNumber={allTabsNumber}
                searchWords={searchWords}
                handleRemoveTab={handleRemoveTab}
                readOnly={readOnly}
                key={readOnly ? index : tab.id}
              />
            ))}
          </div>
        )}
      </div>
    );
  }
}

export default props => {
  const { session, searchWords, removeWindow, removeTab, openMenu, readOnly } = props;

  if (!session.windows) return null;

  const handleRemoveWindow = windowId => {
    removeWindow(session, windowId);
  };

  const handleRemoveTab = (windowId, tabId) => {
    removeTab(session, windowId, tabId);
  };

  return (
    <div className={`detailsContainer scrollbar${readOnly ? " isReadOnly" : ""}`}>
      {Object.entries(session.windows).map(([windowId, window]) => {
        const tabs = readOnly
          ? window.tabs
          : Object.values(window).sort((a, b) => a.index - b.index);
        return (
          <WindowContainer
            tabs={tabs}
            windowTitle={readOnly ? window.labels[0] : session.windowsInfo?.[windowId]?.title}
            windowId={windowId}
            sessionId={session.id}
            windowsNumber={session.windowsNumber}
            allTabsNumber={session.tabsNumber}
            searchWords={searchWords}
            handleRemoveWindow={handleRemoveWindow}
            handleRemoveTab={handleRemoveTab}
            openMenu={openMenu}
            readOnly={readOnly}
            preview={readOnly ? window.labels : undefined}
            missingCount={readOnly ? tabs.reduce((count, tab) => count + Number(tab.missing), 0) : 0}
            key={`${session.id}:${windowId}`}
          />
        );
      })}
    </div>
  );
};
