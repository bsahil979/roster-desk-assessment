import unittest

from app import edit, empty_draft
from roster import evaluate_day, generate_day, month_days
from sample_data import sample_configuration


class RosterScenarios(unittest.TestCase):
    def setUp(self):
        self.config = sample_configuration()
        self.day = "2026-12-10"

    def test_flow_reassigns_a_flexible_employee_to_cover_two_processes(self):
        services = [
            {**self.config["services"][0], "id": "flexible", "eligible": ["e01", "e02"]},
            {**self.config["services"][0], "id": "sole", "eligible": ["e01"]},
        ]
        self.config["services"] = services
        self.assertEqual(generate_day(self.config, self.day), {"flexible": ["e02"], "sole": ["e01"]})

    def test_holiday_calendar_can_differ_within_one_brand(self):
        holiday = "2026-12-25"
        roster = generate_day(self.config, holiday)
        rows = evaluate_day(self.config, holiday, roster)["services"]
        self.assertEqual(rows["b02-cs"]["covered"], ["e02"])
        self.assertEqual(rows["b02-retention"]["required"], 0)

    def test_leave_creates_a_gap_in_each_process_for_a_sole_employee(self):
        roster = generate_day(self.config, self.day)
        self.config["time_off"][self.day] = {"e01": "Leave"}
        view = evaluate_day(self.config, self.day, roster)
        for service in ("b01-cs", "b01-acc"):
            row = view["services"][service]
            self.assertEqual(row["covered"], [])
            self.assertIn("Coverage short by 1 (0/1).", row["issues"])
            self.assertEqual(row["blocked"], ["Aanya Shah (leave)"])
        self.assertEqual(view["statuses"]["e01"], "Leave")

    def test_eligible_backup_is_selected_after_regeneration(self):
        original = generate_day(self.config, self.day)
        self.assertEqual(original["b21-cs"], ["e21"])
        self.config["time_off"][self.day] = {"e21": "Unavailable"}
        self.assertEqual(evaluate_day(self.config, self.day, original)["services"]["b21-cs"]["available"], ["e22"])
        self.assertEqual(generate_day(self.config, self.day)["b21-cs"], ["e22"])

    def test_manual_overlap_is_kept_and_flagged_on_both_processes(self):
        service = next(row for row in self.config["services"] if row["id"] == "b02-cs")
        service["eligible"].append("e01")
        locks = {"b01-cs": ["e01"], "b02-cs": ["e01"]}
        roster = generate_day(self.config, self.day, locks)
        rows = evaluate_day(self.config, self.day, roster)["services"]
        for key, people in locks.items():
            self.assertEqual(roster[key], people)
            self.assertEqual(rows[key]["covered"], [])
            self.assertTrue(any("overlapping" in issue for issue in rows[key]["issues"]))

    def test_coverage_takes_priority_over_a_preferred_day_off(self):
        sunday = "2026-12-06"
        roster = generate_day(self.config, sunday)
        row = evaluate_day(self.config, sunday, roster)["services"]["b02-cs"]
        self.assertEqual(row["covered"], ["e02"])
        self.assertFalse(row["issues"])
        self.assertTrue(row["warnings"])

    def test_month_length_includes_leap_day(self):
        self.assertEqual(month_days("2028-02")[-1], "2028-02-29")

    def test_time_off_range_updates_both_months_and_preserves_other_employees(self):
        draft = empty_draft()
        december = month_days("2026-12")
        change = {"action": "time_off", "date": "2026-12-30", "through": "2027-01-02",
                  "employee": "e01", "status": "Comp-off"}
        self.config["time_off"]["2026-12-31"] = {"e02": "Leave"}
        edit(self.config, draft, december, change)
        self.assertEqual(evaluate_day(self.config, "2027-01-02", {})["statuses"]["e01"], "Comp-off")
        self.assertNotIn("2027-01-03", self.config["time_off"])
        edit(self.config, draft, december, {**change, "status": ""})
        self.assertNotIn("2027-01-02", self.config["time_off"])
        self.assertEqual(self.config["time_off"]["2026-12-31"], {"e02": "Leave"})

    def test_reversed_time_off_range_does_not_change_configuration(self):
        with self.assertRaisesRegex(ValueError, "span 1 to 366 days"):
            edit(self.config, empty_draft(), month_days("2026-12"),
                 {"action": "time_off", "date": self.day, "through": "2026-12-09",
                  "employee": "e01", "status": "Leave"})
        self.assertNotIn(self.day, self.config["time_off"])


if __name__ == "__main__":
    unittest.main()
