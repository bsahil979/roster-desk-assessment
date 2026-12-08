"""Fictional staff and accounts for the December 2026 walkthrough."""

DEMO_MONTH = "2026-12"


def sample_configuration():
    names = [
        "Aanya Shah", "Kabir Rao", "Meera Iyer", "Arjun Kapoor", "Tara Sen",
        "Ishaan Mehta", "Riya Das", "Dev Joshi", "Naina Patel", "Aditya Menon",
        "Zoya Khan", "Karan Sethi", "Anika Bose", "Rohan Kulkarni", "Diya Roy",
        "Vikram Nair", "Sara Thomas", "Om Desai", "Maya Bhat", "Neil Verma",
        "Kiara Dutta", "Aarav Soni", "Ira Mukherjee", "Reyansh Singh", "Sana Gill",
        "Vihaan Reddy", "Leena Jain", "Sid Malhotra", "Pari Naik", "Jay Sharma",
        "Alia Sinha", "Manav Goel", "Sia George",
    ]
    brand_names = [
        "Kindred Goods", "Northline Coffee", "Morrow Skin", "Field & Flask",
        "Sundial Studio", "Woven Home", "Juniper Pantry", "Pollen & Paper",
        "Mile Marker", "Habit Form", "Tin Orchard", "Orbit Nutrition",
        "Fernside", "River & Reed", "Banyan Basics", "Brass Finch",
        "Open Meadow", "Hush Kitchen", "Cove Textiles", "Daybreak Tea",
        "Atlas Footwear", "Saltbox Supply", "Bloom Ritual", "Loom Society", "Kite Outdoor",
    ]
    pods = [
        {"id": "pod-1", "name": "Cedar", "lead": "e01"},
        {"id": "pod-2", "name": "Maple", "lead": "e06"},
        {"id": "pod-3", "name": "Olive", "lead": "e11"},
        {"id": "pod-4", "name": "Willow", "lead": "e16"},
    ]
    employees = []
    for i, name in enumerate(names):
        employees.append({
            "id": f"e{i + 1:02}", "name": name, "pod": f"pod-{i // 5 + 1 if i < 20 else (i - 20) % 4 + 1}",
            "fixed_off": ["sun"] if i < 20 and i % 5 not in (1, 3) else [],
            "preferred_off": ["sun"] if i < 20 and i % 5 in (1, 3) else ["sat"] if i >= 20 else [],
        })
    brands = [{"id": f"b{i + 1:02}", "name": name} for i, name in enumerate(brand_names)]
    processes = [
        {"id": "cs", "name": "Customer Support"},
        {"id": "acc", "name": "Abandoned Cart"},
        {"id": "ndr", "name": "Non-Delivery Reports"},
        {"id": "retention", "name": "Retention"},
    ]
    services = []

    def add(brand, process, employees, shift, operating, minimum=1, daily=None):
        services.append({"id": f"{brand}-{process}", "brand": brand, "process": process,
                         "eligible": employees, "shift": shift, "calendar": operating,
                         "minimum": minimum, "daily_min": daily or {}})

    closed = "no_sundays_or_holidays"
    for i in range(20):
        brand, person = brands[i]["id"], [employees[i]["id"]]
        cs_rule = {1: "every_day", 3: "no_holidays"}.get(i % 5, closed)
        add(brand, "cs", person, "am", cs_rule)
        add(brand, ["acc", "retention", "ndr"][i % 3], person, "pm", closed)

    multi = [
        ("b21", ["e21", "e22", "e23"]),
        ("b22", ["e24", "e25", "e26"]),
        ("b23", ["e27", "e28", "e29"]),
        ("b24", ["e30", "e31"]),
        ("b25", ["e32", "e33"]),
    ]
    for brand, people in multi:
        # A shared support pool plus distinct primary responsibility for other processes.
        add(brand, "cs", people[:2], "am", "every_day", daily={"mon": 2} if len(people) == 3 else {})
        add(brand, "ndr", people[-1:], "pm", "no_holidays")
        if len(people) == 3:
            add(brand, "acc", people[1:2], "pm", closed)
    add("b25", "retention", ["e32", "e21"], "eve", closed)

    return {"pods": pods, "employees": employees, "brands": brands, "processes": processes,
            "services": services, "holidays": {"2026-12-25": "Christmas Day"},
            "time_off": {"2026-12-09": {"e30": "Comp-off"}, "2026-12-16": {"e33": "Leave"}}}
