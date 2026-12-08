"""Daily allocation and validation for monthly rosters."""

import calendar
from collections import defaultdict, deque
from datetime import date

WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
SHIFTS = {"am": "09:00–13:00", "pm": "13:00–17:00", "eve": "17:00–21:00"}
TIME_OFF = ("Leave", "Comp-off", "Unavailable")
CALENDARS = ("every_day", "no_holidays", "no_sundays_or_holidays")


def month_days(month):
    first = date.fromisoformat(f"{month}-01")
    return [first.replace(day=day).isoformat()
            for day in range(1, calendar.monthrange(first.year, first.month)[1] + 1)]


def index(items):
    return {item["id"]: item for item in items}


class Day:
    def __init__(self, config, day):
        self.day = day
        self.weekday = WEEKDAYS[date.fromisoformat(day).weekday()]
        self.holiday = config["holidays"].get(day)
        self.employees = index(config["employees"])
        self.services = index(config["services"])
        self.time_off = config["time_off"].get(day, {})

    def minimum(self, service):
        rule = service["calendar"]
        if (self.holiday and rule != "every_day") or (
            self.weekday == "sun" and rule == "no_sundays_or_holidays"
        ):
            return 0
        return service["daily_min"].get(self.weekday, service["minimum"])

    def unavailable(self, employee):
        if employee in self.time_off:
            return self.time_off[employee]
        if self.weekday in self.employees[employee]["fixed_off"]:
            return "Weekly off"
        return None

    def preferred_off(self, employee):
        return self.weekday in self.employees[employee]["preferred_off"]


class AssignmentFlow:
    """Maximize covered seats, then minimize assignments on preferred days off."""

    def __init__(self):
        self.graph = defaultdict(list)

    def connect(self, start, end, capacity, cost=0):
        edge = [end, capacity, cost, len(self.graph[end])]
        reverse = [start, 0, -cost, len(self.graph[start])]
        self.graph[start].append(edge)
        self.graph[end].append(reverse)
        return edge

    def solve(self, source, sink):
        while True:
            distance, path = {source: 0}, {}
            queue, queued = deque([source]), {source}
            while queue:
                start = queue.popleft()
                queued.remove(start)
                for edge in self.graph[start]:
                    end, capacity, cost, _ = edge
                    candidate = distance[start] + cost
                    if capacity and candidate < distance.get(end, float("inf")):
                        distance[end], path[end] = candidate, (start, edge)
                        if end not in queued:
                            queue.append(end)
                            queued.add(end)
            if sink not in path:
                return
            node = sink
            while node != source:
                start, edge = path[node]
                edge[1] -= 1
                self.graph[node][edge[3]][1] += 1
                node = start


def generate_day(config, date_string, locks=None):
    context = Day(config, date_string)
    locks = locks or {}
    result = {key: list(locks.get(key, ())) for key in context.services}
    occupied = {(person, context.services[key]["shift"])
                for key, people in locks.items() if key in context.services
                for person in people}
    network = AssignmentFlow()
    candidate_edges = []
    connected_slots = set()
    for key, service in context.services.items():
        minimum = context.minimum(service)
        if key in locks or not minimum:
            continue
        network.connect(("service", key), "sink", minimum)
        for person in service["eligible"]:
            slot = (person, service["shift"])
            if slot in occupied or context.unavailable(person):
                continue
            if slot not in connected_slots:
                network.connect("source", slot, 1, int(context.preferred_off(person)))
                connected_slots.add(slot)
            candidate_edges.append((key, person, network.connect(slot, ("service", key), 1)))
    network.solve("source", "sink")
    for service_id, person, edge in candidate_edges:
        if edge[1] == 0:
            result[service_id].append(person)
    return result


def evaluate_day(config, date_string, assignments):
    context = Day(config, date_string)
    bookings = defaultdict(list)
    for key, service in context.services.items():
        for person in assignments.get(key, []):
            bookings[(person, service["shift"])].append(key)

    rows, employee_work = {}, defaultdict(list)
    for key, service in context.services.items():
        minimum = context.minimum(service)
        issues, warnings, covered = [], [], []
        people = assignments.get(key, [])
        for person in people:
            employee = context.employees.get(person)
            if employee is None:
                issues.append(f"Employee {person} was removed.")
                continue
            employee_work[person].append(key)
            name = employee["name"]
            before = len(issues)
            if person not in service["eligible"]:
                issues.append(f"{name} is no longer eligible.")
            reason = context.unavailable(person)
            if reason:
                issues.append(f"{name} is scheduled during {reason.lower()}.")
            if len(bookings[(person, service["shift"])]) > 1:
                issues.append(f"{name} has overlapping {service['shift'].upper()} assignments.")
            if not minimum:
                issues.append(f"{name} is assigned while the process is closed.")
            if len(issues) == before:
                covered.append(person)
                if context.preferred_off(person):
                    warnings.append(f"{name} is working on a preferred day off.")

        available, blocked = [], []
        if len(covered) < minimum:
            issues.append(f"Coverage short by {minimum - len(covered)} ({len(covered)}/{minimum}).")
            for person in service["eligible"]:
                if person in covered:
                    continue
                reason = context.unavailable(person)
                if not reason and bookings[(person, service["shift"])]:
                    reason = "shift already booked"
                if reason:
                    blocked.append(f"{context.employees[person]['name']} ({reason.lower()})")
                else:
                    available.append(person)
        rows[key] = {"required": minimum, "covered": covered, "people": people,
                     "issues": list(dict.fromkeys(issues)), "warnings": warnings,
                     "available": available, "blocked": blocked}

    statuses = {}
    for person in context.employees:
        statuses[person] = (context.unavailable(person)
                            or ("Working" if employee_work[person] else None)
                            or ("Public holiday" if context.holiday else "Off"))
    return {"holiday": context.holiday, "services": rows, "statuses": statuses,
            "employee_work": dict(employee_work)}
