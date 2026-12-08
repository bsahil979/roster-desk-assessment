"""Serve the roster workspace and persist drafts in SQLite."""

import argparse
import json
import mimetypes
import re
import sqlite3
from contextlib import closing
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from roster import CALENDARS, SHIFTS, TIME_OFF, WEEKDAYS, evaluate_day, generate_day, index, month_days
from sample_data import DEMO_MONTH, sample_configuration

ROOT = Path(__file__).resolve().parent
ASSETS = {"/": "index.html", "/app.js": "app.js", "/style.css": "style.css"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def checked_date(value):
    require(isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value), "Use YYYY-MM-DD.")
    return date.fromisoformat(value).isoformat()


def unique_strings(values, allowed, label):
    require(isinstance(values, list), f"{label} must be a list.")
    require(all(isinstance(value, str) and value in allowed for value in values), f"Invalid {label}.")
    require(len(values) == len(set(values)), f"{label} contains duplicates.")


def validate_configuration(config):
    catalogs = {}
    for collection in ("pods", "employees", "brands", "processes", "services"):
        rows = config.get(collection)
        require(isinstance(rows, list), f"Enter a list for {collection}.")
        for row in rows:
            require(isinstance(row, dict), f"Invalid entry in {collection}.")
            require(isinstance(row.get("id"), str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", row["id"]),
                    f"Invalid ID in {collection}.")
            if collection != "services":
                require(isinstance(row.get("name"), str) and row["name"].strip(),
                        f"Name required for {row['id']}.")
        catalogs[collection] = index(rows)
        require(len(catalogs[collection]) == len(rows), f"Duplicate IDs in {collection}.")

    employees = catalogs["employees"]
    for person in employees.values():
        require(person["pod"] in catalogs["pods"], f"Unknown pod for {person['name']}.")
        unique_strings(person["fixed_off"], WEEKDAYS, "fixed off days")
        unique_strings(person["preferred_off"], WEEKDAYS, "preferred off days")
    for pod in catalogs["pods"].values():
        if pod["lead"] is not None:
            require(pod["lead"] in employees and employees[pod["lead"]]["pod"] == pod["id"],
                    f"The lead of {pod['name']} must belong to the pod.")

    pairs = set()
    for service in catalogs["services"].values():
        brand, process = service["brand"], service["process"]
        require(brand in catalogs["brands"] and process in catalogs["processes"],
                f"Unknown brand or process for {service['id']}.")
        require((brand, process) not in pairs, "Use one rule for each brand and process combination.")
        pairs.add((brand, process))
        require(service["shift"] in SHIFTS and service["calendar"] in CALENDARS,
                f"Invalid shift or calendar for {service['id']}.")
        unique_strings(service["eligible"], employees, "eligible employees")
        overrides = service["daily_min"]
        require(isinstance(overrides, dict) and all(day in WEEKDAYS for day in overrides),
                f"Invalid weekday override for {service['id']}.")
        for minimum in [service["minimum"], *overrides.values()]:
            require(type(minimum) is int and minimum >= 0, "Coverage minimums must be whole numbers ≥ 0.")

    for day, name in config["holidays"].items():
        checked_date(day)
        require(isinstance(name, str) and name.strip(), "Enter a holiday name.")
    for day, people in config["time_off"].items():
        checked_date(day)
        require(isinstance(people, dict) and all(person in employees and status in TIME_OFF
                                                for person, status in people.items()),
                f"Invalid time off for {day}.")


def empty_draft():
    return {"assignments": {}, "locks": {}}


def load_draft(connection, month):
    row = connection.execute("SELECT payload FROM roster WHERE month=?", (month,)).fetchone()
    return json.loads(row[0]) if row else empty_draft()


def store_draft(connection, month, draft):
    connection.execute("INSERT OR REPLACE INTO roster VALUES (?, ?)", (month, json.dumps(draft)))


def initialize(path):
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.execute("CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, revision INTEGER, payload TEXT)")
        connection.execute("CREATE TABLE IF NOT EXISTS roster (month TEXT PRIMARY KEY, payload TEXT)")
        config = sample_configuration()
        cursor = connection.execute("INSERT OR IGNORE INTO settings VALUES (1, 0, ?)", (json.dumps(config),))
        if cursor.rowcount:
            draft = empty_draft()
            draft["assignments"] = {day: generate_day(config, day) for day in month_days(DEMO_MONTH)}
            store_draft(connection, DEMO_MONTH, draft)


def view(config, draft, days, revision):
    return {
        "revision": revision, "config": config, "shifts": SHIFTS, "locks": draft["locks"],
        "days": {day: evaluate_day(config, day, draft["assignments"].get(day, {}))
                 for day in days},
        "generated": list(draft["assignments"]),
    }


def edit(config, draft, days, body):
    action = body["action"]
    if action == "configuration":
        require(isinstance(body["config"], dict), "Enter a configuration object.")
        validate_configuration(body["config"])
        return body["config"]

    if action == "generate":
        targets = [body["date"]] if body.get("date") else days
        require(all(day in days for day in targets), "Select a date in this month.")
        for day in targets:
            draft["assignments"][day] = generate_day(config, day, draft["locks"].get(day))
        return config

    day = body["date"]
    require(day in days, "Select a date in this month.")
    if action == "time_off":
        person, status = body["employee"], body["status"]
        require(person in index(config["employees"]), "Select an employee.")
        require(status in (*TIME_OFF, ""), "Select a time-off status.")
        start = date.fromisoformat(day)
        end = date.fromisoformat(checked_date(body.get("through") or day))
        duration = (end - start).days + 1
        require(1 <= duration <= 366, "Time off must span 1 to 366 days.")
        for offset in range(duration):
            target = (start + timedelta(days=offset)).isoformat()
            if status:
                config["time_off"].setdefault(target, {})[person] = status
            elif target in config["time_off"]:
                people = config["time_off"][target]
                people.pop(person, None)
                if not people:
                    del config["time_off"][target]
    elif action == "assign":
        service = body["service"]
        require(service in index(config["services"]), "Select a brand and process.")
        people = body["people"]
        if people is None:
            draft["locks"].get(day, {}).pop(service, None)
            if not draft["locks"].get(day):
                draft["locks"].pop(day, None)
            draft["assignments"][day] = generate_day(config, day, draft["locks"].get(day))
        else:
            unique_strings(people, index(config["employees"]), "selected employees")
            if day not in draft["assignments"]:
                draft["assignments"][day] = generate_day(config, day, draft["locks"].get(day))
            draft["locks"].setdefault(day, {})[service] = people
            draft["assignments"][day][service] = people
    else:
        raise ValueError("Unknown edit.")
    return config


class RosterHandler(BaseHTTPRequestHandler):
    def send_json(self, data, status=200):
        encoded = json.dumps(data).encode("utf-8")
        self.write_response(encoded, "application/json; charset=utf-8", status)

    def write_response(self, content, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        target = urlsplit(self.path)
        if target.path == "/api/roster":
            self.roster_request(parse_qs(target.query).get("month", [DEMO_MONTH])[0])
        elif target.path in ASSETS:
            asset = ROOT / "static" / ASSETS[target.path]
            self.write_response(asset.read_bytes(), mimetypes.guess_type(asset)[0] + "; charset=utf-8")
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path != "/api/roster":
            self.send_error(404)
            return
        try:
            require(self.headers.get_content_type() == "application/json", "Send edits as JSON.")
            size = int(self.headers.get("Content-Length", 0))
            require(0 < size <= 1_000_000, "Invalid request size.")
            body = json.loads(self.rfile.read(size))
            require(isinstance(body, dict), "Send an object.")
            self.roster_request(body["month"], body)
        except (ValueError, KeyError, TypeError) as error:
            self.send_json({"error": str(error)}, 400)

    def roster_request(self, month, body=None):
        try:
            require(isinstance(month, str) and re.fullmatch(r"\d{4}-\d{2}", month), "Use YYYY-MM for the month.")
            days = month_days(month)
            with closing(sqlite3.connect(self.server.db_path)) as connection, connection:
                connection.execute("BEGIN IMMEDIATE" if body is not None else "BEGIN")
                revision, payload = connection.execute("SELECT revision, payload FROM settings WHERE id=1").fetchone()
                config, draft = json.loads(payload), load_draft(connection, month)
                if body is not None:
                    if revision != body.get("revision"):
                        self.send_json({"error": "The roster changed in another session. Refresh and try again."}, 409)
                        return
                    config = edit(config, draft, days, body)
                    revision += 1
                    connection.execute("UPDATE settings SET revision=?, payload=? WHERE id=1", (revision, json.dumps(config)))
                    store_draft(connection, month, draft)
                response = view(config, draft, days, revision)
            self.send_json(response)
        except (ValueError, KeyError, TypeError, AttributeError) as error:
            self.send_json({"error": str(error)}, 400)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "roster.sqlite3")
    args = parser.parse_args()
    args.db.parent.mkdir(parents=True, exist_ok=True)
    initialize(args.db)
    with ThreadingHTTPServer((args.host, args.port), RosterHandler) as server:
        server.db_path = args.db
        print(f"Roster Desk running at http://{args.host}:{args.port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
