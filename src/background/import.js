import log from "loglevel";
import Sessions from "./sessions.js";
import { saveSession } from "./save.js";
import { getWebPlaceholderTarget } from "../common/replacedTabUrl.js";

const logDir = "background/import";

export default async function importSessions(importedSessions) {
  log.log(logDir, "import()", importedSessions);

  //同一セッションが存在しなければインポートする
  for (let importedSession of importedSessions) {
    const currentSessions = await Sessions.search("date", importedSession.date);

    const isSameSession = session =>
      session.id == importedSession.id && session.lastEditedTime >= importedSession.lastEditedTime;
    const existsSameSession = currentSessions.some(isSameSession);
    if (existsSameSession) continue;

    importedSession.lastEditedTime = Date.now();
    for (const window of Object.values(importedSession.windows)) {
      for (const tab of Object.values(window))
        tab.url = getWebPlaceholderTarget(tab.url) ?? tab.url;
    }
    saveSession(importedSession);
  }
}
