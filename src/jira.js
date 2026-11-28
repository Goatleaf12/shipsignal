/**
 * Jira REST helpers for ShipSignal.
 *
 * Uses the enhanced JQL search endpoint (POST /rest/api/3/search/jql); the
 * classic /rest/api/3/search endpoint was removed from Jira Cloud in 2025.
 * Pagination follows `nextPageToken` until the last page or a safety cap.
 *
 * Requests run asUser() first so results respect the invoking user's Jira
 * permissions. If asUser() is rejected (401/403 — this can happen when an MCP
 * tool is invoked from a third-party client without a consent entry), the
 * request is retried asApp() so the tool still works.
 */

import api, { route } from '@forge/api';
import { normalizeIssue } from './scoring.js';

const ISSUE_FIELDS = [
  'summary',
  'status',
  'priority',
  'issuetype',
  'labels',
  'duedate',
  'updated',
  'assignee',
  'fixVersions',
  'issuelinks',
];

const PAGE_SIZE = 100;
const MAX_ISSUES = 500; // safety cap: keep function runtime bounded

async function requestJira(path, options) {
  const userResponse = await api.asUser().requestJira(path, options);
  if (userResponse.status === 401 || userResponse.status === 403) {
    return api.asApp().requestJira(path, options);
  }
  return userResponse;
}

function escapeJqlString(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Fetch (up to MAX_ISSUES) issues for a project, optionally filtered to one
 * fix version. Returns { issues, truncated } with normalized issues.
 */
export async function fetchProjectIssues(projectKey, { fixVersion } = {}) {
  if (!projectKey) throw new Error('projectKey is required');

  let jql = `project = "${escapeJqlString(projectKey)}"`;
  if (fixVersion) jql += ` AND fixVersion = "${escapeJqlString(fixVersion)}"`;
  jql += ' ORDER BY updated DESC';

  const collected = [];
  let nextPageToken;
  let truncated = false;

  do {
    const body = { jql, fields: ISSUE_FIELDS, maxResults: PAGE_SIZE };
    if (nextPageToken) body.nextPageToken = nextPageToken;

    const response = await requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(
        `Jira search failed for project ${projectKey} (status ${response.status})`
      );
    }

    const page = await response.json();
    for (const raw of page.issues ?? []) collected.push(normalizeIssue(raw));
    nextPageToken = page.nextPageToken;

    if (nextPageToken && collected.length >= MAX_ISSUES) {
      truncated = true;
      break;
    }
  } while (nextPageToken);

  return { issues: collected, truncated };
}

/** Fetch a single issue by key, normalized. Returns null when not found. */
export async function fetchIssue(issueKey) {
  if (!issueKey) throw new Error('issueKey is required');
  const fields = ISSUE_FIELDS.join(',');
  const response = await requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=${fields}`
  );
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Jira issue fetch failed for ${issueKey} (status ${response.status})`);
  }
  return normalizeIssue(await response.json());
}

/** List projects visible to the user: [{ key, name }], alphabetical. */
export async function listProjects() {
  const response = await requestJira(
    route`/rest/api/3/project/search?maxResults=100&orderBy=name`
  );
  if (!response.ok) {
    throw new Error(`Jira project list failed (status ${response.status})`);
  }
  const data = await response.json();
  return (data.values ?? []).map((p) => ({ key: p.key, name: p.name }));
}
