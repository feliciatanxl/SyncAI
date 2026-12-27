// Ripple Intelligence page: see what a disruption knocks over, compare three
// ways to respond, preview each plan on a real timeline, and approve one.
// Manager only.
//
//   031 dependency chains   · 032 impact cascade   · 035 before / after plan
//   036 three strategies    · 040 plain-language consequences
//
// The page is a five-step flow, one step on screen at a time:
//   1 Disruption  ->  2 Affected tasks  ->  3 Downstream consequences
//   ->  4 Alternative plans  ->  5 Manager decision
//
// All the working-out lives in ../rippleBoard.js and the existing engines.

import { SCENARIOS, OPTION_IDS, applyDecision, buildBoard, chainRoots, chainsFor, lastDecision } from '../rippleBoard.js';
import { actorName, getCurrentUser, getState, getTask, initials, isManager, officerName, update } from '../state.js';
import { fmtDue } from '../time.js';
import { html, icon, toast } from '../ui.js';

export const rippleView = { scenarioId: 'lift', optionId: null, exploreId: null, step: 1, ganttMode: 'compare', bar: null };

const LETTER = { none: 'A', reschedule: 'B', reassign: 'C' };
const STEPS = [
  { n: 1, label: 'Disruption', icon: 'zap' },
  { n: 2, label: 'Affected tasks', icon: 'tasks' },
  { n: 3, label: 'Downstream', icon: 'link' },
  { n: 4, label: 'Alternative plans', icon: 'columns' },
  { n: 5, label: 'Decision', icon: 'check' },
];
const KIND_LABEL = { task: 'Task', safety: 'Safety task', mandatory: 'Mandatory deadline', incident: 'Urgent incident', meeting: 'Meeting' };

// The timeline runs from 08:30 to 17:30, so the hour marks sit at these percentages.
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17];
const axisLeft = (h) => ((h * 60 - (8 * 60 + 30)) / 540) * 100;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function selectedOption(board) {
  const wanted = rippleView.optionId || recommended(board)?.id || 'reassign';
  return board.options.find((o) => o.id === wanted) || board.options[0];
}

/** The option SyncAI suggests, or null when it only recommends a manager decision. */
function recommended(board) {
  const o = board.options.find((x) => x.recommended);
  return o && o.id !== 'none' ? o : null;
}

/** Show the first few items, with the rest behind a "show more". Keeps long lists from burying the page. */
function limited(items, render, { n = 3, noun = 'more' } = {}) {
  const head = items.slice(0, n).map(render);
  const rest = items.slice(n).map(render);
  return html`<ul class="rp-list">${head}</ul>${rest.length
    ? html`<details class="rp-more"><summary>Show ${rest.length} ${noun}</summary><ul class="rp-list">${rest}</ul></details>`
    : ''}`;
}

const pill = (iconName, n, label, tone = '') =>
  html`<li class="rp-pill ${tone}">${icon(iconName, 14)}<strong>${n}</strong><span>${label}</span></li>`;

// ----- the always-visible status banner -----

function banner(s, board, done) {
  if (done) {
    return html`<section class="rp-banner rp-banner-ok" role="status" aria-label="Status">
      <span class="rp-banner-icon" aria-hidden="true">${icon('check', 26)}</span>
      <div class="rp-banner-main">
        <p class="rp-banner-eyebrow">Decision recorded</p>
        <h2>${done.label}</h2>
        <p class="rp-banner-line">${done.optionLabel}: ${plural(done.changed, 'change')} applied by ${done.by}.</p>
      </div>
    </section>`;
  }
  const c = board.cascade;
  const rec = recommended(board);
  const manager = isManager(s) && getCurrentUser(s).status === 'active';
  const tone = board.incident ? 'bad' : 'warn';
  return html`<section class="rp-banner rp-banner-${tone}" role="status" aria-label="Disruption summary">
    <span class="rp-banner-icon" aria-hidden="true">${icon(board.incident ? 'alert' : 'users', 26)}</span>
    <div class="rp-banner-main">
      <p class="rp-banner-eyebrow">${board.incident ? 'Urgent disruption' : 'Team disruption'}</p>
      <h2>${board.incident ? board.incident.title : 'Officers absent today'}</h2>
      <ul class="rp-pills" aria-label="Impact at a glance">
        ${pill('tasks', c.direct.length, c.direct.length === 1 ? 'task displaced' : 'tasks displaced', c.direct.length ? 'is-bad' : '')}
        ${pill('link', c.downstream.length, 'knock-on', c.downstream.length ? 'is-warn' : '')}
        ${pill('clock', c.sla.length, c.sla.length === 1 ? 'SLA at risk' : 'SLAs at risk', c.sla.length ? 'is-bad' : '')}
        ${pill('calendar', c.appointments.length, c.appointments.length === 1 ? 'appointment' : 'appointments', c.appointments.length ? 'is-warn' : '')}
      </ul>
    </div>
    <div class="rp-banner-rec">
      ${rec
        ? html`<p class="rp-rec-label">Recommended fix</p>
          <p class="rp-rec-name"><span class="alt-letter">${LETTER[rec.id]}</span>${rec.label}</p>
          <p class="rp-rec-note">${rec.m.newRisk.length === 0 ? 'No new high-risk tasks' : `${plural(rec.m.newRisk.length, 'new high-risk task')} left`} · ${plural(rec.moves.length, 'task')} moved</p>
          <button type="button" class="btn-primary" data-action="rip-review-rec" data-option="${rec.id}">${manager ? 'Review and approve' : 'View recommendation'}${icon('arrow', 16)}</button>`
        : html`<p class="rp-rec-label">Recommended fix</p><p class="rp-rec-name">Manager decision needed</p>
          <button type="button" class="btn-primary" data-action="rip-step" data-step="4">Compare the options${icon('arrow', 16)}</button>`}
    </div>
  </section>`;
}

