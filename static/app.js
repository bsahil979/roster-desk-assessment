"use strict";

const $ = (id) => document.getElementById(id);
const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const state = {data: null, month: "", date: "", service: "", busy: false};
const dayText = new Intl.DateTimeFormat("en", {weekday: "long", month: "long", day: "numeric", timeZone: "UTC"});
const shortDay = new Intl.DateTimeFormat("en", {weekday: "short", timeZone: "UTC"});

function escape(value) {
  return String(value).replace(/[&<>"']/g, (character) => (
    {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[character]
  ));
}

function options(items) {
  return items.map(({id, name}) => `<option value="${escape(id)}">${escape(name)}</option>`).join("");
}

function lookup(collection, id) {
  return state.data.config[collection].find((entry) => entry.id === id);
}

function name(collection, id) {
  return lookup(collection, id)?.name ?? id;
}

function serviceName(service) {
  return `${name("brands", service.brand)} · ${name("processes", service.process)}`;
}

function notice(message = "", error = false) {
  $("notice").textContent = message;
  $("notice").classList.toggle("error", error);
}

function setBusy(busy) {
  state.busy = busy;
  $("month").disabled = busy;
  for (const button of document.querySelectorAll("#generate, #replan, form button")) {
    button.disabled = busy;
  }
}

async function request(action, success) {
  if (state.busy) return false;
  const month = action ? state.month : $("month").value;
  if (!month) return false;
  notice();
  setBusy(true);
  try {
    const response = await (action
      ? fetch("/api/roster", {
          method: "POST", headers: {"Content-Type": "application/json"},
          body: JSON.stringify({month, revision: state.data.revision, ...action}),
        })
      : fetch(`/api/roster?month=${encodeURIComponent(month)}`));
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    state.data = result;
    if (state.month !== month) {
      state.month = month;
      state.date = month === "2026-12" ? "2026-12-10" : Object.keys(result.days)[0];
      state.service = "";
    }
    updateFilters();
    render();
    if (action?.action === "configuration" || !action) updateConfiguration();
    notice(success);
    return true;
  } catch (error) {
    if ($("editor").open) $("editor-error").textContent = error.message;
    else notice(error.message, true);
    if (state.month) $("month").value = state.month;
    return false;
  } finally {
    setBusy(false);
  }
}

function updateFilters() {
  const collection = {pod: "pods", brand: "brands", process: "processes", employee: "employees"}[$("scope").value];
  const filter = $("filter");
  const current = filter.value;
  $("filter-label").hidden = !collection;
  filter.innerHTML = collection ? options(state.data.config[collection]) : "";
  if ([...filter.options].some((option) => option.value === current)) filter.value = current;
}

function visibleEmployees() {
  const filter = $("filter").value;
  return state.data.config.employees.filter(({id, pod}) => (
    $("scope").value === "pod" ? pod === filter : $("scope").value === "employee" ? id === filter : true
  ));
}

function visibleServices(day) {
  const filter = $("filter").value;
  const scope = $("scope").value;
  const people = new Set(visibleEmployees().map((person) => person.id));
  return state.data.config.services.filter((service) => {
    if (scope === "brand") return service.brand === filter;
    if (scope === "process") return service.process === filter;
    if (scope === "employee") return day.services[service.id].people.includes(filter);
    if (scope === "pod") {
      return [...service.eligible, ...day.services[service.id].people].some((person) => people.has(person));
    }
    return true;
  });
}

function renderStats(dates) {
  const stats = {seats: 0, covered: 0, gaps: 0};
  for (const day of dates.filter((date) => state.data.generated.includes(date))) {
    for (const row of Object.values(state.data.days[day].services)) {
      stats.seats += row.required;
      stats.covered += Math.min(row.covered.length, row.required);
      if (row.issues.length) stats.gaps++;
    }
  }
  const count = new Intl.NumberFormat("en");
  $("stats").innerHTML = [
    ["Employees", count.format(state.data.config.employees.length)],
    ["Brands", count.format(state.data.config.brands.length)],
    ["Company coverage", stats.seats ? `${(100 * stats.covered / stats.seats).toFixed(1)}%` : "—"],
    ["Process days with issues", count.format(stats.gaps)],
  ].map(([label, value]) => `<article class="stat"><small>${label}</small><strong>${value}</strong></article>`).join("");
}

function employeeCell(id, data) {
  const status = data.statuses[id];
  const services = data.employee_work[id] ?? [];
  const conflict = services.some((key) => data.services[key].issues.length && !data.services[key].covered.includes(id));
  if (conflict) return {color: "bad", value: "!", text: `${status}, invalid assignment`};
  const styles = {
    Working: ["good", "W"], "Weekly off": ["idle", "WO"], "Public holiday": ["idle", "PH"],
    Leave: ["away", "L"], "Comp-off": ["away", "CO"], Unavailable: ["away", "UA"], Off: ["idle", "–"],
  };
  const [color, value] = styles[status];
  return {color, value, text: status};
}

function coverageCell(row) {
  if (row.issues.length) return {color: "bad", value: `${row.covered.length}/${row.required}`, text: row.issues.join(" ")};
  if (!row.required) return {color: "idle", value: "–", text: "Closed"};
  return {color: "good", value: `${row.covered.length}/${row.required}`, text: "Covered"};
}

function renderIssues(dates) {
  const rows = [];
  const services = new Map(state.data.config.services.map((service) => [service.id, service]));
  const generated = new Set(state.data.generated);
  for (const day of dates) {
    if (!generated.has(day)) continue;
    for (const [id, row] of Object.entries(state.data.days[day].services)) {
      if (!row.issues.length) continue;
      rows.push(`<article class="issue-row"><div><strong>${dayText.format(new Date(day))}
        · ${escape(serviceName(services.get(id)))}</strong>
        <p>${escape(row.issues.join(" "))}</p></div>
        <button data-issue-date="${day}" data-issue-service="${escape(id)}">Review issue</button></article>`);
    }
  }
  $("issue-count").textContent = `${rows.length} ${rows.length === 1 ? "issue" : "issues"}`;
  $("issue-list").innerHTML = rows.join("") || `<div class="section-body empty">${generated.size
    ? "No coverage issues on generated days."
    : "Generate the roster to check for coverage issues."}</div>`;
}

function renderMatrix(dates) {
  const employeeMode = ["company", "pod", "employee"].includes($("scope").value);
  const generated = new Set(state.data.generated);
  const rows = employeeMode
    ? visibleEmployees().map((person) => ({...person, subtitle: name("pods", person.pod)}))
    : visibleServices(state.data.days[state.date]).map((service) => (
        {...service, name: name("brands", service.brand), subtitle: name("processes", service.process)}
      ));
  const headers = dates.map((day) => {
    const holiday = state.data.days[day].holiday;
    const label = dayText.format(new Date(day));
    return `<th scope="col"><button class="day-button ${day === state.date ? "selected" : ""}"
      data-date="${day}" title="${escape(holiday ? `${label} · ${holiday}` : label)}"
      aria-pressed="${day === state.date}">${Number(day.slice(-2))}<small>${shortDay.format(new Date(day))}${holiday ? "*" : ""}</small></button></th>`;
  }).join("");
  const body = rows.map((row) => {
    const cells = dates.map((day) => {
      const data = state.data.days[day];
      if (!generated.has(day)) return {color: "idle", value: "·", text: "Roster pending"};
      return employeeMode ? employeeCell(row.id, data) : coverageCell(data.services[row.id]);
    });
    if ($("issues-only").checked && !cells.some((cell) => cell.color === "bad") && !employeeMode) return "";
    if ($("issues-only").checked && employeeMode && !cells.some((cell) => cell.color === "bad")) {
      const relevant = state.data.config.services.filter((service) => service.eligible.includes(row.id));
      if (!dates.some((day) => generated.has(day) && relevant.some((service) => state.data.days[day].services[service.id].issues.length))) return "";
    }
    return `<tr><th scope="row">${escape(row.name)}<small>${escape(row.subtitle)}</small></th>
      ${cells.map((cell, i) => {
        const label = escape(`${row.name}, ${dates[i]}, ${cell.text}`);
        return `<td><button class="cell ${cell.color}" data-date="${dates[i]}"
          ${employeeMode ? `data-employee="${row.id}"` : `data-service="${row.id}"`}
          title="${label}" aria-label="${label}">${cell.value}</button></td>`;
      }).join("")}</tr>`;
  }).join("");
  $("matrix").innerHTML = `<thead><tr><th scope="col">${employeeMode ? "Employee" : "Brand / process"}</th>${headers}</tr></thead>
    <tbody>${body || `<tr><td colspan="${dates.length + 1}" class="empty">No rows match this view.</td></tr>`}</tbody>`;
}

function renderDay() {
  const day = state.data.days[state.date];
  const generated = state.data.generated.includes(state.date);
  const scope = $("scope").value;
  const filter = $("filter").value;
  const services = visibleServices(day);
  const issueCount = services.filter((service) => day.services[service.id].issues.length).length;
  const dayParts = [day.holiday, generated ? `${issueCount} process day${issueCount === 1 ? "" : "s"} with issues in this view` : "Roster pending"];
  if (scope === "employee" && filter) dayParts.unshift(`${name("employees", filter)} · ${day.statuses[filter]}`);
  if (scope === "pod" && filter) {
    const lead = lookup("pods", filter).lead;
    if (lead) dayParts.unshift(`Pod lead: ${name("employees", lead)}`);
  }
  $("day-title").textContent = dayText.format(new Date(state.date));
  $("day-summary").textContent = dayParts.filter(Boolean).join(" · ");
  const sorted = [...services].sort((a, b) => (
    Number(b.id === state.service) - Number(a.id === state.service)
    || Number(Boolean(day.services[b.id].issues.length)) - Number(Boolean(day.services[a.id].issues.length))
  ));
  const details = sorted.filter((service) => !$("issues-only").checked || day.services[service.id].issues.length)
    .map((service) => {
      const row = day.services[service.id];
      if (!row.required && !row.people.length && service.id !== state.service) return "";
      const names = row.people.map((person) => name("employees", person)).join(", ");
      const locked = state.data.locks[state.date]?.[service.id] !== undefined;
      const available = row.available.map((person) => name("employees", person)).join(", ");
      return `<article class="detail ${row.issues.length ? "attention" : ""}">
        <h3>${escape(serviceName(service))}</h3>
        <p>${escape(state.data.shifts[service.shift])} · ${row.required ? `${row.covered.length} / ${row.required} covered` : "Closed"}${locked ? " · Manual" : ""}</p>
        <p>${escape(names || "Unassigned")}</p>
        ${row.issues.map((issue) => `<p class="problem">${escape(issue)}</p>`).join("")}
        ${row.warnings.map((warning) => `<p>${escape(warning)}</p>`).join("")}
        ${available ? `<p>Available backup: ${escape(available)}</p>` : ""}
        ${row.blocked.length ? `<p>Unavailable: ${escape(row.blocked.join(", "))}</p>` : ""}
        ${row.required > row.covered.length && !available ? "<p>Review the staffing pool or adjust an existing shift.</p>" : ""}
        <button data-edit="${service.id}">Edit staffing</button></article>`;
    }).join("");
  $("day-details").innerHTML = `<div class="detail-grid">${generated
    ? details || '<p class="empty">No scheduled processes match this view.</p>'
    : '<p class="empty">Generate this day or the month to see staffing and coverage.</p>'}</div>`;
}

function render() {
  const dates = Object.keys(state.data.days);
  renderStats(dates);
  renderIssues(dates);
  renderMatrix(dates);
  renderDay();
}

function updateConfiguration() {
  const service = $("rule-service");
  const current = service.value;
  service.innerHTML = options(state.data.config.services.map((item) => ({id: item.id, name: serviceName(item)})));
  if (lookup("services", current)) service.value = current;
  $("rule-shift").innerHTML = options(Object.entries(state.data.shifts).map(([id, label]) => ({id, name: label})));
  $("new-rule-brand").innerHTML = options(state.data.config.brands);
  $("new-rule-process").innerHTML = options(state.data.config.processes);
  $("config-editor").value = JSON.stringify(state.data.config, null, 2);
  renderRule();
  updateCatalog();
}

function renderRule() {
  const service = lookup("services", $("rule-service").value);
  $("rule-form").hidden = !service;
  if (!service) return;
  $("rule-calendar").value = service.calendar;
  $("rule-shift").value = service.shift;
  $("rule-minimum").value = service.minimum;
  $("rule-eligible").innerHTML = options(state.data.config.employees);
  for (const option of $("rule-eligible").options) option.selected = service.eligible.includes(option.value);
  $("rule-days").innerHTML = weekdays.map((day) => (
    `<label>${day.toUpperCase()} <input type="number" min="0" data-weekday="${day}" value="${service.daily_min[day] ?? ""}"></label>`
  )).join("");
}

function selectedValues(select) {
  return [...select.selectedOptions].map((option) => option.value);
}

function catalogRecords(type) {
  const config = state.data.config;
  return type === "holidays"
    ? Object.entries(config.holidays).sort(([left], [right]) => left.localeCompare(right))
      .map(([id, label]) => ({id, name: `${id} · ${label}`}))
    : config[type];
}

function updateCatalog(preferred = $("catalog-record").value) {
  const records = catalogRecords($("catalog-type").value);
  $("catalog-record").innerHTML = '<option value="">New record</option>' + options(records);
  if (records.some(({id}) => id === preferred)) $("catalog-record").value = preferred;
  renderCatalog();
}

function dayOptions(label, field, values) {
  return `<fieldset><legend>${label}</legend><div class="weekday-fields">${weekdays.map((day) => (
    `<label><input type="checkbox" name="${field}" value="${day}" ${values.includes(day) ? "checked" : ""}> ${day.toUpperCase()}</label>`
  )).join("")}</div></fieldset>`;
}

function renderCatalog() {
  const config = state.data.config;
  const type = $("catalog-type").value;
  const id = $("catalog-record").value;
  const record = type === "holidays" ? {name: config.holidays[id]} : lookup(type, id) ?? {};
  $("catalog-remove").hidden = !id;
  let fields = `<label>Name <input name="record_name" value="${escape(record.name ?? "")}" required maxlength="120"></label>`;
  if (type === "holidays") {
    fields += `<label>Date <input name="holiday_date" type="date" value="${escape(id || state.date)}" required></label>`;
  } else if (type === "employees") {
    fields += `<label>Pod <select id="catalog-pod" name="pod" required><option value="">Choose a pod</option>
      ${options(config.pods)}</select></label>
      ${dayOptions("Fixed weekly offs", "fixed_off", record.fixed_off ?? [])}
      ${dayOptions("Preferred days off", "preferred_off", record.preferred_off ?? [])}`;
  } else if (type === "pods") {
    const members = config.employees.filter((employee) => employee.pod === id);
    fields += `<label>Pod lead <select id="catalog-lead" name="lead"><option value="">Unassigned</option>
      ${options(members)}</select></label>`;
  }
  $("catalog-fields").innerHTML = fields;
  if (type === "employees") $("catalog-pod").value = record.pod ?? "";
  if (type === "pods") $("catalog-lead").value = record.lead ?? "";
}

function referenceBlock(config, type, id) {
  if (type === "pods" && config.employees.some((employee) => employee.pod === id)) {
    return "Move the employees to another pod before removing this record.";
  }
  if (type === "employees") {
    if (config.pods.some((pod) => pod.lead === id)) return "Assign a new pod lead before removing this employee.";
    if (config.services.some((service) => service.eligible.includes(id))) {
      return "Remove this employee from the eligible pools before removing the record.";
    }
    if (Object.values(config.time_off).some((day) => Object.hasOwn(day, id))) {
      return "Clear this employee's recorded time off before removing the record.";
    }
  }
  const key = {brands: "brand", processes: "process"}[type];
  if (key && config.services.some((service) => service[key] === id)) {
    return "Remove this record's coverage rules first.";
  }
  return "";
}

function openEditor(kind, serviceId = "") {
  const config = state.data.config;
  const dialog = $("editor");
  dialog.dataset.kind = kind;
  dialog.dataset.service = serviceId;
  $("editor-error").textContent = "";
  $("editor-unlock").hidden = kind !== "assign" || state.data.locks[state.date]?.[serviceId] === undefined;
  if (kind === "assign") {
    const service = lookup("services", serviceId);
    const row = state.data.days[state.date].services[serviceId];
    $("editor-title").textContent = "Edit staffing";
    $("editor-context").textContent = `${serviceName(service)} · ${dayText.format(new Date(state.date))}`;
    const people = config.employees.filter(({id}) => service.eligible.includes(id) || row.people.includes(id));
    $("editor-fields").innerHTML = `<label>Assigned employees <select id="staff" multiple size="6">${options(people)}</select></label>`;
    for (const option of $("staff").options) option.selected = row.people.includes(option.value);
  } else {
    $("editor-title").textContent = "Edit time off";
    $("editor-context").textContent = dayText.format(new Date(state.date));
    $("editor-fields").innerHTML = `<label>Employee <select id="time-person" required>${options(config.employees)}</select></label>
      <label>Status <select id="time-status"><option value="">Clear time off</option><option>Leave</option>
      <option>Comp-off</option><option>Unavailable</option></select></label>
      <label>Through date <input id="time-through" type="date" min="${state.date}" value="${state.date}" required></label>`;
    if ($("scope").value === "employee" && $("filter").value) $("time-person").value = $("filter").value;
    const showStatus = () => {
      $("time-status").value = config.time_off[state.date]?.[$("time-person").value] ?? "";
    };
    $("time-person").addEventListener("change", showStatus);
    showStatus();
  }
  dialog.showModal();
}

for (const button of document.querySelectorAll("[data-page]")) {
  button.addEventListener("click", () => {
    const settings = button.dataset.page === "settings";
    for (const item of document.querySelectorAll("[data-page]")) {
      item.classList.toggle("active", item === button);
      if (item === button) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
    $("page-title").textContent = settings ? "Configuration" : "Monthly roster";
    $("roster-page").hidden = settings;
    $("roster-actions").hidden = settings;
    $("settings-page").hidden = !settings;
    if (settings && state.data) updateConfiguration();
  });
}

$("month").addEventListener("change", () => request());
$("scope").addEventListener("change", () => {
  if (!state.data) return;
  state.service = "";
  updateFilters();
  render();
});
for (const id of ["filter", "issues-only"]) $(id).addEventListener("change", () => state.data && render());
$("generate").addEventListener("click", () => state.data && request({action: "generate"}, "Monthly roster generated."));
$("replan").addEventListener("click", () => state.data && request({action: "generate", date: state.date}, "Day regenerated. Manual assignments were retained."));
$("time-off").addEventListener("click", () => state.data && openEditor("time_off"));
$("matrix").addEventListener("click", (event) => {
  const button = event.target.closest("[data-date]");
  if (!button) return;
  state.date = button.dataset.date;
  state.service = button.dataset.service ?? "";
  if (button.dataset.employee) {
    $("scope").value = "employee";
    updateFilters();
    $("filter").value = button.dataset.employee;
  }
  render();
  if (button.matches(".cell")) $("day-panel").scrollIntoView({block: "start"});
  else $("matrix").querySelector(`.day-button[data-date="${state.date}"]`)?.focus({preventScroll: true});
});
$("issue-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-issue-date]");
  if (!button) return;
  state.date = button.dataset.issueDate;
  state.service = button.dataset.issueService;
  $("scope").value = "brand";
  updateFilters();
  $("filter").value = lookup("services", state.service).brand;
  render();
  $("day-panel").scrollIntoView({block: "start"});
  $("day-details").querySelector("[data-edit]")?.focus({preventScroll: true});
});
$("day-details").addEventListener("click", (event) => {
  const button = event.target.closest("[data-edit]");
  if (button) openEditor("assign", button.dataset.edit);
});
$("editor-cancel").addEventListener("click", () => $("editor").close());
$("editor-unlock").addEventListener("click", async () => {
  if (await request({action: "assign", date: state.date, service: $("editor").dataset.service, people: null},
    "Manual staffing cleared and day regenerated.")) $("editor").close();
});
$("editor-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const dialog = $("editor");
  const change = dialog.dataset.kind === "assign"
    ? {action: "assign", service: dialog.dataset.service, people: selectedValues($("staff"))}
    : {action: "time_off", employee: $("time-person").value, status: $("time-status").value, through: $("time-through").value};
  if (await request({...change, date: state.date}, "Change saved and coverage revalidated.")) dialog.close();
});
$("rule-service").addEventListener("change", renderRule);
$("rule-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const config = structuredClone(state.data.config);
  const service = config.services.find(({id}) => id === $("rule-service").value);
  service.calendar = $("rule-calendar").value;
  service.shift = $("rule-shift").value;
  service.minimum = Number($("rule-minimum").value);
  service.eligible = selectedValues($("rule-eligible"));
  service.daily_min = Object.fromEntries([...document.querySelectorAll("[data-weekday]")]
    .filter((field) => field.value !== "").map((field) => [field.dataset.weekday, Number(field.value)]));
  request({action: "configuration", config}, "Coverage rule saved and roster revalidated.");
});
$("rule-add").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.data) return;
  const config = structuredClone(state.data.config);
  const brand = $("new-rule-brand").value;
  const process = $("new-rule-process").value;
  const id = crypto.randomUUID();
  config.services.push({id, brand, process, calendar: "no_sundays_or_holidays",
    shift: "am", minimum: 1, daily_min: {}, eligible: []});
  if (await request({action: "configuration", config}, "Coverage rule created. Set its eligible employees.")) {
    $("rule-service").value = id;
    renderRule();
    $("rule-eligible").focus();
  }
});
$("rule-remove").addEventListener("click", async () => {
  const id = $("rule-service").value;
  const service = lookup("services", id);
  if (!service || !window.confirm(`Remove the coverage rule for ${serviceName(service)}?`)) return;
  const config = structuredClone(state.data.config);
  config.services = config.services.filter((item) => item.id !== id);
  await request({action: "configuration", config}, "Coverage rule removed.");
});
$("catalog-type").addEventListener("change", () => state.data && updateCatalog(""));
$("catalog-record").addEventListener("change", renderCatalog);
$("catalog-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.data) return;
  const values = new FormData(event.currentTarget);
  const config = structuredClone(state.data.config);
  const type = $("catalog-type").value;
  const existing = $("catalog-record").value;
  const recordName = values.get("record_name").trim();
  let id = existing || crypto.randomUUID();
  if (type === "holidays") {
    id = values.get("holiday_date");
    if (id !== existing && Object.hasOwn(config.holidays, id)) {
      notice("A holiday already exists for that date.", true);
      return;
    }
    if (existing) delete config.holidays[existing];
    config.holidays[id] = recordName;
  } else {
    const record = {id, name: recordName};
    if (type === "employees") {
      Object.assign(record, {pod: values.get("pod"),
        fixed_off: values.getAll("fixed_off"), preferred_off: values.getAll("preferred_off")});
    }
    if (type === "pods") record.lead = values.get("lead") || null;
    config[type] = existing ? config[type].map((item) => item.id === id ? record : item)
      : [...config[type], record];
  }
  if (await request({action: "configuration", config}, "Record saved and coverage revalidated.")) updateCatalog(id);
});
$("catalog-remove").addEventListener("click", async () => {
  const config = structuredClone(state.data.config);
  const type = $("catalog-type").value;
  const id = $("catalog-record").value;
  if (!id) return;
  const blocked = referenceBlock(config, type, id);
  if (blocked) {
    notice(blocked, true);
    return;
  }
  const label = catalogRecords(type).find((record) => record.id === id).name;
  if (!window.confirm(`Remove ${label}?`)) return;
  if (type === "holidays") delete config.holidays[id];
  else config[type] = config[type].filter((record) => record.id !== id);
  await request({action: "configuration", config}, "Record removed and coverage revalidated.");
});
$("config-form").addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    request({action: "configuration", config: JSON.parse($("config-editor").value)}, "Configuration saved and roster revalidated.");
  } catch (error) {
    notice(error.message, true);
  }
});

request();
