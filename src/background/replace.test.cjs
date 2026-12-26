const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const getURL = file => `chrome-extension://restore-test/${file}`;
const placeholder = state =>
  getURL(`replaced/index.html?state=${state}&url=https%3A%2F%2Fexample.com%2F&title=Example`);

async function load(file, mocks, globals = {}) {
  const context = vm.createContext({ setTimeout, URLSearchParams, ...globals });
  const filename = path.join(__dirname, "..", file);
  const source = fs.readFileSync(filename, "utf8");
  const module = new vm.SourceTextModule(source, { context });
  await module.link(specifier => {
    if (specifier.endsWith("/common/replacedTabUrl.js")) {
      const helper = path.resolve(path.dirname(filename), specifier);
      return new vm.SourceTextModule(fs.readFileSync(helper, "utf8"), { context });
    }
    const exports = mocks[specifier];
    assert.ok(exports, `Unexpected import: ${specifier}`);
    return new vm.SyntheticModule(
      Object.keys(exports),
      function () {
        for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
      },
      { context }
    );
  });
  await module.evaluate();
  return module.namespace;
}

async function fixture(name = "Chrome") {
  const tab = { id: 12, active: true, status: "complete", url: placeholder("open_faild") };
  const updates = [];
  const delays = [];
  const browser = {
    runtime: { getURL },
    windows: { WINDOW_ID_CURRENT: -2 },
    tabs: {
      get: async () => ({ ...tab }),
      query: async () => {
        throw new Error("Unexpected window query");
      },
      update: async (...args) => {
        updates.push(args);
      }
    }
  };
  const { replacePage, replaceRestoredTabs } = await load(
    "background/replace.js",
    {
      "webextension-polyfill": { default: browser },
      "browser-info": { default: () => ({ name, version: "156" }) },
      loglevel: { default: { info() {}, warn() {} } },
      "../settings/settings": { getSettings: () => "light" }
    },
    {
      setTimeout: (callback, delay) => {
        delays.push(delay);
        queueMicrotask(callback);
      }
    }
  );
  return { tab, updates, delays, browser, restore: () => replacePage(34, 12), replaceRestoredTabs };
}

test("restores the requested active placeholder, not another window's tab", async () => {
  const f = await fixture();
  await f.restore();
  assert.equal(f.updates[0][0], 12);
  assert.equal(f.updates[0][1].url, "https://example.com/");
});

test("ignores inactive, unloaded, loading, normal and invalid placeholder tabs", async () => {
  for (const change of [
    { active: false },
    { status: "unloaded" },
    { status: "loading" },
    { url: undefined },
    { url: "https://example.com/" },
    { url: "https://example.com/#" + placeholder("open_faild") },
    { url: getURL("replaced/index.html") }
  ]) {
    const f = await fixture();
    Object.assign(f.tab, change);
    await f.restore();
    assert.equal(f.updates.length, 0);
    assert.equal(f.delays.length, 0);
  }
});

test("recovers already-open web placeholders regardless of their installation ID", async () => {
  const cases = [
    ["chrome-extension://iaiomicjabeggjcfkbimgmglanimpnae/replaced/index.html", "redirect"],
    ["chrome-extension://jojjlpjbkdpdnlgfpabkknnkonhoomip/replaced/index.html", "open_faild"],
    ["chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/replaced/index.html", "redirect"],
    ["moz-extension://11111111-2222-4333-8444-555555555555/replaced/replaced.html", "redirect"]
  ];
  const target = "https://example.com/?q=a%3Ab#read";
  for (const [page, state] of cases) {
    const f = await fixture();
    f.tab.url = `${page}?state=${state}&url=${encodeURIComponent(target)}`;
    await f.restore();
    assert.deepEqual(f.updates.map(([, options]) => options.url), [target]);
  }
});

test("does not navigate non-web destinations or unrelated foreign pages", async () => {
  const origin = "chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  for (const url of [
    `${origin}/replaced/index.html?state=redirect&url=javascript%3Aalert(1)`,
    `${origin}/replaced/index.html?state=redirect&url=%ZZ`,
    `${origin}/replaced/index.html?state=other&url=https%3A%2F%2Fexample.com`,
    `${origin}/options/index.html?state=redirect&url=https%3A%2F%2Fexample.com`
  ]) {
    const f = await fixture();
    f.tab.url = url;
    await f.restore();
    assert.deepEqual(f.updates, []);
  }
});

test("repairs native-restored tabs in place, keeping background destinations deferred", async () => {
  const f = await fixture();
  const target = "https://example.com/?list=a%3Ab&filter=yes#read";
  const title = "Deferred + saved";
  const icon = "https://example.com/favicon.ico";
  const old = `chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/replaced/index.html?state=open_faild&url=${encodeURIComponent(target)}&title=${encodeURIComponent(title)}&favIconUrl=${encodeURIComponent(icon)}`;
  const tabs = [
    { id: 21, windowId: 34, active: false, discarded: true, status: "unloaded", url: old },
    { id: 22, windowId: 34, active: false, status: "loading", url: "", pendingUrl: old },
    { id: 23, windowId: 35, active: true, status: "complete", url: old },
    { id: 24, windowId: 35, active: false, status: "complete", url: placeholder("redirect") }
  ];
  f.browser.tabs.query = async () => tabs;
  f.browser.tabs.get = async id => tabs.find(tab => tab.id === id);

  await f.replaceRestoredTabs();
  assert.deepEqual(f.updates.map(([id]) => id), [21, 22, 23]);
  for (const [, options] of f.updates.slice(0, 2)) {
    const url = new URL(options.url);
    assert.equal(`${url.protocol}//${url.host}${url.pathname}`, getURL("replaced/index.html"));
    assert.equal(url.searchParams.get("state"), "redirect");
    assert.equal(url.searchParams.get("url"), target);
    assert.equal(url.searchParams.get("title"), title);
    assert.equal(url.searchParams.get("favIconUrl"), icon);
    assert.equal(options.active, undefined);
  }
  assert.equal(f.updates[2][1].url, target);
});

