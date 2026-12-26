import React from "react";
import browser from "webextension-polyfill";
import { validSessionFilters } from "../../common/sessionFilters";

const message = key => browser.i18n.getMessage(key);
const fields = [
  ["tabsNumber", "tabsLabel"],
  ["windowsNumber", "windowsLabel"],
  ["date", "savedDateLabel"]
];

function formatDate(value) {
  const date = new Date(value);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, "0"))
    .join("-");
}

export default function SessionFilters({ filters, apply, close, labels }) {
  const submit = event => {
    event.preventDefault();
    const form = event.currentTarget;
    const next = {};
    for (const [field] of fields) {
      const range = [0, 1].map(index => {
        const input = form.elements[field + index];
        if (!input.value) return null;
        if (field !== "date") return input.valueAsNumber;
        const time = index ? "23:59:59.999" : "00:00:00";
        return new Date(`${input.value}T${time}`).getTime();
      });
      if (range.some(value => value !== null)) next[field] = range;
    }
    if (!Object.keys(next).length) return apply(null);
    if (validSessionFilters(next)) apply(next);
  };

  return (
    <form className="sessionHistoryContent sessionFilters" onSubmit={submit}>
      {fields.map(([field, label]) => {
        const date = field === "date";
        return (
          <fieldset key={field}>
            <legend>{message(label)}</legend>
            {(date ? ["filterFromLabel", "filterToLabel"] : ["filterMinLabel", "filterMaxLabel"]).map(
              (key, index) => {
                const value = filters?.[field]?.[index];
                return (
                  <label key={key}>
                    {labels ? message(key) : message(key)}
                    <input
                      name={field + index}
                      type={date ? "date" : "number"}
                      min={date ? "1000-01-01" : 0}
                      max={date ? "9999-12-31" : Number.MAX_SAFE_INTEGER}
                      defaultValue={date && value != null ? formatDate(value) : value ?? ""}
                      onChange={event => {
                        const { form } = event.target;
                        const min = form.elements[field + 0];
                        const max = form.elements[field + 1];
                        max.setCustomValidity(
                          min.valueAsNumber > max.valueAsNumber ? message("invalidRangeLabel") : ""
                        );
                      }}
                    />
                  </label>
                );
              }
            )}
          </fieldset>
        );
      })}
      <div className="historyActions">
        <button type="button" onClick={() => apply(null)}>{message("clear")}</button>
        <button type="button" onClick={close}>{message("cancelLabel")}</button>
        <button type="submit">{message("applyFiltersLabel")}</button>
      </div>
    </form>
  );
}
