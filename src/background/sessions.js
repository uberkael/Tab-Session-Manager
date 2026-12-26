import Sessions from "./sessions";
import log from "loglevel";

const logDir = "background/sessions";

let DB;
export default {
  init: () => {
    log.log(logDir, "init()");
    // NOTE: ChromeのService Workerからは呼び出せないが、unlimitedStorage権限があるため削除されることはない
    if (navigator.storage.persist) navigator.storage.persist();
    const request = indexedDB.open("sessions", 1);

    request.onupgradeneeded = e => {
      const db = request.result;
      const store = db.createObjectStore("sessions", {
        keyPath: "id"
      });

      store.createIndex("name", "name");
      store.createIndex("date", "date");
      store.createIndex("tag", "tag");
      store.createIndex("tabsNumber", "tabsNumber");
      store.createIndex("windowsNumber", "windowsNumber");
      store.createIndex("sessionStartTime", "sessionStartTime");
    };

    return new Promise(resolve => {
      request.onsuccess = e => {
        DB = request.result;
        log.log(logDir, "=>init()", e);
        resolve(e);
      };
      request.onerror = e => {
        log.error(logDir, "init()", e);
      };
    });
  },

  DBUpdate: async () => {
    log.log(logDir, "DBUpdate()");
    let sessions;
    try {
      sessions = await Session.getAll();
      await Session.deleteAll();
    } catch (e) {
      log.error(logDir, "DBUpdate()", e);
      return;
    }

    for (let session of sessions) {
      await Session.put(session).catch(e => {
        log.error(logDir, "DBUpdate()", e);
      });
    }
  },

  put: session => {
    log.log(logDir, "put()", session);
    const db = DB;
    const transaction = db.transaction("sessions", "readwrite");
    const store = transaction.objectStore("sessions");
    const request = store.put(session);

    return new Promise((resolve, reject) => {
      request.onsuccess = () => {
        log.log(logDir, "=>put()", "success");
        resolve();
      };
      request.onerror = e => {
        log.error(logDir, "put()", e.target);
        reject(e.target);
      };
    });
  },

  delete: id => {
    log.log(logDir, "delete()", id);
    const db = DB;
    const transaction = db.transaction("sessions", "readwrite");
    const store = transaction.objectStore("sessions");
    const request = store.delete(id);

    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => {
        log.log(logDir, "=>delete()", "complete");
        resolve();
      };
      transaction.onerror = e => {
        log.error(logDir, "delete()", e.target);
        reject(e.target);
      };
    });
  },

  deleteAll: () => {
    log.log(logDir, "deleteAll()");
    DB.close("sessions");

    const request = indexedDB.deleteDatabase("sessions");

    return new Promise(resolve => {
      request.onsuccess = () => {
        log.log(logDir, "=>deleteAll()", "success");
        resolve(Sessions.init());
      };
      request.onerror = e => {
        log.error(logDir, "deleteAll()", e);
        reject(e);
      };
    });
  },

  get: id => {
    log.log(logDir, "get()", id);
    const db = DB;
    const transaction = db.transaction("sessions", "readonly");
    const store = transaction.objectStore("sessions");
    const request = store.get(id);

    return new Promise((resolve, reject) => {
      request.onsuccess = () => {
        if (request.result) {
          log.log(logDir, "=>get()", request.result);
          resolve(request.result);
        } else reject(request);
      };
      request.onerror = e => {
        log.error(logDir, "get()", e);
        reject(request);
      };
    });
  },

  getAll: (needKeys = null) => {
    log.log(logDir, "getAll()", needKeys);
    const db = DB;
    const transaction = db.transaction("sessions", "readonly");
    const store = transaction.objectStore("sessions");
    const request = store.openCursor();

    let sessions = [];
    return new Promise((resolve, reject) => {
      request.onsuccess = e => {
        const cursor = request.result;
        if (cursor) {
          let session = {};
          if (needKeys == null) {
            session = cursor.value;
          } else {
            for (let i of needKeys) {
              session[i] = cursor.value[i];
            }
          }

          sessions.push(session);
          cursor.continue();
        } else {
          log.log(logDir, "=>getAll()", sessions);
          resolve(sessions);
        }
      };
      request.onerror = e => {
        log.error(logDir, "getAll()", e);
        reject(request);
      };
    });
  },

  getAllWithStream: (sendResponse, needKeys, count) => {
    log.log(logDir, "getAllWithStream()", needKeys, count);
    const db = DB;
    const transaction = db.transaction("sessions", "readonly");
    const store = transaction.objectStore("sessions");
    const request = store.openCursor();

    let sessions = [];

    request.onsuccess = e => {
      const cursor = request.result;
      if (cursor) {
        let session = {};
        if (needKeys == null) {
          session = cursor.value;
        } else {
          for (let i of needKeys) {
            session[i] = cursor.value[i];
          }
        }

        sessions.push(session);
        if (sessions.length === count) {
          sendResponse(sessions, false);
          sessions = [];
        }
        cursor.continue();
      } else {
        log.log(logDir, "=>getAllWithStream()");
        sendResponse(sessions, true);
      }
    };
    request.onerror = e => {
      log.error(logDir, "getAllWithStream()", e);
    };
  },

  visitHistory: (id, onReference, onCandidate) =>
    new Promise((resolve, reject) => {
      const transaction = DB.transaction("sessions", "readonly");
      const store = transaction.objectStore("sessions");
      const referenceRequest = store.get(id);
      let failure;

      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(failure || transaction.error);

      function visit(callback) {
        try {
          callback();
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      }

      referenceRequest.onsuccess = () =>
        visit(() => {
          const reference = referenceRequest.result;
          if (!onReference(reference)) return;
          const range = IDBKeyRange.upperBound(reference.date, true);
          const request = store.index("date").openCursor(range, "prev");
          request.onsuccess = () =>
            visit(() => {
              const cursor = request.result;
              if (cursor && onCandidate(cursor.value)) cursor.continue();
            });
        });
    }),

  readHistorySnapshots: ids =>
    new Promise((resolve, reject) => {
      const transaction = DB.transaction("sessions", "readonly");
      const store = transaction.objectStore("sessions");
      const requests = ids.map(id => store.get(id));
      transaction.oncomplete = () => resolve(requests.map(request => request.result));
      transaction.onabort = () => reject(transaction.error);
    }),

  deleteHistorySnapshots: (snapshots, serialize) =>
    new Promise((resolve, reject) => {
      const transaction = DB.transaction("sessions", "readwrite");
      const store = transaction.objectStore("sessions");
      const records = [];
      let failure;
      let stale = false;

      transaction.oncomplete = () => resolve(records);
      transaction.onabort = () => {
        if (stale) resolve(null);
        else reject(failure || transaction.error);
      };

      // Compare inside an active IDB callback; waiting for a digest here
      // would let the browser commit the transaction before we queue writes.
      function compare(index) {
        const { id, serialized } = snapshots[index];
        const request = store.get(id);
        request.onsuccess = () => {
          try {
            const record = request.result;
            if (!record || serialize(record) !== serialized) {
              stale = true;
              transaction.abort();
              return;
            }
            if (index > 0) records.push(record);
            if (index + 1 < snapshots.length) compare(index + 1);
            else for (const reviewed of records) store.delete(reviewed.id);
          } catch (error) {
            failure = error;
            transaction.abort();
          }
        };
      }

      compare(0);
    }),

  search: (index, key) => {
    log.log(logDir, "search()", index, key);
    const db = DB;
    const transaction = db.transaction("sessions", "readonly");
    const store = transaction.objectStore("sessions");
    const request = store.index(index).openCursor(key, "next");

    let sessions = [];
    return new Promise(resolve => {
      request.onsuccess = e => {
        const cursor = request.result;
        if (cursor) {
          sessions.push(cursor.value);
          cursor.continue();
        } else {
          log.log(logDir, "=>search()", sessions);
          resolve(sessions);
        }
      };
      request.onerror = e => {
        log.error(logDir, "search()", e);
        resolve();
      };
    });
  }
};