test("opens an individual saved tab using the decoded destination, including on fallback", async () => {
  const calls = [];
  const target = "https://example.com/?q=about:home#read";
  const { default: openUrl } = await load("popup/actions/openUrl.js", {
    "webextension-polyfill": {
      default: {
        runtime: { getURL },
        tabs: {
          create: async options => {
            calls.push(options);
            if (calls.length === 1) throw new Error("URL is not allowed");
          }
        }
      }
    },
    "../../settings/settings": { getSettings: () => "dark" }
  });
  const url = placeholder("redirect").replace(
    "https%3A%2F%2Fexample.com%2F",
    encodeURIComponent(target)
  );
  await openUrl(url, "Example", false);
  assert.equal(calls[0].url, target);
  assert.equal(calls[1].url.startsWith(getURL("replaced/index.html?state=open_faild")), true);
  assert.equal(new URL(calls[1].url).searchParams.get("url"), target);
  assert.ok(calls.every(call => !call.active));
});

test("imports a portable web URL without changing malformed or non-web placeholders", async () => {
  const target = "https://example.com/?list=a%3Ab&filter=yes#read";
  const valid = placeholder("open_faild").replace(
    "https%3A%2F%2Fexample.com%2F",
    encodeURIComponent(target)
  );
  const invalid = valid.replace(encodeURIComponent(target), "%ZZ");
  const nonWeb = valid.replace(encodeURIComponent(target), encodeURIComponent("chrome://newtab/"));
  const saved = [];
  const { default: importSessions } = await load("background/import.js", {
    loglevel: { default: { log() {} } },
    "./sessions.js": { default: { search: async () => [] } },
    "./save.js": { saveSession: async session => saved.push(session) }
  });
  await importSessions([
    { windows: { 1: { 1: { url: valid }, 2: { url: invalid }, 3: { url: nonWeb } } } }
  ]);
  assert.deepEqual(Object.values(saved[0].windows[1]).map(tab => tab.url), [target, invalid, nonWeb]);
});

test("combines concurrent restoration signals in the background", async () => {
  const f = await fixture();
  let finish;
  f.browser.tabs.update = (...args) => {
    f.updates.push(args);
    return new Promise(resolve => {
      finish = resolve;
    });
  };
  const first = f.restore();
  await new Promise(resolve => setImmediate(resolve));
  await f.restore();
  assert.equal(f.updates.length, 1);
  finish();
  await first;
});

test("retries transient errors, but never exceeds three attempts", async () => {
  for (const failures of [1, 3]) {
    const f = await fixture();
    f.browser.tabs.update = async (...args) => {
      f.updates.push(args);
      if (f.updates.length <= failures) throw new Error("Tabs cannot be edited right now");
    };
    await f.restore();
    assert.equal(f.updates.length, Math.min(failures + 1, 3));
    assert.deepEqual(f.delays, failures === 1 ? [100] : [100, 100]);
  }
});

test("stops retrying if the tab becomes inactive or navigates elsewhere", async () => {
  for (const change of [{ active: false }, { url: "https://other.example/" }]) {
    const f = await fixture();
    f.browser.tabs.update = async (...args) => {
      f.updates.push(args);
      Object.assign(f.tab, change);
      throw new Error("Tabs cannot be edited right now");
    };
    await f.restore();
    assert.equal(f.updates.length, 1);
  }
});

test("preserves failed placeholders and Firefox history replacement on fallback", async () => {
  for (const state of ["open_faild", "redirect"]) {
    const f = await fixture("Firefox");
    f.tab.url = placeholder(state);
    f.browser.tabs.update = async (...args) => {
      f.updates.push(args);
      if (f.updates.length === 1) throw new Error("URL is not allowed");
    };
    await f.restore();
    assert.equal(f.updates.length, state === "open_faild" ? 1 : 2);
    assert.ok(f.updates.every(([, properties]) => properties.loadReplace === true));
    assert.equal(f.delays.length, 0);
  }
});

test("requests restoration on visible load and when a hidden successor becomes visible", async () => {
  for (const initial of ["hidden", "visible"]) {
    const requests = [];
    let visibilityChange;
    const document = {
      visibilityState: initial,
      getElementsByClassName: () => [{}],
      querySelector: () => ({}),
      head: { insertAdjacentHTML() {} },
      body: { classList: { add() {} } },
      addEventListener: (name, listener) => {
        visibilityChange = listener;
      }
    };
    await load(
      "replaced/replaced.js",
      {
        "webextension-polyfill": {
          default: {
            runtime: {
              sendMessage: async request => {
                requests.push(request.message);
              }
            },
            i18n: { getMessage: () => "" }
          }
        },
        loglevel: { default: { warn() {} } },
        "./replaced.scss": {}
      },
      { document, location: { href: placeholder("open_faild") } }
    );
    assert.deepEqual(requests, initial === "visible" ? ["replacePage"] : []);
    document.visibilityState = "hidden";
    await visibilityChange();
    document.visibilityState = "visible";
    await visibilityChange();
    assert.equal(requests.length, initial === "visible" ? 2 : 1);
  }
});
