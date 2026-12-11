# Grill: live site-health check
Date: 2026-12-11

## Intent
On Admin → Health, Check now should show which site is being checked. The existing 7/16 bar moves while every row stays Unknown, so the run feels frozen.

## Constraints
- Last status stays on rows the run has not reached. Only the active row switches to a loading state. Finished sites update in place.
- Copy is ru/uk/en. A broken check still must not change search behavior (FR-REL-004).
- Do not abort an in-flight page load.

## Key decisions
- Decision: muted “In queue” beside the old status. Reason: a long single site otherwise looks identical to a frozen table. Alternative considered: leave waiting rows pixel-identical.
- Decision: active row is a spinner, “Checking”, elapsed seconds, and a highlight; the bar names the site and the seconds. Reason: the live site must be obvious without scrolling and without a fake ETA. Alternative considered: spinner only, or site name only in the bar.
- Decision: Cancel finishes the current site, writes its result, then stops. The control reads “Stopping…” until that return. Reason: the shop has already been hit. Alternative considered: abandon the current load and write nothing.
- Decision: no Cancel on a one-site run. Reason: that site is already the current site, so Cancel would only change the label. Alternative considered: show Cancel anyway.
- Decision: the same live states apply to the hourly automatic run while Health is open, via a slow idle poll. Reason: a run that starts without a click is the same work. Alternative considered: only the run started by Check now in this visit.
- Decision: a summary line stays for the rest of the visit (“Checked N sites” or “Stopped after done / total”). Reason: the bar currently vanishes at the end. Alternative considered: remove the bar immediately, or a toast.
- Decision: each row has Check, which starts a one-site run and disables the other actions until it finishes. An explicit click checks a turned-off site and does not enable it. Check now still skips turned-off sites. Reason: the user added this after the full-run boundary. Alternative considered: hide Check on turned-off sites, or enable the site first.

## Surfaced assumptions
- One health run is shared by every admin. A second click joins that run.
- Elapsed time uses the server timestamp of the current site so a poll does not reset the counter.
- The summary is not shown again after a reload or after leaving Health.
- Paused-but-enabled sites remain in a full run, and their existing red/yellow outcome is unchanged.
- A full run whose snapshot has one site is not cancelable, same as a row Check.

## Open questions

## Out of scope
Time-remaining estimate, sound, toast, reordering rows, a screenshot viewer, a health badge on other pages, aborting the in-flight request, changing Healthy / Degraded / Down, changing the hourly schedule.
