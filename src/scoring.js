/**
 * ShipSignal scoring engine.
 *
 * Pure functions only: no Forge imports, no I/O, no Date.now() unless the
 * caller passes `now`. This keeps the release-readiness logic unit-testable
 * with plain `node --test` and reusable from the resolver, the MCP actions,
 * and the issue panel.
 *
 * Scoring model (documented in README.md):
 *   score starts at 100 and loses points per open issue in each risk class,
 *   with a per-class cap so no single class can zero the score on its own:
 *     - blockers:            -15 each, cap -45
 *     - critical (Highest/High priority): -8 each, cap -24
 *     - overdue (due date passed):        -6 each, cap -18
 *     - stale in-progress (not updated for > staleDays): -3 each, cap -13
 *   An issue can belong to several classes and then deducts in each of them.
 *   If any blocker is open, the score is capped at 79: a project with open
 *   blockers can never be "Ready".
 *
 * Verdict bands: >= 80 Ready, 60-79 Nearly ready, 40-59 At risk, < 40 Not ready.
 */

export const DEFAULT_STALE_DAYS = 7;

const PENALTIES = {
  blocker: { perIssue: 15, cap: 45 },
  critical: { perIssue: 8, cap: 24 },
  overdue: { perIssue: 6, cap: 18 },
  stale: { perIssue: 3, cap: 13 },
};

const BLOCKER_SCORE_CAP = 79;
const DAY_MS = 24 * 60 * 60 * 1000;

const CRITICAL_PRIORITIES = new Set(['highest', 'high']);

/**
 * Normalize a raw Jira REST issue (from /rest/api/3/search/jql or
 * /rest/api/3/issue/{key}) into the flat shape the scorer works with.
 * Tolerates missing fields so partial API responses never crash scoring.
 */
export function normalizeIssue(raw) {
  const fields = raw?.fields ?? {};
  const statusCategory = fields.status?.statusCategory?.key ?? 'new';
  const issuelinks = Array.isArray(fields.issuelinks) ? fields.issuelinks : [];

  // An issue is "blocked" when an unresolved issue has a "Blocks" link to it.
  // In the REST payload that shows up as an inward link whose type name is
  // "Blocks" and whose inwardIssue is not in the Done category.
  const blockedByOpen = issuelinks.some((link) => {
    const typeName = (link?.type?.name ?? '').toLowerCase();
    const inward = link?.inwardIssue;
    if (!inward || typeName !== 'blocks') return false;
    const blockerCategory = inward.fields?.status?.statusCategory?.key;
    // If the blocking issue's status is unknown, assume it still blocks.
    return blockerCategory !== 'done';
  });

  return {
    key: raw?.key ?? '',
    summary: fields.summary ?? '',
    statusName: fields.status?.name ?? 'Unknown',
    statusCategory,
    priority: fields.priority?.name ?? null,
    issuetype: fields.issuetype?.name ?? null,
    labels: Array.isArray(fields.labels) ? fields.labels : [],
    dueDate: fields.duedate ?? null,
    updated: fields.updated ?? null,
    assignee: fields.assignee?.displayName ?? null,
    fixVersions: Array.isArray(fields.fixVersions)
      ? fields.fixVersions.map((v) => v?.name).filter(Boolean)
      : [],
    blockedByOpen,
  };
}

function isOpen(issue) {
  return issue.statusCategory !== 'done';
}

function isBlocker(issue) {
  if ((issue.issuetype ?? '').toLowerCase() === 'blocker') return true;
  if (issue.labels.some((label) => String(label).toLowerCase() === 'blocker')) return true;
  return issue.blockedByOpen === true;
}

function isCritical(issue) {
  return CRITICAL_PRIORITIES.has((issue.priority ?? '').toLowerCase());
}

function daysBetween(fromMs, toMs) {
  return Math.floor((toMs - fromMs) / DAY_MS);
}

