/**
 * ShipSignal MCP action functions (exposed as tools by the rovo:mcp module).
 *
 * Each function receives the action inputs on `payload` and returns a plain
 * text summary, which is what the calling agent relays to the user. The same
 * scoring engine that powers the gadget and the issue panel is used here, so
 * an agent answer and the dashboard always agree.
 *
 * Tools:
 *   getReleaseReadiness { projectKey, staleDays?, fixVersion? }
 *   listStaleIssues     { projectKey, staleDays? }
 *   listBlockers        { projectKey }
 */

import { fetchProjectIssues } from './jira.js';
import { computeReadiness, DEFAULT_STALE_DAYS } from './scoring.js';

function sanitizeStaleDays(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_STALE_DAYS;
  return Math.min(Math.floor(n), 365);
}

function formatIssueLine(issue, suffix = '') {
  const who = issue.assignee ? `, assignee: ${issue.assignee}` : ', unassigned';
  const prio = issue.priority ? `, priority: ${issue.priority}` : '';
  return `- ${issue.key}: "${issue.summary}" (status: ${issue.status}${prio}${who})${suffix}`;
}

export async function getReleaseReadiness(payload) {
  const projectKey = payload?.projectKey;
  if (!projectKey) return 'A project key is required, for example ENG.';
  const staleDays = sanitizeStaleDays(payload?.staleDays);
  const fixVersion = payload?.fixVersion || undefined;

  try {
    const { issues, truncated } = await fetchProjectIssues(projectKey, { fixVersion });
    const r = computeReadiness(issues, { staleDays });
    const scope = fixVersion ? `${projectKey} (fix version ${fixVersion})` : projectKey;

    const lines = [
      `Release readiness for ${scope}: ${r.score}/100 — ${r.verdict}.`,
      `Open issues: ${r.counts.open} of ${r.counts.total} total. ` +
        `Blockers: ${r.counts.blockers}, critical (Highest/High): ${r.counts.critical}, ` +
        `overdue: ${r.counts.overdue}, stale in-progress (>${staleDays}d untouched): ${r.counts.stale}.`,
    ];
    if (r.blockers.length > 0) {
      lines.push('Open blockers:', ...r.blockers.map((i) => formatIssueLine(i)));
    }
    if (r.overdue.length > 0) {
      lines.push(
        'Overdue:',
        ...r.overdue.map((i) => formatIssueLine(i, ` — due ${i.dueDate}, ${i.daysOverdue} day(s) overdue`))
      );
    }
    if (r.stale.length > 0) {
      lines.push(
        'Stale in-progress:',
        ...r.stale.map((i) => formatIssueLine(i, ` — untouched for ${i.daysSinceUpdate} day(s)`))
      );
    }
    if (truncated) {
      lines.push('Note: the project has more issues than the analysis cap; the score covers the 500 most recently updated.');
    }
    return lines.join('\n');
  } catch (err) {
    console.error('getReleaseReadiness failed', err);
    return `Could not compute release readiness for ${projectKey}: ${err.message}`;
  }
}

export async function listStaleIssues(payload) {
  const projectKey = payload?.projectKey;
  if (!projectKey) return 'A project key is required, for example ENG.';
  const staleDays = sanitizeStaleDays(payload?.staleDays);

  try {
    const { issues } = await fetchProjectIssues(projectKey);
    const r = computeReadiness(issues, { staleDays });
    if (r.stale.length === 0) {
      return `No stale in-progress issues in ${projectKey} (threshold: untouched for more than ${staleDays} day(s)).`;
    }
    return [
      `${r.counts.stale} stale in-progress issue(s) in ${projectKey} (untouched for more than ${staleDays} day(s)):`,
      ...r.stale.map((i) => formatIssueLine(i, ` — untouched for ${i.daysSinceUpdate} day(s)`)),
    ].join('\n');
  } catch (err) {
    console.error('listStaleIssues failed', err);
    return `Could not list stale issues for ${projectKey}: ${err.message}`;
  }
}

export async function listBlockers(payload) {
  const projectKey = payload?.projectKey;
  if (!projectKey) return 'A project key is required, for example ENG.';

  try {
    const { issues } = await fetchProjectIssues(projectKey);
    const r = computeReadiness(issues);
    if (r.blockers.length === 0) {
      return `No open blockers in ${projectKey}. (Blocker = Blocker issue type, "blocker" label, or an open "is blocked by" link.)`;
    }
    return [
      `${r.counts.blockers} open blocker(s) in ${projectKey}:`,
      ...r.blockers.map((i) => formatIssueLine(i)),
    ].join('\n');
  } catch (err) {
    console.error('listBlockers failed', err);
    return `Could not list blockers for ${projectKey}: ${err.message}`;
  }
}
