/**
 * ShipSignal issue panel (Custom UI, vanilla JS).
 *
 * Shows how the current issue affects its project's release readiness:
 * blocker / critical / overdue / stale flags with reasons, plus the
 * project's overall score so the context is visible without leaving the
 * issue view.
 */

import { invoke, view } from '@forge/bridge';

const root = document.getElementById('root');

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function flag(label, kind) {
  return `<span class="flag ${kind}">${esc(label)}</span>`;
}

function render(data) {
  if (data.error) {
    root.innerHTML = `<div class="error">${esc(data.error)}</div>
      <div class="toolbar"><button id="retry">Retry</button></div>`;
    document.getElementById('retry').addEventListener('click', load);
    return;
  }

  const { issue, assessment: a, project } = data;

  const flags = [];
  if (!a.open) flags.push(flag('Done — no release risk', 'ok'));
  if (a.isBlocker) flags.push(flag('Blocker', 'bad'));
  if (a.isCritical) flags.push(flag(`${issue.priority} priority`, 'warn'));
  if (a.isOverdue) flags.push(flag(`Overdue ${a.daysOverdue}d`, 'bad'));
  if (a.isStale) flags.push(flag(`Stale ${a.daysSinceUpdate}d`, 'warn'));
  if (a.open && flags.length === 0) flags.push(flag('No release risk', 'ok'));

  const projectHtml = project
    ? `<div class="project">
         <div class="muted">Project ${esc(project.projectKey)} readiness</div>
         <div class="score">${project.score}/100 · ${esc(project.verdict)}</div>
         <div class="muted">${project.counts.blockers} blockers · ${project.counts.critical} critical · ${project.counts.overdue} overdue · ${project.counts.stale} stale (${project.counts.open} open)</div>
       </div>`
    : '';

  root.innerHTML = `
    <div class="flags">${flags.join('')}</div>
    <div class="row"><span>Status</span><span>${esc(issue.statusName)}</span></div>
    <div class="row"><span>Priority</span><span>${esc(issue.priority ?? '—')}</span></div>
    <div class="row"><span>Assignee</span><span>${esc(issue.assignee ?? 'Unassigned')}</span></div>
    <div class="row"><span>Due date</span><span>${esc(issue.dueDate ?? '—')}</span></div>
    <div class="row"><span>Last updated</span><span>${a.daysSinceUpdate === null ? '—' : `${a.daysSinceUpdate} day(s) ago`}</span></div>
    ${a.reasons.length ? `<p class="muted">Why it matters: ${esc(a.reasons.join('; '))}.</p>` : ''}
    ${projectHtml}
    <div class="toolbar"><button id="refresh">Refresh</button></div>`;

  document.getElementById('refresh').addEventListener('click', load);
}

async function load() {
  root.innerHTML = '<div class="spinner">Assessing this issue…</div>';
  try {
    const context = await view.getContext();
    const issueKey = context?.extension?.issue?.key;
    if (!issueKey) throw new Error('No issue in context.');
    const data = await invoke('getIssueAssessment', { issueKey });
    render(data);
  } catch (err) {
    render({ error: `ShipSignal could not assess this issue. ${err?.message ?? err}` });
  }
}

load();