function parseDateOnly(dateString) {
  // Jira duedate is a date-only string (YYYY-MM-DD). Parse as UTC midnight so
  // "overdue" flips at the start of the day after the due date.
  if (!dateString) return null;
  const ms = Date.parse(`${dateString}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

function parseTimestamp(ts) {
  if (!ts) return null;
  const ms = Date.parse(ts);
  return Number.isNaN(ms) ? null : ms;
}

function summarize(issue, extra = {}) {
  return {
    key: issue.key,
    summary: issue.summary,
    status: issue.statusName,
    priority: issue.priority,
    assignee: issue.assignee,
    ...extra,
  };
}

export function verdictForScore(score) {
  if (score >= 80) return 'Ready';
  if (score >= 60) return 'Nearly ready';
  if (score >= 40) return 'At risk';
  return 'Not ready';
}

/**
 * Assess a single normalized issue. Used by the issue panel and by
 * computeReadiness. Returns flags plus human-readable reasons.
 */
export function assessIssue(issue, options = {}) {
  const now = options.now ?? Date.now();
  const staleDays = options.staleDays ?? DEFAULT_STALE_DAYS;
  const open = isOpen(issue);

  const dueMs = parseDateOnly(issue.dueDate);
  const overdue = open && dueMs !== null && dueMs < now;

  const updatedMs = parseTimestamp(issue.updated);
  const daysSinceUpdate = updatedMs === null ? null : daysBetween(updatedMs, now);
  const stale =
    open &&
    issue.statusCategory === 'indeterminate' &&
    daysSinceUpdate !== null &&
    daysSinceUpdate > staleDays;

  const blocker = open && isBlocker(issue);
  const critical = open && isCritical(issue);

  const reasons = [];
  if (blocker) reasons.push('Open blocker');
  if (critical) reasons.push(`${issue.priority} priority`);
  if (overdue) reasons.push(`Overdue by ${daysBetween(dueMs, now)} day(s)`);
  if (stale) reasons.push(`In progress, untouched for ${daysSinceUpdate} day(s)`);

  return {
    key: issue.key,
    open,
    isBlocker: blocker,
    isCritical: critical,
    isOverdue: overdue,
    isStale: stale,
    daysSinceUpdate,
    daysOverdue: overdue ? daysBetween(dueMs, now) : null,
    reasons,
  };
}

/**
 * Compute the release-readiness report for a list of normalized issues.
 *
 * @param {Array} issues normalized issues (see normalizeIssue)
 * @param {object} [options]
 * @param {number} [options.now] epoch ms used as "today" (default: Date.now())
 * @param {number} [options.staleDays] stale threshold in days (default 7)
 * @param {number} [options.maxList] max issues per category list (default 25)
 */
export function computeReadiness(issues, options = {}) {
  const now = options.now ?? Date.now();
  const staleDays = options.staleDays ?? DEFAULT_STALE_DAYS;
  const maxList = options.maxList ?? 25;
  const list = Array.isArray(issues) ? issues : [];

  const blockers = [];
  const critical = [];
  const overdue = [];
  const stale = [];
  let openCount = 0;
  let doneCount = 0;

  for (const issue of list) {
    if (!isOpen(issue)) {
      doneCount += 1;
      continue;
    }
    openCount += 1;
    const a = assessIssue(issue, { now, staleDays });
    if (a.isBlocker) blockers.push(summarize(issue));
    if (a.isCritical) critical.push(summarize(issue));
    if (a.isOverdue) {
      overdue.push(summarize(issue, { dueDate: issue.dueDate, daysOverdue: a.daysOverdue }));
    }
    if (a.isStale) {
      stale.push(summarize(issue, { daysSinceUpdate: a.daysSinceUpdate }));
    }
  }

  const deduction = (count, { perIssue, cap }) => Math.min(count * perIssue, cap);
  let score =
    100 -
    deduction(blockers.length, PENALTIES.blocker) -
    deduction(critical.length, PENALTIES.critical) -
    deduction(overdue.length, PENALTIES.overdue) -
    deduction(stale.length, PENALTIES.stale);
  score = Math.max(0, score);
  if (blockers.length > 0) score = Math.min(score, BLOCKER_SCORE_CAP);

  return {
    score,
    verdict: verdictForScore(score),
    generatedAt: new Date(now).toISOString(),
    staleDays,
    counts: {
      total: list.length,
      open: openCount,
      done: doneCount,
      blockers: blockers.length,
      critical: critical.length,
      overdue: overdue.length,
      stale: stale.length,
    },
    blockers: blockers.slice(0, maxList),
    critical: critical.slice(0, maxList),
    overdue: overdue.slice(0, maxList),
    stale: stale.slice(0, maxList),
  };
}
