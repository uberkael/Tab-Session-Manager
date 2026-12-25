import browser from "webextension-polyfill";
import { getSettings } from "../../settings/settings";
import { getWebPlaceholderTarget } from "../../common/replacedTabUrl.js";

export default async function openUrl(url, title = "", active = true) {
  url = getWebPlaceholderTarget(url) ?? url;
  if (url === "about:newtab" || url === "about:home") url = null;
  try {
    await browser.tabs.create({ url: url, active: active });
  } catch (e) {
    const theme = getSettings("theme");
    const placeholder = `replaced/index.html?state=open_faild&title=${encodeURIComponent(
      title
    )}&url=${encodeURIComponent(url)}&theme=${theme}`;
    await browser.tabs.create({ url: browser.runtime.getURL(placeholder), active });
  }
}
