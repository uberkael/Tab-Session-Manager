// Saved sessions can contain replacement pages from a different installation.
export function getPlaceholderTarget(url) {
  const match = /^(?:chrome|moz)-extension:\/\/[^/?#]+\/replaced\/(?:index|replaced)\.html\?([^#]*)/.exec(url);
  if (!match) return undefined;
  const query = match[1];
  if (!/(?:^|&)state=(?:redirect|open_faild)(?:&|$)/.test(query)) return undefined;
  const target = /(?:^|&)url=([^&]+)/.exec(query);
  if (!target) return undefined;
  try {
    const decoded = decodeURIComponent(target[1]);
    return /^[a-z][a-z0-9+.-]*:/i.test(decoded) ? decoded : undefined;
  } catch {
    return undefined;
  }
}

export function getWebPlaceholderTarget(url) {
  const target = getPlaceholderTarget(url);
  return target && /^https?:\/\//i.test(target) ? target : undefined;
}

export function normalizeSavedTabUrls(session) {
  for (const window of Object.values(session.windows)) {
    for (const tab of Object.values(window)) {
      const target = getWebPlaceholderTarget(tab.url);
      if (target) tab.url = target;
    }
  }
  return session;
}
