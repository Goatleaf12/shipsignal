/**
 * Unit tests for the ShipSignal scoring engine.
 * Run with: npm test   (node --test test/)
 *
 * Fixtures are raw Jira REST issue payloads so normalizeIssue is exercised
 * together with computeReadiness / assessIssue. A fixed `now` keeps every
 * date-sensitive assertion deterministic.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeIssue,
  computeReadiness,
  assessIssue,
  verdictForScore,
  DEFAULT_STALE_DAYS,
} from '../src/scoring.js';

const NOW = Date.parse('2026-11-28T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function daysAgo(n) {
  return new Date(NOW - n * DAY).toISOString();
}

function dateOnly(daysFromNow) {
  return new Date(NOW + daysFromNow * DAY).toISOString().slice(0, 10);
}

function rawIssue(overrides = {}) {
  const fields = {
    summary: 'Sample issue',
    status: { name: 'To Do', statusCategory: { key: 'new' } },
    priority: { name: 'Medium' },
    issuetype: { name: 'Task' },
    labels: [],
    duedate: null,
    updated: daysAgo(1),
    assignee: { displayName: 'Ada Lovelace' },
    fixVersions: [],
    issuelinks: [],
    ...overrides.fields,
  };
  return { key: overrides.key ?? 'ENG-1', fields };
}

function readiness(rawIssues, options = {}) {
  return computeReadiness(rawIssues.map(normalizeIssue), { now: NOW, ...options });
}

test('healthy project scores 100 and is Ready', () => {
  const r = readiness([
    rawIssue({ key: 'ENG-1' }),
    rawIssue({
      key: 'ENG-2',
      fields: {
        status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
        updated: daysAgo(2),
      },
    }),
    rawIssue({
      key: 'ENG-3',
      fields: { status: { name: 'Done', statusCategory: { key: 'done' } } },
    }),
  ]);
  assert.equal(r.score, 100);
  assert.equal(r.verdict, 'Ready');
  assert.deepEqual(r.counts, {
    total: 3, open: 2, done: 1, blockers: 0, critical: 0, overdue: 0, stale: 0,
  });
});

test('empty project scores 100 and is Ready', () => {
  const r = readiness([]);
  assert.equal(r.score, 100);
  assert.equal(r.verdict, 'Ready');
  assert.equal(r.counts.total, 0);
});

test('one blocker deducts 15 and caps the score at 79 (never Ready)', () => {
  const r = readiness([
    rawIssue({ key: 'ENG-9', fields: { issuetype: { name: 'Blocker' } } }),
  ]);
  assert.equal(r.counts.blockers, 1);
  assert.equal(r.score, 79); // 100 - 15 = 85, capped to 79
  assert.equal(r.verdict, 'Nearly ready');
  assert.equal(r.blockers[0].key, 'ENG-9');
});

test('blocker via "blocker" label (case-insensitive)', () => {
  const r = readiness([
    rawIssue({ key: 'ENG-10', fields: { labels: ['backend', 'BLOCKER'] } }),
  ]);
  assert.equal(r.counts.blockers, 1);
});

test('blocker via open "is blocked by" issuelink', () => {
  const blocked = rawIssue({
    key: 'ENG-11',
    fields: {
      issuelinks: [
        {
          type: { name: 'Blocks' },
          inwardIssue: {
            key: 'ENG-12',
            fields: { status: { statusCategory: { key: 'indeterminate' } } },
          },
        },
      ],
    },
  });
  const r = readiness([blocked]);
  assert.equal(r.counts.blockers, 1);

  // Same link, but the blocking issue is Done -> no longer a blocker.
  const unblocked = rawIssue({
    key: 'ENG-11',
    fields: {
      issuelinks: [
        {
          type: { name: 'Blocks' },
          inwardIssue: {
            key: 'ENG-12',
            fields: { status: { statusCategory: { key: 'done' } } },
          },
        },
      ],
    },
  });
  assert.equal(readiness([unblocked]).counts.blockers, 0);
});

test('critical = Highest/High priority only, -8 each', () => {
  const r = readiness([
    rawIssue({ key: 'ENG-20', fields: { priority: { name: 'Highest' } } }),
    rawIssue({ key: 'ENG-21', fields: { priority: { name: 'High' } } }),
    rawIssue({ key: 'ENG-22', fields: { priority: { name: 'Medium' } } }),
    rawIssue({ key: 'ENG-23', fields: { priority: { name: 'Low' } } }),
  ]);
  assert.equal(r.counts.critical, 2);
  assert.equal(r.score, 100 - 16);
  assert.equal(r.verdict, 'Ready');
});

test('overdue: past due date counts, future/null do not, done excluded', () => {
  const r = readiness([
    rawIssue({ key: 'ENG-30', fields: { duedate: dateOnly(-3) } }),
    rawIssue({ key: 'ENG-31', fields: { duedate: dateOnly(5) } }),
    rawIssue({ key: 'ENG-32', fields: { duedate: null } }),
    rawIssue({
      key: 'ENG-33',
      fields: {
        duedate: dateOnly(-10),
        status: { name: 'Done', statusCategory: { key: 'done' } },
      },
    }),
  ]);
  assert.equal(r.counts.overdue, 1);
  assert.equal(r.overdue[0].key, 'ENG-30');
  assert.equal(r.overdue[0].daysOverdue, 3);
  assert.equal(r.score, 100 - 6);
});

test('stale: only in-progress untouched beyond the threshold', () => {
  const inProgress = { name: 'In Progress', statusCategory: { key: 'indeterminate' } };
  const r = readiness([
    rawIssue({ key: 'ENG-40', fields: { status: inProgress, updated: daysAgo(10) } }),
    rawIssue({ key: 'ENG-41', fields: { status: inProgress, updated: daysAgo(3) } }),
    // Old but still in To Do: not "stale in-progress".
    rawIssue({ key: 'ENG-42', fields: { updated: daysAgo(30) } }),
  ]);
  assert.equal(r.counts.stale, 1);
  assert.equal(r.stale[0].key, 'ENG-40');
  assert.equal(r.stale[0].daysSinceUpdate, 10);
  assert.equal(r.score, 100 - 3);

  // Custom threshold: 14 days makes ENG-40 fresh again.
  const relaxed = readiness(
    [rawIssue({ key: 'ENG-40', fields: { status: inProgress, updated: daysAgo(10) } })],
    { staleDays: 14 }
  );
  assert.equal(relaxed.counts.stale, 0);
});

test('penalty caps: ten blockers deduct at most 45', () => {
  const many = Array.from({ length: 10 }, (_, i) =>
    rawIssue({ key: `ENG-${100 + i}`, fields: { issuetype: { name: 'Blocker' } } })
  );
  const r = readiness(many);
  assert.equal(r.counts.blockers, 10);
  assert.equal(r.score, 100 - 45);
  assert.equal(r.verdict, 'At risk');
});

test('an issue in several classes deducts in each of them', () => {
  const r = readiness([
    rawIssue({
      key: 'ENG-50',
      fields: {
        issuetype: { name: 'Blocker' },
        priority: { name: 'Highest' },
        duedate: dateOnly(-1),
      },
    }),
  ]);
  assert.equal(r.counts.blockers, 1);
  assert.equal(r.counts.critical, 1);
  assert.equal(r.counts.overdue, 1);
  // 100 - 15 - 8 - 6 = 71 (below the blocker cap of 79)
  assert.equal(r.score, 71);
  assert.equal(r.verdict, 'Nearly ready');
});

test('done issues never deduct, whatever their fields', () => {
  const r = readiness([
    rawIssue({
      key: 'ENG-60',
      fields: {
        issuetype: { name: 'Blocker' },
        priority: { name: 'Highest' },
        duedate: dateOnly(-30),
        status: { name: 'Done', statusCategory: { key: 'done' } },
      },
    }),
  ]);
  assert.equal(r.score, 100);
  assert.equal(r.counts.done, 1);
});

test('assessIssue returns flags and reasons for the panel', () => {
  const issue = normalizeIssue(
    rawIssue({
      key: 'ENG-70',
      fields: {
        priority: { name: 'High' },
        duedate: dateOnly(-2),
        status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
        updated: daysAgo(9),
      },
    })
  );
  const a = assessIssue(issue, { now: NOW, staleDays: DEFAULT_STALE_DAYS });
  assert.equal(a.open, true);
  assert.equal(a.isBlocker, false);
  assert.equal(a.isCritical, true);
  assert.equal(a.isOverdue, true);
  assert.equal(a.daysOverdue, 2);
  assert.equal(a.isStale, true);
  assert.equal(a.daysSinceUpdate, 9);
  assert.ok(a.reasons.some((r) => r.includes('High priority')));
  assert.ok(a.reasons.some((r) => r.includes('Overdue')));
  assert.ok(a.reasons.some((r) => r.includes('untouched')));
});

test('verdict bands', () => {
  assert.equal(verdictForScore(100), 'Ready');
  assert.equal(verdictForScore(80), 'Ready');
  assert.equal(verdictForScore(79), 'Nearly ready');
  assert.equal(verdictForScore(60), 'Nearly ready');
  assert.equal(verdictForScore(59), 'At risk');
  assert.equal(verdictForScore(40), 'At risk');
  assert.equal(verdictForScore(39), 'Not ready');
  assert.equal(verdictForScore(0), 'Not ready');
});

test('normalizeIssue tolerates missing fields', () => {
  const issue = normalizeIssue({ key: 'ENG-99' });
  assert.equal(issue.key, 'ENG-99');
  assert.equal(issue.summary, '');
  assert.equal(issue.statusCategory, 'new');
  assert.equal(issue.priority, null);
  assert.equal(issue.assignee, null);
  assert.equal(issue.blockedByOpen, false);
  // And scoring it does not crash.
  const r = computeReadiness([issue], { now: NOW });
  assert.equal(r.score, 100);
});

test('category lists are capped at maxList but counts stay exact', () => {
  const many = Array.from({ length: 30 }, (_, i) =>
    rawIssue({ key: `ENG-${200 + i}`, fields: { priority: { name: 'High' } } })
  );
  const r = readiness(many, { maxList: 5 });
  assert.equal(r.counts.critical, 30);
  assert.equal(r.critical.length, 5);
});
