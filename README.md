# Roster Desk

Roster Desk is a browser-based Smart Roster Management System for monthly operations planning. The workspace opens on a December 2026 draft with 33 fictional employees across four pods, 25 brands, and four process types. Twenty brands have one dedicated employee, and five have teams of two or three.

## Run locally

Use Python 3.10 or newer. The application uses the Python standard library and requires no environment variables.

```powershell
python app.py
```

Open [Roster Desk](http://127.0.0.1:8000). The first launch creates `data/roster.sqlite3`. Use `--port` to change the port or `--db` to use a separate database.

```powershell
python -m unittest -v
node --check static/app.js
```

## Deploy the assessment demo

The included `render.yaml` creates a Render Free web service. In Render, create a Blueprint from the GitHub repository containing this project. The Blueprint runs the test suite during the build and starts the application on Render's assigned port.

Use fictional data in the public demo. On Render Free, SQLite changes reset when the service spins down, restarts, or redeploys. The next launch reseeds the sample data. To keep changes across restarts on a paid Render service, attach a persistent disk and pass its SQLite path via `--db`.

## Walkthrough

1. Open December 2026 and click **Generate month**. Switch between Company, Pod, Brand, Process, and Employee views. In Brand view, compare Kindred Goods and Northline Coffee on a Sunday or on December 25. Northline’s support queue stays open while its afternoon process closes.
2. Expand **Monthly coverage issues** and review the December 16 issue. The link opens **Kite Outdoor** on the affected date. Sia George’s planned leave leaves its Non-Delivery Reports queue short. Kite's Customer Support still has enough staff.
3. In the **Kindred Goods** brand view, choose December 10. Click **Edit time off**, choose Aanya Shah, and enter **Leave**. Both of her scheduled processes immediately show a coverage gap. **Regenerate day** keeps the gaps visible while the staffing pool has no available backup.
4. Open **Configuration** and add Maya Bhat to the eligible pool for both Kindred Goods processes to model a cross-trained backup. Maya already has morning and afternoon commitments on December 10. Save the rules and inspect the day to see why she cannot immediately cover either shift. Clear Aanya’s leave and regenerate December 10 to restore coverage.
5. To see an available backup resolve a change, open **Atlas Footwear** on December 10 and mark Kiara Dutta unavailable. The shared morning support process lists Aarav Soni as a backup. Regenerate the day to assign Aarav. Atlas needs two support employees on Mondays, so the same absence would leave Monday short.

Use **Edit staffing** on a day detail to override a process’s staffing. Overrides stay in place when a date or month is regenerated. **Use automatic staffing** clears an override and regenerates that date. Use **Edit time off** to record approved leave, comp-off, or unavailability starting on the selected day. Set **Through date** for an inclusive range, including across a month boundary. Editing time off revalidates saved drafts, and regeneration reassigns automatic staffing when there is an eligible replacement.

In **Configuration**, use **Manage team and calendars** to add or maintain employees, brand names, process names, pods, pod leads, weekly offs, and holidays. Use **Add a coverage rule** to connect a brand and process, then configure the eligible employees, operating calendar, and shifts. A new rule starts with a minimum of one employee on its working days. This intentionally exposes an unmet requirement until the manager sets its staffing pool.

## Submission approach note

Roster Desk stores staffing pools, operating calendars, employee availability, and roster drafts in SQLite. A deterministic solver calculates coverage across each day’s shift blocks, and a separate validator rechecks saved staffing whenever availability or coverage rules change. Managers can review affected processes in the monthly issue list, regenerate one day, and retain manual assignments.

## Recording outline

| Elapsed time | Show on screen |
| --- | --- |
| 0:00–0:40 | Introduce the fictional sample data, generate December, and switch between company and pod views. |
| 0:40–1:20 | Compare Kindred Goods and Northline Coffee on December 25 in the brand view. |
| 1:20–2:00 | Open **Monthly coverage issues** and review Kite Outdoor's existing gap. |
| 2:00–3:00 | Mark Aanya Shah on leave for December 10, inspect both affected processes, and regenerate that date. |
| 3:00–3:40 | Show the eligible backup on Atlas Footwear and regenerate its affected day. |

## Approach and assumptions

| Assessment question | Implementation |
| --- | --- |
| How are the entities and relationships modeled? | Employees belong to a pod. Each pod can reference one of its employees as lead. A brand and process pair has a coverage rule, a shift block, and a pool of eligible employees. The same employee can be eligible for several pairs. |
| How is a roster generated and checked? | For each date, the scheduler computes demand from the operating calendar, holiday list, and weekday minimum. A min-cost max-flow calculation places as many eligible, available employees into required seats as possible. Each employee can fill one seat in each shift block. Among equally complete schedules it minimizes shifts on preferred days off. Validation separately checks the saved assignments against the current rules. |
| How does staffing differ between single- and multi-employee brands? | A single employee can cover multiple processes in separate blocks. Multi-employee brands have process-specific eligibility pools. Some pools overlap and include enough staff for multiple seats. |
| What happens if a sole eligible employee is away? | The affected processes each list their uncovered seats and why the employee is unavailable. The manager can adjust the staffing pool and replan the date after arranging a qualified backup. |
| How are incompatible constraints handled? | Fixed weekly offs, approved time off, eligibility, and shift capacity are hard constraints for automatic scheduling. The validator identifies unavailable or double-booked staff, assignments to closed processes, uncovered seats, and preferred-day exceptions. It lists eligible people with a free shift when available. |
| What stays under manager control? | Managers edit calendars, staffing pools, approved time off, and manual assignments. Changes revalidate the existing draft immediately. Explicit day or month regeneration lets managers choose when to replace automatic assignments. |
| What changes if the company doubles in size? | Benchmark generation at the new size and paginate the monthly views. For shared operation, add authentication and roles, audit history, and move from a single SQLite database to a managed relational database. |
| What would one more week add? | Add a weekly rest quota and fairness rules across dates, then support variable shift times and show alternative plans when two process requirements compete for the same coverage. |

AM, PM, and evening are three consecutive, non-overlapping four-hour blocks. Each brand/process rule uses one block per day. Zero demand closes the process for that day. Fixed weekly offs repeat by weekday. Preferred days are soft constraints, and the scheduler does not enforce a separate weekly rest quota. A public holiday affects demand according to the process calendar. Staff who cannot work that date can be marked unavailable. A staffing gap in one process never counts as coverage for another.

### Project layout

- `roster.py` defines demand, automatic allocation, and independent validation.
- `sample_data.py` builds the December walkthrough dataset.
- `app.py` serves the browser interface and JSON API and stores configuration and drafts in SQLite.
- `static/` contains the user interface.

The public application URL, GitHub repository link, recorded walkthrough, and LinkedIn link are submission deliverables. The demo starts with fictional data and allows reviewers to try roster edits.