// ----- the progress bar -----

function stepper(done) {
  if (done) return '';
  return html`<nav class="rp-stepper" id="rip-stepper" aria-label="Ripple Intelligence steps">
    <ol>
      ${STEPS.map(
        (st) => html`<li class="${st.n < rippleView.step ? 'is-done' : ''} ${st.n === rippleView.step ? 'is-current' : ''}">
          <button type="button" data-action="rip-step" data-step="${st.n}" aria-current="${st.n === rippleView.step ? 'step' : 'false'}">
            <span class="rp-step-dot" aria-hidden="true">${st.n < rippleView.step ? icon('check', 14) : st.n}</span>
            <span class="rp-step-label">${st.label}</span>
          </button>
        </li>`,
      )}
    </ol>
  </nav>`;
}

function stepNav(back, next, nextLabel) {
  return html`<div class="rp-nav">
    ${back ? html`<button type="button" class="btn-secondary" data-action="rip-step" data-step="${back}">Back</button>` : html`<span></span>`}
    ${next ? html`<button type="button" class="btn-primary" data-action="rip-step" data-step="${next}">${nextLabel}${icon('arrow', 16)}</button>` : ''}
  </div>`;
}

// ----- step 1: disruption -----

function scenarioPicker() {
  return html`<div class="rip-scenarios" role="group" aria-label="Disruptions">
    ${SCENARIOS.map(
      (sc) => html`<button type="button" class="rip-scenario" data-action="rip-scenario" data-scenario="${sc.id}" aria-pressed="${rippleView.scenarioId === sc.id}">
        <span class="stat-icon">${icon(sc.id === 'absent' ? 'users' : 'zap', 16)}</span>
        <span><strong>${sc.label}</strong><span class="meta">${sc.hint}</span></span>
      </button>`,
    )}
  </div>`;
}

