# ShipSignal — Privacy Policy

**Effective date:** 28 November 2026
**Developer:** Subhan Abqori
**App:** ShipSignal — Release Readiness for Jira (Atlassian Forge app)

ShipSignal is a read-only Forge app that computes a live release-readiness
score for a Jira project. This policy describes exactly what data the app
accesses and what it does with it. Every statement below reflects the app's
actual implementation, which is open source in this repository.

## Data the app accesses

ShipSignal reads Jira issue data through the Jira REST API using a single
read-only scope, `read:jira-work`. For each issue it reads only these fields:

- issue key and summary
- status (name and status category)
- priority
- issue type
- labels
- due date
- last-updated timestamp
- assignee display name
- fix versions
- issue links (to detect "is blocked by" relationships)

It also lists project keys and names so you can pick a project in the gadget.
The app never writes to Jira and requests no other scopes.

## How the data is used

The data is used solely to compute the release-readiness score (open
blockers, critical issues, overdue issues, and stale in-progress issues) and
to display the result — in the dashboard gadget, in the issue panel, or as a
text summary returned to the Rovo agent / MCP client that invoked the tool.
Requests normally run as the invoking user (`asUser`), so results respect
that user's Jira permissions.

## Storage and retention

**ShipSignal stores nothing.** The app does not use Forge storage, any
database, or any external storage. Issue data is fetched live from Jira,
processed in memory for the duration of a single request, and discarded when
the request finishes. The app keeps no copies of your issues, no user
profiles, and no logs of its own.

## Third parties

ShipSignal sends no data to any third party. It uses no external services,
no analytics, no advertising, and no AI/LLM services. All processing runs
inside Atlassian's Forge platform, and the only network calls the app makes
are to the Jira REST API of your own Atlassian site. Your data is never sold
or shared.

## Security

The app's only permission is `read:jira-work`. It cannot create, edit, or
delete Jira issues, and it cannot access data outside what that scope and
your Jira permissions allow.

## Changes to this policy

If this policy changes, the updated version will be published at this same
URL with a new effective date.

## Contact

Questions or support requests: open an issue in this repository —
https://github.com/Goatleaf12/shipsignal/issues
