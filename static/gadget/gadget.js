/**
 * ShipSignal dashboard gadget (Custom UI, vanilla JS).
 *
 * Two entry points share this bundle:
 *  - edit: configuration form (project key, optional fix version, stale
 *    threshold). Saving calls view.submit(), which is what lets the gadget
 *    render in view mode afterwards.
 *  - view: readiness report for the configured project. When no project is
 *    configured yet, a project picker is shown instead so the gadget is
 *    useful immediately after being added to a dashboard.
 */

import { invoke, view } from '@forge/bridge';

const root = document.getElementById('root');
let siteUrl = '';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function issueLink(key) {
  const href = siteUrl ? `${siteUrl}/browse/${encodeURIComponent(key)}` : '#';
  return `<a class="key" href="${esc(href)}" target="_blank" rel="noreferrer">${esc(key)}</a>`;
}

function verdictClass(verdict) {
  switch (verdict) {
    case 'Ready': return 'v-ready';
    case 'Nearly ready': return 'v-nearly';
    case 'At risk': return 'v-risk';
    default: return 'v-notready';
  }
}

function issueList(title, items, suffix) {
  if (!items || items.length === 0) return '';
  const rows = items
    .map((i) => {
      const meta = [i.status, i.priority ? `${i.priority} priority` : null, i.assignee ?? 'Unassigned']
        .filter(Boolean)
        .join(' · ');
      return `<li>${issueLink(i.key)}<span>${esc(i.summary)}<br /><span class="meta">${esc(meta)}${suffix ? ` · ${esc(suffix(i))}` : ''}</span></span></li>`;
    })
    .join('');
  return `<h3>${esc(title)} (${items.length})</h3><ul class="issues">${rows}</ul>`;
}

function renderReport(report, config) {
  if (report.error) {
    root.innerHTML = `<div class="error">${esc(report.error)}</div>
      <div class="toolbar"><button class="secondary" id="retry">Retry</button></div>`;
    document.getElementById('retry').addEventListener('click', () => loadReport(config));
    return;
  }

  const c = report.counts;
  const scope = report.fixVersion
    ? `${report.projectKey} · fix version ${report.fixVersion}`
    : report.projectKey;

  root.innerHTML = `
    <div class="score-row">
      <div class="score-num">${report.score}<small>/100</small></div>
      <div>
        <span class="verdict ${verdictClass(report.verdict)}">${esc(report.verdict)}</span>
        <div class="meta" style="margin-top:4px">${esc(scope)} · ${c.open} open / ${c.total} total issues</div>
      </div>
    </div>
    <div class="counts">
      <div class="count ${c.blockers ? 'bad' : ''}"><b>${c.blockers}</b><span>Blockers</span></div>
      <div class="count ${c.critical ? 'bad' : ''}"><b>${c.critical}</b><span>Critical</span></div>
      <div class="count ${c.overdue ? 'bad' : ''}"><b>${c.overdue}</b><span>Overdue</span></div>
      <div class="count ${c.stale ? 'bad' : ''}"><b>${c.stale}</b><span>Stale</span></div>
    </div>
    ${issueList('Blockers', report.blockers)}
    ${issueList('Critical (Highest/High)', report.critical)}
    ${issueList('Overdue', report.overdue, (i) => `due ${i.dueDate} · ${i.daysOverdue}d overdue`)}
    ${issueList(`Stale in-progress (>${report.staleDays}d)`, report.stale, (i) => `untouched ${i.daysSinceUpdate}d`)}
    ${c.blockers + c.critical + c.overdue + c.stale === 0 ? '<p class="muted">No blockers, critical, overdue, or stale issues. This project looks shippable.</p>' : ''}
    <div class="toolbar">
      <button class="secondary" id="refresh">Refresh</button>
      <span class="meta">Updated ${esc(new Date(report.generatedAt).toLocaleString())}${report.truncated ? ' · capped at 500 most recent issues' : ''}</span>
    </div>`;

  document.getElementById('refresh').addEventListener('click', () => loadReport(config));
}

async function loadReport(config) {
  root.innerHTML = '<div class="spinner">Computing release readiness…</div>';
  try {
    const report = await invoke('getReadiness', config);
    renderReport(report, config);
  } catch (err) {
    renderReport({ error: `ShipSignal could not reach its backend. ${err?.message ?? err}` }, config);
  }
}

async function renderPicker(config) {
  root.innerHTML = '<div class="spinner">Loading projects…</div>';
  let projects = [];
  try {
    const res = await invoke('listProjects', {});
    if (res.error) throw new Error(res.error);
    projects = res.projects ?? [];
  } catch (err) {
    root.innerHTML = `<div class="error">Could not list projects. ${esc(err?.message ?? err)}</div>
      <p class="hint">Tip: use the gadget's Configure option (⋯ menu) to set a project key directly.</p>`;
    return;
  }

  const options = projects
    .map((p) => `<option value="${esc(p.key)}">${esc(p.key)} — ${esc(p.name)}</option>`)
    .join('');
  root.innerHTML = `
    <p><strong>Pick a project</strong> to see its release-readiness score.</p>
    <label for="project">Project</label>
    <select id="project">${options}</select>
    <div class="toolbar"><button id="show">Show readiness</button></div>
    <p class="hint">Use Configure (⋯ menu) to pin a project, a fix version, and the stale threshold to this gadget.</p>`;

  document.getElementById('show').addEventListener('click', () => {
    const projectKey = document.getElementById('project').value;
    loadReport({ ...config, projectKey });
  });
}

async function renderEdit(config) {
  let projects = [];
  try {
    const res = await invoke('listProjects', {});
    projects = res.projects ?? [];
  } catch {
    projects = [];
  }
  const datalist = projects.map((p) => `<option value="${esc(p.key)}">${esc(p.name)}</option>`).join('');

  root.innerHTML = `
    <label for="projectKey">Project key</label>
    <input id="projectKey" list="projects" value="${esc(config.projectKey ?? '')}" placeholder="e.g. ENG" />
    <datalist id="projects">${datalist}</datalist>
    <label for="fixVersion">Fix version (optional)</label>
    <input id="fixVersion" value="${esc(config.fixVersion ?? '')}" placeholder="e.g. 2.4.0 — leave empty for the whole project" />
    <label for="staleDays">Stale threshold (days)</label>
    <input id="staleDays" type="number" min="1" max="365" value="${esc(config.staleDays ?? 7)}" />
    <div class="hint">In-progress issues untouched for longer than this count as stale.</div>
    <div class="toolbar"><button id="save">Save</button></div>`;

  document.getElementById('save').addEventListener('click', async () => {
    const projectKey = document.getElementById('projectKey').value.trim();
    const fixVersion = document.getElementById('fixVersion').value.trim();
    const staleDays = Number(document.getElementById('staleDays').value) || 7;
    await view.submit({ projectKey, fixVersion, staleDays });
  });
}

async function main() {
  const context = await view.getContext();
  siteUrl = context?.siteUrl ?? '';
  const extension = context?.extension ?? {};
  const config = extension.gadgetConfiguration ?? {};

  if (extension.entryPoint === 'edit') {
    await renderEdit(config);
    return;
  }
  if (config.projectKey) {
    await loadReport({
      projectKey: config.projectKey,
      fixVersion: config.fixVersion || undefined,
      staleDays: config.staleDays,
    });
  } else {
    await renderPicker({});
  }
}

main().catch((err) => {
  root.innerHTML = `<div class="error">ShipSignal failed to start. ${esc(err?.message ?? err)}</div>`;
});
