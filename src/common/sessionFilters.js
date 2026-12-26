const fields = ["tabsNumber", "windowsNumber", "date"];

export function validSessionFilters(filters) {
  if (!filters || !Object.keys(filters).length) return false;
  return Object.entries(filters).every(([field, range]) => {
    if (!fields.includes(field) || !Array.isArray(range) || range.length !== 2) return false;
    const [min, max] = range;
    return (
      range.every(value => value === null || (Number.isSafeInteger(value) && (field === "date" || value >= 0))) &&
      (min !== null || max !== null) &&
      (min === null || max === null || min <= max)
    );
  });
}

export function matchesSessionFilters(session, filters) {
  for (const field of fields) {
    if (!filters[field]) continue;
    const [min, max] = filters[field];
    const value = session[field];
    if (!Number.isFinite(value) || (min !== null && value < min) || (max !== null && value > max))
      return false;
  }
  return true;
}
