# ShipSignal — Release Readiness for Jira

ShipSignal answers one question with evidence: **"Is this project ready to ship?"**

It computes a live release-readiness score (0–100) for any Jira project from the
issues themselves — open blockers, critical (Highest/High priority) work,
overdue issues, and in-progress issues that have gone stale — and shows the
score where teams already work:

- **Dashboard gadget** — score, verdict, risk counts, and the offending issues
  with links, pinned to any Jira dashboard.
- **Issue panel** — on every issue, whether *this* issue is a blocker,
  critical, overdue, or stale, plus its project's overall score.
- **Rovo MCP tools** (`rovo:mcp`) — the same computation exposed as agent
  tools (`get-release-readiness`, `list-stale-issues`, `list-blockers`), so a
  Rovo agent or any MCP-compatible client can ask "is ENG ready to ship?" and
  get the score *and* the blocking evidence, not a vibe.

Built for **Atlassian Codegeist 2026** (category: Apps for Software Teams;
bonus: Best app with Atlassian MCP). Pure Forge — no external services, no
paid APIs, no Forge LLM modules. It runs entirely on the Jira REST API with a
single read-only scope (`read:jira-work`).

## How the score works

The score starts at 100 and loses points per open issue in each risk class,
with a per-class cap so no single class can zero the score on its own:

| Risk class | Definition | Penalty |
|---|---|---|
| Blocker | Issue type `Blocker`, label `blocker`, or an open "is blocked by" link | −15 each, cap −45 |
| Critical | Priority `Highest` or `High` | −8 each, cap −24 |
| Overdue | Due date in the past | −6 each, cap −18 |
| Stale | In Progress and not updated for > N days (default 7, configurable) | −3 each, cap −13 |

An issue in several classes deducts in each of them. If any blocker is open,
the score is capped at 79 — a project with open blockers can never be "Ready".

Verdicts: **≥ 80 Ready · 60–79 Nearly ready · 40–59 At risk · < 40 Not ready.**

The engine (`src/scoring.js`) is a set of pure functions with no Forge
imports, shared by the gadget, the panel, and the MCP tools — so every
surface always agrees. It is covered by unit tests (`npm test`).

## How it works

- **Data:** `POST /rest/api/3/search/jql` (enhanced JQL search) with
  `nextPageToken` pagination, capped at 500 most-recently-updated issues per
  analysis. Optionally scoped to one fix version (`fixVersion = "..."`).
- **Auth:** requests run `asUser()` first, so results respect the invoking
  user's Jira permissions; on 401/403 they retry `asApp()` so MCP tools also
  work from third-party clients without a consent entry.
- **Frontend:** Custom UI in vanilla JS (no framework), bundled with esbuild
  into self-contained static files — no CDN, works inside the Forge iframe
  sandbox.
- **Scope:** `read:jira-work` only. The app never writes to Jira.

## Install / run

Prerequisites: Node.js 20+, Forge CLI (`npm install -g @forge/cli`), an
Atlassian Cloud site with Jira, and an Atlassian API token for the CLI.

```bash
npm install          # official npm registry only
npm run build        # bundle the Custom UI into static/*/build
npm test             # scoring-engine unit tests (node:test, no network)
forge login          # email + API token
# Set the real app id in manifest.yml (app.id) — `forge create` generates one;
# the all-zero id in this repo is a placeholder.
forge deploy
forge install        # pick Jira, confirm the read:jira-work scope
```

Then in Jira: add the **ShipSignal Release Readiness** gadget to a dashboard
(use *Configure* to pin a project key, an optional fix version, and the stale
threshold — or just pick a project in the gadget), open any issue to see the
ShipSignal panel, or add the ShipSignal MCP tools to a Rovo agent in Rovo
Studio (Connected apps → ShipSignal).

## Configuration

| Setting | Where | Default |
|---|---|---|
| Project key | Gadget Configure, or the in-gadget picker | — |
| Fix version | Gadget Configure (optional) | whole project |
| Stale threshold | Gadget Configure / MCP `staleDays` input | 7 days |

## Project layout

```
manifest.yml          Forge manifest: gadget, issue panel, rovo:mcp + actions
src/scoring.js        Pure scoring engine (normalizeIssue, computeReadiness, assessIssue)
src/jira.js           Jira REST helpers (enhanced JQL search, asUser→asApp fallback)
src/index.js          Resolver for the gadget + panel
src/mcp.js            MCP action functions (text summaries for agents)
static/gadget/        Dashboard gadget Custom UI (vanilla JS + @forge/bridge)
static/panel/         Issue panel Custom UI
test/scoring.test.js  Unit tests for the scoring engine
build.mjs             esbuild bundling for the Custom UI
```

## AI tools disclosure

This project was built with AI assistance (Muse, an AI agent, under the
direction of the author): code generation, documentation, and test writing
were AI-assisted and then reviewed, executed, and verified by the author
(unit tests pass, manifest validated, build verified locally). No AI/LLM
calls happen at runtime — the app itself contains no LLM modules and makes
no external network calls beyond the Jira REST API.

## License

MIT
