# ShipSignal skill — release readiness for Jira, via MCP

Use this skill when a user asks whether a Jira project or release is ready to
ship, what is blocking a release, or which work has gone stale. ShipSignal is
a Forge app (Jira Cloud) that computes one evidence-backed readiness score
from live issue data and exposes it as three MCP tools. It is read-only: it
never writes to Jira.

## Tools

All three tools take a Jira project key (for example `ENG`). They return plain
text: a score plus the named issues behind it. Always quote the score together
with at least the blocker list — a bare number is not an answer.

### `get-release-readiness`
- Inputs: `projectKey` (required), `fixVersion` (optional — scope the score
  to one release, for example `2.4.0`), `staleDays` (optional, default 7).
- Answers "is this project ready to ship?" with a score 0–100, a verdict, per-
  class counts, and the open blockers, overdue issues, and stale in-progress
  issues behind the score.
- If the user asks about a specific release, always pass `fixVersion`.

### `list-stale-issues`
- Inputs: `projectKey` (required), `staleDays` (optional, default 7).
- Lists in-progress issues untouched for more than `staleDays` days, with how
  many days each has been untouched and who is assigned. Use when the user asks
  what is stuck, quiet, or "gone stale".

### `list-blockers`
- Input: `projectKey` (required).
- Lists the open blockers in the project. A blocker is an issue of type
  Blocker, an issue labelled `blocker`, or an issue with an open
  "is blocked by" link. Use when the user asks "what is blocking the release?"

## The scoring model (so you can explain a score)

The score starts at 100 and loses points per open issue in each risk class,
with a per-class cap:

| Risk class | Deduction | Cap |
|---|---|---|
| Open blocker | −15 each | −45 |
| Critical (Highest/High priority) | −8 each | −24 |
| Overdue (due date passed) | −6 each | −18 |
| Stale in-progress (untouched > staleDays) | −3 each | −13 |

An issue in several classes deducts in each of them. One hard rule sits on
top: **if any blocker is open, the score is capped at 79** — a project with
open blockers can never be called "Ready".

Verdicts: **≥ 80 Ready**, **60–79 Nearly ready**, **40–59 At risk**,
**< 40 Not ready**.

## How to answer

1. Call `get-release-readiness` for the project (add `fixVersion` if the user
   named a release). If the score is below 80, the blockers and overdue/stale
   lists in the tool output are the reason — name them, with keys and
   assignees, instead of restating the score.
2. If the user asks what to do next, the highest-leverage action is always
   the open blockers first (each one costs up to 15 points and caps the score
   at 79), then overdue work, then stale in-progress items.
3. If the tool says the project has more issues than the analysis cap, say so:
   the score covers the 500 most recently updated issues.

## Limits

- The app reads Jira data with the single `read:jira-work` scope and stores
  no personal data. It cannot create, update, or transition issues, and it
  cannot see issues the invoking user has no permission to see.
- `staleDays` below 1 falls back to 7; above 365 it is clamped to 365.