function stepDisruption(s, board) {
  const c = board.cascade;
  const inc = board.incident;
  return html`<section class="panel rp-panel" aria-labelledby="rip-what-h">
    <div class="panel-head">
      <div><h2 id="rip-what-h">What has happened?</h2>
      <p class="muted small">Pick a disruption. SyncAI works out the knock-on effects on a copy, so your real plans do not change.</p></div>
      <span class="tag tag-brand">Explainable AI</span>
    </div>
    ${scenarioPicker()}
    <div class="rp-facts">
      <h3>The situation</h3>
      <dl class="rp-dl">
        ${inc
          ? html`<div><dt>Incident</dt><dd>${inc.title}</dd></div>
            ${inc.location ? html`<div><dt>Where</dt><dd>${inc.location}</dd></div>` : ''}
            <div><dt>Handled by</dt><dd>${officerName(s, board.scenario.incidentAssignee)}</dd></div>
            <div><dt>Time needed</dt><dd>About ${c.deficitHours} hours of that officer's day</dd></div>`
          : html`<div><dt>Away today</dt><dd>${c.officers.join(', ') || 'Nobody'}</dd></div>
            <div><dt>Result</dt><dd>Everything they were due to do needs someone else</dd></div>`}
      </dl>
    </div>
    ${stepNav(0, 2, 'See affected tasks')}
  </section>`;
}

// ----- step 2: affected tasks (032) -----

function tile(iconName, label, value, hint, warn = false) {
  return html`<li class="stat-card ${warn ? 'warn' : ''}"><span class="stat-icon">${icon(iconName, 20)}</span><span class="stat-label">${label}</span><strong class="stat-value">${value}</strong><span class="stat-hint">${hint}</span></li>`;
}

function taskRow(s, t) {
  return html`<li class="rp-task ${t.safety ? 'is-safety' : t.statutory ? 'is-mandatory' : ''}">
    <span><strong>${t.title}</strong><span class="rp-task-meta">${officerName(s, t.ownerId)} · due ${fmtDue(t.due)}</span></span>
    <span class="rp-task-tags">${t.safety ? html`<span class="tag tag-danger">Safety</span>` : ''}${t.statutory ? html`<span class="tag tag-warning">Mandatory</span>` : ''}</span>
  </li>`;
}

function stepAffected(s, board) {
  const c = board.cascade;
  return html`<section class="panel rp-panel" aria-labelledby="rip-cascade-h">
    <div class="panel-head"><div><h2 id="rip-cascade-h">Affected tasks</h2>
    <p class="muted small">${board.incident ? `${board.incident.title}. Needs about ${c.deficitHours} hours of the assigned officer's day.` : 'Everything the absent officers were due to do.'}</p></div></div>
    <ul class="stat-grid" aria-label="Impact summary">
      ${tile('tasks', 'Tasks displaced', c.direct.length, 'Pushed out of today', c.direct.length > 0)}
      ${tile('link', 'Knock-on tasks', c.downstream.length, 'Wait on displaced work', c.downstream.length > 0)}
      ${tile('clock', 'SLAs at risk', c.sla.length, 'Service level promises', c.sla.length > 0)}
      ${tile('calendar', 'Appointments', c.appointments.length, 'Fixed visits that may clash', c.appointments.length > 0)}
    </ul>
    <div class="u-grid-2 rp-cols">
      <div>
        <h3>Displaced today</h3>
        ${c.direct.length ? limited(c.direct, (t) => taskRow(s, t), { noun: 'more tasks' }) : html`<p class="muted">No tasks are displaced.</p>`}
        ${c.downstream.length ? html`<h3 class="u-mt">Knock-on tasks</h3>${limited(c.downstream, (t) => taskRow(s, t), { noun: 'more tasks' })}` : ''}
      </div>
      <div>
        <h3>SLAs at risk</h3>
        ${c.sla.length
          ? limited(c.sla, (x) => html`<li class="rp-task is-sla"><span><strong>${x.title}</strong><span class="rp-task-meta">${x.slaType} · due ${x.slaDue}</span></span></li>`, { noun: 'more SLAs' })
          : html`<p class="muted">No SLA is directly affected.</p>`}
        ${c.appointments.length
          ? html`<h3 class="u-mt">Appointments that may clash</h3>${limited(c.appointments, (x) => html`<li class="rp-task"><span><strong>${x.title}</strong><span class="rp-task-meta">${x.appointmentTime}</span></span></li>`, { noun: 'more appointments' })}`
          : ''}
        ${c.mandatory.length
          ? html`<h3 class="u-mt">Mandatory deadlines</h3>${limited(c.mandatory, (x) => html`<li class="rp-task is-mandatory"><span><strong>${x.title}</strong><span class="rp-task-meta">due ${x.deadline}</span></span></li>`, { noun: 'more deadlines' })}`
          : ''}
      </div>
    </div>
    ${stepNav(1, 3, 'See how the delay spreads')}
  </section>`;
}

// ----- step 3: downstream consequences (031) -----

function node(s, task, { root = false, st = null } = {}) {
  return html`<li class="rp-node ${root ? 'is-root' : ''} ${st?.safety ? 'is-safety' : ''}">
    <span class="rp-node-icon" aria-hidden="true">${icon(root ? 'alert' : 'clock', 15)}</span>
    <span class="rp-node-body">
      <strong>${task.title}</strong>
      <span class="rp-node-meta">${officerName(s, task.ownerId)} · due ${fmtDue(task.due)}</span>
      <span class="rp-node-tags">${root ? html`<span class="tag tag-danger">Disrupted</span>` : ''}${st?.safety ? html`<span class="tag tag-danger">Safety</span>` : ''}${st?.statutory ? html`<span class="tag tag-warning">Mandatory</span>` : ''}${st?.slaType ? html`<span class="tag tag-neutral">${st.slaType}</span>` : ''}</span>
      ${st?.consequence ? html`<span class="rp-node-why">${st.consequence}</span>` : ''}
    </span>
  </li>`;
}

/** One cause-and-effect diagram: the disrupted task, then each step it knocks over, left to right. */
function flow(s, chain, heading) {
  if (!chain) return '';
  const { root, steps } = chain;
  if (!steps.length) {
    return html`<div class="rp-chain"><h3>${heading}: ${root.title}</h3><p class="muted small">Nothing else waits on this task, so it does not cause a chain reaction.</p></div>`;
  }
  const byDepth = new Map();
  for (const st of steps) {
    if (!byDepth.has(st.depth)) byDepth.set(st.depth, []);
    byDepth.get(st.depth).push(st);
  }
  const depths = [...byDepth.keys()].sort((a, b) => a - b);
  const arrow = html`<span class="rp-flow-arrow" aria-hidden="true">${icon('arrow', 20)}</span>`;
  return html`<div class="rp-chain">
    <h3>${heading}: ${root.title}</h3>
    <p class="muted small">${plural(steps.length, 'task')} wait on this, up to ${plural(chain.maxDepth, 'step')} away.${chain.hasCycle ? ' A circular dependency was found and safely stopped.' : ''}</p>
    <div class="rp-flow" role="group" aria-label="Chain reaction for ${root.title}">
      <div class="rp-flow-col"><p class="rp-flow-head">Disrupted</p><ul>${node(s, root, { root: true })}</ul></div>
      ${depths.map(
        (d) => html`${arrow}<div class="rp-flow-col"><p class="rp-flow-head">${plural(d, 'step')} away</p><ul>${byDepth.get(d).map((st) => node(s, st.task, { st }))}</ul></div>`,
      )}
    </div>
  </div>`;
}

function stepDownstream(s, board) {
  const shown = new Set(board.chains.map((c) => c.root.id));
  const roots = chainRoots(s);
  const explore = rippleView.exploreId && getTask(s, rippleView.exploreId) ? chainsFor(s, rippleView.exploreId) : null;
  // Chains that actually spread come first; a task with nothing waiting on it adds little.
  const ordered = [...board.chains].sort((a, b) => b.steps.length - a.steps.length);
  const first = ordered.slice(0, 2);
  const rest = ordered.slice(2);
  return html`<section class="panel rp-panel" aria-labelledby="rip-chain-h">
    <div class="panel-head"><div><h2 id="rip-chain-h">Downstream consequences</h2>
    <p class="muted small">Each task that waits on a delayed task is delayed too, and so on down the line.</p></div></div>
    ${board.chains.length
      ? html`<div class="rp-chains">${first.map((c) => flow(s, c, 'If this slips'))}</div>
        ${rest.length ? html`<details class="rp-more"><summary>Show ${plural(rest.length, 'more chain')}</summary><div class="rp-chains">${rest.map((c) => flow(s, c, 'If this slips'))}</div></details>` : ''}`
      : html`<p class="muted">No displaced task has others waiting on it.</p>`}
    ${roots.length
      ? html`<details class="rp-more u-mt" ${explore ? 'open' : ''}><summary>Explore another task</summary>
        <div class="u-row u-wrap rp-explore" role="group" aria-label="Explore a task's dependency chain">
          ${roots.map((id) => html`<button type="button" class="btn-sm ${rippleView.exploreId === id ? 'btn-primary' : 'btn-secondary'}" data-action="rip-explore" data-task="${id}">${getTask(s, id).title.slice(0, 44)}${shown.has(id) ? ' (above)' : ''}</button>`)}
        </div>
        ${explore ? html`<div class="u-mt">${flow(s, explore, 'If this slips')}</div>` : ''}</details>`
      : ''}
    ${stepNav(2, 4, 'Compare the options')}
  </section>`;
}

// ----- step 4: alternative plans (036) + the before / after timeline (035) -----

function optionCards(board) {
  const picked = selectedOption(board).id;
  return html`<div class="rp-opts" role="group" aria-label="Options">
    ${board.options.map((o) => {
      const m = o.m;
      const metric = (label, n) => html`<span class="rp-metric ${n ? 'is-bad' : 'is-good'}"><strong>${n}</strong><span>${label}</span></span>`;
      return html`<button type="button" class="rp-opt ${o.id === picked ? 'selected' : ''} ${o.recommended && o.id !== 'none' ? 'is-rec' : ''}" data-action="rip-option" data-option="${o.id}" aria-pressed="${o.id === picked}">
        ${o.recommended && o.id !== 'none' ? html`<span class="rp-opt-ribbon">${icon('sparkles', 13)}Recommended</span>` : ''}
        <span class="rp-opt-top"><span class="alt-letter">${LETTER[o.id]}</span><strong>${o.label}</strong></span>
        <span class="rp-opt-big ${m.newRisk.length ? 'is-bad' : 'is-good'}"><b>${m.newRisk.length}</b><span>new high-risk ${m.newRisk.length === 1 ? 'task' : 'tasks'}</span></span>
        <span class="rp-metrics">${metric('SLAs missed', m.sla.length)}${metric('Appointments at risk', m.appointments.length)}${metric('Mandatory missed', m.mandatory.length)}</span>
        <span class="rp-opt-foot"><span class="badge ${o.badge}">${o.status}</span><span class="small muted">${plural(o.moves.length, 'task')} moved</span></span>
      </button>`;
    })}
  </div>`;
}

const keyOf = (officerId, b) => `${officerId}|${b.title}|${b.start}`;

function lane(plan, view, { compare, label, selected }) {
  const officerId = plan.officer.id;
  const isNew = (b) => (compare && b.kind !== 'meeting' && !compare.has(keyOf(officerId, b)) ? 'is-new' : '');
  const tip = (b) => `${b.title} · ${b.start}–${b.end}${b.late ? ' · will finish late' : ''}`;
  return html`<div class="rp-lane">
    <div class="rp-lane-label"><span class="rp-lane-view">${label}</span><span class="rp-lane-load">${(plan.taskMin / 60).toFixed(1)} h booked</span></div>
    <div class="rp-track ${plan.away ? 'is-away' : ''}">
      ${HOURS.map((h) => html`<i class="rp-tick" style="left:${axisLeft(h)}%" aria-hidden="true"></i>`)}
      ${plan.away ? html`<span class="rp-away">Away today</span>` : ''}
      ${plan.blocks.map(
        (b, i) => html`<button type="button" class="rp-bar rpk-${b.kind} ${b.late ? 'is-late' : ''} ${isNew(b)} ${selected === `${view}|${officerId}|${i}` ? 'is-selected' : ''}" style="left:${b.left}%;width:${b.width}%" data-action="rip-bar" data-key="${view}|${officerId}|${i}" title="${tip(b)}" aria-label="${tip(b)}"><span>${b.title}</span></button>`,
      )}
    </div>
  </div>`;
}

/** The same plans as plain lists, so every task name can be read in full. */
function ganttList(board, opt) {
  const before = board.plans.before;
  const after = board.plans[opt.id];
  const beforeKeys = new Set(before.flatMap((p) => p.blocks.map((b) => keyOf(p.officer.id, b))));
  const items = (plan, compare) =>
    plan.away
      ? html`<li class="rp-li rp-li-away">Away today</li>`
      : [...plan.blocks]
          .sort((a, b) => a.start.localeCompare(b.start))
          .map((b) => {
            const fresh = compare && b.kind !== 'meeting' && !compare.has(keyOf(plan.officer.id, b));
            return html`<li class="rp-li rpl-${b.kind} ${b.late ? 'is-late' : ''} ${fresh ? 'is-new' : ''}">
              <time>${b.start}–${b.end}</time><span>${b.title}</span>
              <span class="rp-li-tags">${b.late ? html`<span class="tag tag-danger">Late</span>` : ''}${fresh ? html`<span class="tag tag-brand">New</span>` : ''}</span>
            </li>`;
          });
  return html`<div class="rp-listview">
    ${before.map(
      (bp, i) => html`<div class="rp-group">
        <div class="rp-who"><span class="account-avatar sm" aria-hidden="true">${initials(bp.officer.name)}</span><strong>${bp.officer.name}</strong><span class="muted small"> · ${bp.officer.zone}</span></div>
        <div class="u-grid-2">
          <div><h4 class="rp-li-head">Before</h4><ul class="rp-li-list">${items(bp, null)}</ul></div>
          <div><h4 class="rp-li-head">After (${LETTER[opt.id]})</h4><ul class="rp-li-list">${items(after[i], beforeKeys)}</ul></div>
        </div>
      </div>`,
    )}
  </div>`;
}

function gantt(board, opt) {
  const mode = rippleView.ganttMode;
  const before = board.plans.before;
  const after = board.plans[opt.id];
  const beforeKeys = new Set(before.flatMap((p) => p.blocks.map((b) => keyOf(p.officer.id, b))));
  const sel = rippleView.bar;
  const groups = mode === 'list' ? [] : before.map((bp, i) => {
    const ap = after[i];
    const lanes = [];
    if (mode !== 'after') lanes.push(lane(bp, 'before', { compare: null, label: 'Before', selected: sel }));
    if (mode !== 'before') lanes.push(lane(ap, 'after', { compare: beforeKeys, label: `After (${LETTER[opt.id]})`, selected: sel }));
    const warn = mode === 'before' ? bp : ap;
    const miss = [...new Set([...warn.late, ...warn.unscheduled])];
    return html`<div class="rp-group">
      <div class="rp-who"><span class="account-avatar sm" aria-hidden="true">${initials(bp.officer.name)}</span><span><strong>${bp.officer.name}</strong><span class="muted small"> · ${bp.officer.zone}</span></span></div>
      ${lanes}
      ${miss.length ? html`<p class="small rp-warn">${icon('alert', 12)} Won't finish on time: ${miss.slice(0, 3).join(', ')}${miss.length > 3 ? ` and ${miss.length - 3} more` : ''}</p>` : ''}
    </div>`;
  });
  return html`<div class="rp-gantt-wrap">
    <div class="rp-gantt-bar">
      <h3>Today's plan, before and after</h3>
      <div class="rp-seg" role="group" aria-label="Timeline view">
        ${[['compare', 'Compare'], ['before', 'Before'], ['after', 'After'], ['list', 'List']].map(
          ([id, label]) => html`<button type="button" data-action="rip-gantt-mode" data-mode="${id}" aria-pressed="${mode === id}">${label}</button>`,
        )}
      </div>
    </div>
    <p class="muted small">Showing option ${LETTER[opt.id]}: ${opt.label}. ${mode === 'list' ? 'Every task in full, in time order.' : 'Outlined bars are new or moved. Click any bar for its full details, or use List to read every name.'}</p>
    ${mode === 'list'
      ? ganttList(board, opt)
      : html`<div class="rp-gantt" tabindex="0" aria-label="Day timeline, scrolls sideways on small screens">
      <div class="rp-gantt-inner">
        <div class="rp-axis" aria-hidden="true"><span class="rp-axis-pad"></span><span class="rp-axis-scale">${HOURS.map((h) => html`<i style="left:${axisLeft(h)}%">${h}:00</i>`)}</span></div>
        ${groups}
      </div>
    </div>`}
    <ul class="rp-legend small" aria-label="Legend">
      <li><i class="rp-key rpk-task"></i>Task</li><li><i class="rp-key rpk-safety"></i>Safety</li><li><i class="rp-key rpk-mandatory"></i>Mandatory</li>
      <li><i class="rp-key rpk-incident"></i>Urgent incident</li><li><i class="rp-key rpk-meeting"></i>Meeting</li>
      <li><i class="rp-key rpk-task is-late"></i>Finishes late</li><li><i class="rp-key rpk-task is-new"></i>New or moved</li>
    </ul>
    ${mode === 'list' ? '' : ganttDetail(board, opt, beforeKeys)}
  </div>`;
}

function ganttDetail(board, opt, beforeKeys) {
  const hint = html`<div class="rp-detail"><p class="muted small">${icon('info', 14)} Click a bar on the timeline to see the full task name, time and status here.</p></div>`;
  if (!rippleView.bar) return hint;
  const [view, officerId, idx] = rippleView.bar.split('|');
  const plan = (view === 'before' ? board.plans.before : board.plans[opt.id]).find((p) => p.officer.id === officerId);
  const b = plan?.blocks[Number(idx)];
  if (!b) return hint;
  const changed = view === 'after' && b.kind !== 'meeting' && !beforeKeys.has(keyOf(officerId, b));
  return html`<div class="rp-detail is-open" role="status">
    <span class="rp-detail-swatch rpk-${b.kind}" aria-hidden="true"></span>
    <div>
      <strong>${b.title}</strong>
      <p class="small">${b.start}–${b.end} · ${plan.officer.name} · ${KIND_LABEL[b.kind] || 'Task'} · ${view === 'before' ? 'Before the disruption' : `After option ${LETTER[opt.id]}`}</p>
      <p class="rp-detail-tags">${b.late ? html`<span class="tag tag-danger">Will finish late</span>` : html`<span class="tag tag-success">On time</span>`}${changed ? html` <span class="tag tag-brand">New or moved</span>` : ''}</p>
    </div>
  </div>`;
}

function changeList(opt) {
  if (opt.id === 'none') return html`<p class="muted small">Option A changes nothing, so the timeline shows the disruption landing on the day as it is.</p>`;
  if (!opt.moves.length) return html`<p class="muted small">Nothing needs to move under this option.</p>`;
  return html`<div class="rp-changes"><h3>What moves under option ${LETTER[opt.id]}</h3>
    ${limited(opt.moves, (mv) => html`<li class="rp-task"><span><strong>${mv.title}</strong><span class="rp-task-meta">${mv.from} <span aria-label="to">→</span> ${mv.to}</span></span></li>`, { n: 4, noun: 'more changes' })}
  </div>`;
}

function stepOptions(_s, board) {
  const opt = selectedOption(board);
  return html`<section class="panel rp-panel" aria-labelledby="rip-opt-h">
    <div class="panel-head"><div><h2 id="rip-opt-h">Alternative plans</h2>
    <p class="muted small">Numbers count tasks that become high risk because of this disruption. Work that was already behind is not counted. Pick a card to preview it below.</p></div></div>
    ${board.recommendation.escalationRequired ? html`<div class="callout warn">${icon('alert', 20)}<div><strong>Needs a manager</strong><br />${board.recommendation.escalationWarning}</div></div>` : ''}
    ${optionCards(board)}
    ${gantt(board, opt)}
    ${changeList(opt)}
    ${stepNav(3, 5, 'Go to the decision')}
  </section>`;
}

// ----- step 5: manager decision (040) -----

function stepDecision(s, board) {
  const opt = selectedOption(board);
  const ex = opt.explain;
  const manager = isManager(s) && getCurrentUser(s).status === 'active';
  const rec = recommended(board);
  return html`<section class="panel rp-panel rip-decision" aria-labelledby="rip-dec-h">
    <div class="panel-head"><div><h2 id="rip-dec-h">Manager decision</h2>
    <p class="muted small">Choose an option, read what it means, then approve. Nothing changes until you do.</p></div></div>
    <div class="rp-seg rp-seg-wide" role="group" aria-label="Choose an option">
      ${OPTION_IDS.map((id) => html`<button type="button" data-action="rip-option" data-option="${id}" aria-pressed="${id === opt.id}">${LETTER[id]}. ${board.options.find((o) => o.id === id).label}${rec?.id === id ? ' ★' : ''}</button>`)}
    </div>
    <div class="rp-decide">
      <div class="rp-decide-kpis" aria-label="What this option does">
        <span class="rp-metric ${opt.m.newRisk.length ? 'is-bad' : 'is-good'}"><strong>${opt.m.newRisk.length}</strong><span>new high-risk</span></span>
        <span class="rp-metric ${opt.m.sla.length ? 'is-bad' : 'is-good'}"><strong>${opt.m.sla.length}</strong><span>SLAs missed</span></span>
        <span class="rp-metric"><strong>${opt.moves.length}</strong><span>tasks moved</span></span>
      </div>
      <p class="rip-headline">${ex.headline}</p>
      ${opt.id === 'none'
        ? html`<p class="muted">Choosing no action changes nothing. Select option B or C above if you want to apply a plan.</p>`
        : html`<p>Approve <strong>${LETTER[opt.id]}: ${opt.label}</strong> to apply ${plural(opt.moves.length, 'change')}${board.scenario.incident ? ' and add the urgent incident to the plan' : ''}. The decision is saved in the activity log.</p>`}
      <div class="u-row u-wrap">
        <button type="button" class="btn-primary" data-action="rip-approve" data-option="${opt.id}" ${manager && opt.id !== 'none' ? '' : 'disabled'}>${icon('check', 16)}Approve and apply</button>
        ${manager ? '' : html`<span class="muted small">Only an active manager can approve.</span>`}
      </div>
    </div>

    <h3 class="u-mt">What this means, in plain words</h3>
    <p class="muted small">Option ${LETTER[opt.id]}: ${opt.label}</p>
    <ul class="u-list">${ex.what.map((w) => html`<li><span>${w}</span></li>`)}</ul>
    ${ex.who.length ? html`<h3 class="u-mt">Who is affected</h3><ul class="u-list">${ex.who.map((w) => html`<li><span>${w}</span></li>`)}</ul>` : ''}
    ${ex.stake.length ? html`<h3 class="u-mt">Why it matters</h3><ul class="u-list">${ex.stake.map((w) => html`<li><span>${w}</span></li>`)}</ul>` : ''}
    <div class="callout u-mt">${icon('sparkles', 20)}<div>
      <strong>Why SyncAI suggests ${rec ? `option ${LETTER[rec.id]}` : 'a manager decision'}</strong><br />
      ${board.recommendation.rationale}
      <br /><span class="muted small">SyncAI always checks safety first, then mandatory deadlines, then service to residents, then how urgent the concern really is.</span>
    </div></div>
    <details class="rp-more u-mt"><summary>How this was worked out</summary>
      <ul class="u-list">${board.assumptions.map((a) => html`<li><span>${a}</span></li>`)}</ul>
    </details>
    ${stepNav(4, 0, '')}
  </section>`;
}

function recap(s, board, done) {
  const moves = done.moves || [];
  return html`<section class="panel rp-panel" aria-labelledby="rip-done-h">
    <div class="callout">${icon('check', 20)}<div>
      <h2 id="rip-done-h" style="font-size:1.0625rem;margin:0 0 4px">Decision recorded</h2>
      <strong>${done.optionLabel}</strong> for ${done.label}. ${done.changed} change${done.changed === 1 ? ' was' : 's were'} applied by ${done.by}.<br />
      ${done.summary}
    </div></div>
    ${moves.length ? html`<h3 class="u-mt">What changed</h3>${limited(moves, (m) => html`<li class="rp-task"><span><strong>${m}</strong></span></li>`, { n: 5, noun: 'more changes' })}` : ''}
    <p class="muted small u-mt">It is in the Activity log. To run this scenario again, use Reset demo data in Settings.</p>
  </section>`;
}

// ----- page -----

export default {
  render(s) {
    const board = buildBoard(s, rippleView.scenarioId);
    const done = lastDecision(s, rippleView.scenarioId);
    const step = Math.min(5, Math.max(1, rippleView.step || 1));
    rippleView.step = step;
    const body = board.empty
      ? html`${scenarioPicker()}<section class="panel rp-panel u-mt"><div class="callout">${icon('info', 20)}<div><strong>Nobody is marked absent today.</strong><br />Mark an officer as MC on the <button type="button" class="btn-subtle btn-sm" data-action="nav-go" data-section="attendance">Attendance page</button>, then come back to see the knock-on effects.</div></div></section>`
      : done
      ? recap(s, board, done)
      : [stepDisruption, stepAffected, stepDownstream, stepOptions, stepDecision][step - 1](s, board);
    return html`
      <header class="page-hero">
        <span class="page-hero-icon" aria-hidden="true">${icon('radar', 28)}</span>
        <div class="page-hero-text">
          <p class="page-hero-eyebrow">Operationally aware AI scheduling</p>
          <h1>Ripple Intelligence</h1>
          <p>When something urgent happens, see what it knocks over, compare your options as a real day plan, and approve the best one before anything changes.</p>
        </div>
      </header>
      ${board.empty ? '' : banner(s, board, done)}
      ${board.empty ? '' : stepper(done)}
      <div class="u-mt">${body}</div>
    `;
  },
};

const scrollToSteps = () => {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => document.getElementById('rip-stepper')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
};

/** Click handling for this page. Returns true when the click was handled. */
export function handleRippleClick(e) {
  const el = e.target.closest('[data-action^="rip-"]');
  if (!el) return false;
  const action = el.dataset.action;
  if (action === 'rip-scenario') {
    rippleView.scenarioId = el.dataset.scenario;
    rippleView.optionId = null;
    rippleView.step = 1;
    rippleView.bar = null;
    update(() => {});
  } else if (action === 'rip-step') {
    rippleView.step = Math.min(5, Math.max(1, Number(el.dataset.step) || 1));
    rippleView.bar = null;
    update(() => {});
    scrollToSteps();
  } else if (action === 'rip-review-rec') {
    rippleView.optionId = el.dataset.option;
    rippleView.step = 5;
    update(() => {});
    scrollToSteps();
  } else if (action === 'rip-option') {
    rippleView.optionId = el.dataset.option;
    rippleView.bar = null;
    update(() => {});
  } else if (action === 'rip-gantt-mode') {
    rippleView.ganttMode = el.dataset.mode;
    rippleView.bar = null;
    update(() => {});
  } else if (action === 'rip-bar') {
    rippleView.bar = rippleView.bar === el.dataset.key ? null : el.dataset.key;
    update(() => {});
  } else if (action === 'rip-explore') {
    rippleView.exploreId = rippleView.exploreId === el.dataset.task ? null : el.dataset.task;
    update(() => {});
  } else if (action === 'rip-approve') {
    const live = getState();
    if (!isManager(live) || getCurrentUser(live).status !== 'active') {
      toast('Only an active manager can approve this.', 'error');
      return true;
    }
    let changed = 0;
    update((s) => {
      changed = applyDecision(s, rippleView.scenarioId, el.dataset.option, actorName(s));
    });
    rippleView.bar = null;
    toast(changed ? `Approved. ${changed} change${changed === 1 ? '' : 's'} applied.` : 'Nothing to apply for that option.', changed ? 'success' : 'info');
  } else {
    return false;
  }
  return true;
}
