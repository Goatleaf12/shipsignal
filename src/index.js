/**
 * ShipSignal resolver — backs the dashboard gadget and the issue panel.
 *
 * Functions:
 *   getReadiness       { projectKey, staleDays?, fixVersion? } -> readiness report
 *   getIssueAssessment { issueKey, staleDays? }                -> single-issue flags
 *                                                                 + its project report
 *   listProjects       {}                                      -> [{ key, name }]
 *
 * Errors are returned as { error: string } so the Custom UI can render a
 * friendly message instead of a blank gadget.
 *
 * Uses makeResolver (the @forge/resolver v2 API) instead of the v1
 * `new Resolver()` class, whose default export does not survive plain
 * Node ESM/CJS interop.
 */

import { makeResolver } from '@forge/resolver';
import { fetchProjectIssues, fetchIssue, listProjects } from './jira.js';
import { computeReadiness, assessIssue, DEFAULT_STALE_DAYS } from './scoring.js';

function sanitizeStaleDays(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_STALE_DAYS;
  return Math.min(Math.floor(n), 365);
}

async function getReadiness({ payload }) {
  const projectKey = payload?.projectKey;
  if (!projectKey) return { error: 'No project selected yet.' };
  const staleDays = sanitizeStaleDays(payload?.staleDays);
  const fixVersion = payload?.fixVersion || undefined;
  try {
    const { issues, truncated } = await fetchProjectIssues(projectKey, { fixVersion });
    const report = computeReadiness(issues, { staleDays });
    return { ...report, projectKey, fixVersion: fixVersion ?? null, truncated };
  } catch (err) {
    console.error('getReadiness failed', err);
    return { error: `Could not load issues for project ${projectKey}. ${err.message}` };
  }
}

async function getIssueAssessment({ payload }) {
  const issueKey = payload?.issueKey;
  if (!issueKey) return { error: 'No issue in context.' };
  const staleDays = sanitizeStaleDays(payload?.staleDays);
  try {
    const issue = await fetchIssue(issueKey);
    if (!issue) return { error: `Issue ${issueKey} was not found.` };
    const assessment = assessIssue(issue, { staleDays });

    // Project context: the issue key prefix is the project key (ENG-123 -> ENG).
    const projectKey = issueKey.split('-')[0];
    let project = null;
    try {
      const { issues } = await fetchProjectIssues(projectKey);
      const report = computeReadiness(issues, { staleDays });
      project = {
        projectKey,
        score: report.score,
        verdict: report.verdict,
        counts: report.counts,
      };
    } catch (err) {
      console.error('project context failed', err);
    }

    return { issue, assessment, project };
  } catch (err) {
    console.error('getIssueAssessment failed', err);
    return { error: `Could not assess ${issueKey}. ${err.message}` };
  }
}

async function listProjectsHandler() {
  try {
    return { projects: await listProjects() };
  } catch (err) {
    console.error('listProjects failed', err);
    return { error: `Could not list projects. ${err.message}` };
  }
}

export const handler = makeResolver({
  getReadiness,
  getIssueAssessment,
  listProjects: listProjectsHandler,
});
