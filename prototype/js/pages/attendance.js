// Attendance page (104) with the MC reshuffle (051).
// Managers see and edit the whole team. Team members can only check themselves in and out.
//
// Layout, top to bottom: a team-status strip you can read at a glance, an alert
// when someone is away and work needs a new owner, the roster, then the reshuffle.

import { absentOfficers, applyReshuffle, attendanceSummary, checkIn, checkOut, clearAbsence, markAbsent, proposeReshuffle } from '../attendance.js';
import { getCurrentUser, getOfficer, getState, initials, isManager, update } from '../state.js';
import { NOW_TIME, TODAY, fmtLongDay } from '../time.js';
import { html, icon, pct, toast } from '../ui.js';

const STATUS_BADGE = { in: 'success', out: 'neutral', pending: 'warning', mc: 'danger', leave: 'brand', away: 'neutral' };
const STATUS_TONE = { in: 'ok', out: 'ok', pending: 'warn', mc: 'bad', leave: 'info', away: 'info' };

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const firstName = (o) => o.name.split(' ')[0];

// ----- 1. the team-status strip -----

function statusStrip(sum) {
  const by = (fn) => sum.rows.filter(fn).map((r) => r.officer);
  const groups = [
    { id: 'ok', label: 'Present', hint: 'Checked in today', people: by((r) => r.status.group === 'present') },
    { id: 'warn', label: 'Not in yet', hint: 'Yet to check in', people: by((r) => r.status.group === 'pending') },
    { id: 'bad', label: 'On MC', hint: 'Medical leave', people: by((r) => r.status.id === 'mc') },
    { id: 'info', label: 'Away', hint: 'Leave or unavailable', people: by((r) => r.status.group === 'absent' && r.status.id !== 'mc') },
  ];
  const summary = groups.map((g) => `${g.label} ${g.people.length}`).join(', ');
  return html`<section class="at-strip" aria-label="Team status today">
    <div class="at-strip-head"><h2>Team today</h2><span class="muted small">${fmtLongDay(TODAY)} · ${plural(sum.total, 'officer')}</span></div>
    <div class="at-bar" role="img" aria-label="${summary}">
      ${groups.map((g) => (g.people.length ? html`<span class="at-seg at-${g.id}" style="flex:${g.people.length}"></span>` : ''))}
    </div>
    <ul class="at-tiles">
      ${groups.map(
        (g) => html`<li class="at-tile at-${g.id} ${g.people.length ? '' : 'is-zero'}">
          <strong class="at-num">${g.people.length}</strong>
          <span class="at-tile-label">${g.label}</span>
          <span class="at-tile-who">${g.people.length ? g.people.slice(0, 3).map(firstName).join(', ') + (g.people.length > 3 ? ` +${g.people.length - 3}` : '') : g.hint}</span>
        </li>`,
      )}
    </ul>
  </section>`;
}

// ----- 2. the MC alert that links Attendance to Ripple -----

function mcAlert(s, resh) {
  const absent = absentOfficers(s);
  const n = resh.proposals.length + resh.unassigned.length;
  if (!absent.length || !n) return '';
  const who = absent.map((o) => o.name).join(' and ');
  return html`<section class="at-alert" role="alert">
    <span class="at-alert-icon" aria-hidden="true">${icon('alert', 24)}</span>
    <div class="at-alert-text">
      <strong>${who} ${absent.length > 1 ? 'are' : 'is'} away today</strong>
      <p>${plural(n, 'open task')} ${n === 1 ? 'needs' : 'need'} a new owner. SyncAI has already suggested who takes each one.</p>
    </div>
    <div class="at-alert-actions">
      <button type="button" class="btn-primary" data-action="att-goto-reshuffle">Review the reshuffle</button>
      <a class="btn-secondary" href="#ripple" data-action="nav-go" data-section="ripple">${icon('radar', 16)}See knock-on effects</a>
    </div>
  </section>`;
}

// ----- 3. the roster -----

function rowActions(s, row, manager) {
  const { officer, status } = row;
  const mine = officer.id === s.currentOfficerId;
  const id = officer.id;
  const button = (action, label, kind = 'secondary', extra = '') =>
    html`<button type="button" class="btn-sm btn-${kind}" data-action="${action}" data-officer="${id}" ${extra}>${label}</button>`;

  if (!manager && !mine) return html`<span class="muted small">View only</span>`;
  if (status.group === 'absent') return manager ? button('att-clear', 'Mark as back') : html`<span class="muted small">Ask your manager</span>`;
  const main = [];
  if (status.id === 'pending') main.push(button('att-check-in', 'Check in', 'primary'));
  if (status.id === 'in') main.push(button('att-check-out', 'Check out'));
  if (status.id === 'out') main.push(button('att-check-in', 'Check in again'));
  const away = manager ? [button('att-absent-mc', 'Mark MC', 'subtle'), button('att-absent-leave', 'Mark leave', 'subtle')] : [];
  return html`<div class="at-actions">${main.length ? html`<span class="at-actions-main">${main}</span>` : ''}${away.length ? html`<span class="at-actions-away" aria-label="Mark as away">${away}</span>` : ''}</div>`;
}

function roster(s, manager, sum) {
  return html`<section class="panel" aria-labelledby="att-roster-h">
    <div class="panel-head">
      <div>
        <h2 id="att-roster-h">Today’s roster</h2>
        <p class="muted small">${manager ? 'Check people in, or mark who is away.' : 'Check yourself in and out.'}</p>
      </div>
    </div>
    <div class="table-wrap">
      <table class="data-table at-table" aria-label="Attendance today">
        <thead><tr><th scope="col">Officer</th><th scope="col">Zone</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
        <tbody>
          ${sum.rows.map(
            (row) => html`<tr class="at-row at-${STATUS_TONE[row.status.id] || 'info'}">
              <th scope="row"><span class="u-row"><span class="account-avatar sm" aria-hidden="true">${initials(row.officer.name)}</span><span><strong>${row.officer.name}</strong><br /><span class="muted small">${row.officer.title}</span></span></span></th>
              <td data-label="Zone">${row.officer.zone}</td>
              <td data-label="Status"><span class="badge badge-${STATUS_BADGE[row.status.id] || 'neutral'} at-badge"><i class="at-dot" aria-hidden="true"></i>${row.status.label}</span></td>
              <td data-label="Actions">${rowActions(s, row, manager)}</td>
            </tr>`,
          )}
        </tbody>
      </table>
    </div>
    <p class="muted small u-mt-sm">${icon('shield', 14)} Only the type of absence is kept. Medical details are never recorded.</p>
  </section>`;
}

// ----- 4. the MC reshuffle (051) -----

function util(snap, id) {
  return snap.team.find((t) => t.id === id)?.weekUtil ?? null;
}

function reshuffle(s, r) {
  const absent = absentOfficers(s);
  if (!absent.length) {
    return html`<section class="panel" id="att-reshuffle" aria-labelledby="att-resh-h">
      <div class="panel-head"><div><h2 id="att-resh-h">MC reshuffle</h2><p class="muted small">When someone is marked MC or on leave, SyncAI suggests who takes over their open work.</p></div></div>
      <div class="callout">${icon('info', 20)}<div>Everyone is in today, so there is nothing to reshuffle. Mark an officer as MC above to see it work.</div></div>
    </section>`;
  }

  const receivers = [...new Set(r.proposals.map((p) => p.toId))];
  const affected = [...absent.map((o) => o.id), ...receivers];
  return html`<section class="panel" id="att-reshuffle" aria-labelledby="att-resh-h">
    <div class="panel-head">
      <div>
        <h2 id="att-resh-h">MC reshuffle</h2>
        <p class="muted small">${absent.map((o) => o.name).join(', ')} ${absent.length > 1 ? 'are' : 'is'} away today. SyncAI suggests who takes over the open work, most urgent first. Nothing changes until a manager approves.</p>
      </div>
      <span class="tag tag-brand">Explainable AI</span>
    </div>

    <ul class="at-resh-sum" aria-label="Reshuffle summary">
      <li><strong>${r.proposals.length}</strong><span>tasks to hand over</span></li>
      <li class="${r.unassigned.length ? 'is-bad' : ''}"><strong>${r.unassigned.length}</strong><span>need a manager</span></li>
      <li><strong>${receivers.length}</strong><span>${receivers.length === 1 ? 'officer takes' : 'officers take'} extra work</span></li>
    </ul>

    ${r.proposals.length || r.unassigned.length
      ? html`<div class="table-wrap">
          <table class="data-table at-table" aria-label="Proposed reshuffle">
            <thead><tr><th scope="col">Task</th><th scope="col">Due</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Why this person</th></tr></thead>
            <tbody>
              ${r.proposals.map(
                (p) => html`<tr>
                  <th scope="row">${p.title}${p.safety ? html` <span class="tag tag-danger">Safety</span>` : ''}${p.statutory ? html` <span class="tag tag-warning">Mandatory</span>` : ''}</th>
                  <td data-label="Due">${p.due}</td>
                  <td data-label="From">${p.fromName}</td>
                  <td data-label="To"><strong>${p.toName}</strong></td>
                  <td data-label="Why" class="small">${p.reasons.slice(0, 3).join(', ')}${p.alternatives.length ? html`<br /><span class="muted">Also considered: ${p.alternatives.join(', ')}</span>` : ''}</td>
                </tr>`,
              )}
              ${r.unassigned.map(
                (p) => html`<tr>
                  <th scope="row">${p.title}</th>
                  <td data-label="Due">${p.due}</td>
                  <td data-label="From">${p.fromName}</td>
                  <td data-label="To"><span class="badge badge-danger">Needs a manager</span></td>
                  <td data-label="Why" class="small">${p.reason}</td>
                </tr>`,
              )}
            </tbody>
          </table>
        </div>`
      : html`<div class="callout">${icon('info', 20)}<div>${absent.map((o) => o.name).join(', ')} ${absent.length > 1 ? 'have' : 'has'} no open tasks, so nothing needs to move.</div></div>`}

    <h3 class="u-mt">Team load this week, before and after</h3>
    <div class="att-load">
      ${affected.map((id) => {
        const o = getOfficer(s, id);
        const before = util(r.before, id);
        const after = util(r.after, id);
        const away = absent.some((a) => a.id === id);
        return html`<div class="att-load-row">
          <span class="u-row"><span class="account-avatar sm" aria-hidden="true">${initials(o.name)}</span><strong>${o.name}</strong></span>
          <span class="att-load-values">${away ? html`<span class="muted">Away today</span>` : html`<span>${pct(before)}</span><span aria-hidden="true">${icon('arrow', 14)}</span><strong class="${after > 1 ? 'u-bad' : after > before ? '' : 'u-good'}">${pct(after)}</strong>`}</span>
        </div>`;
      })}
    </div>

    ${isManager(s) && r.proposals.length
      ? html`<div class="u-row u-wrap u-mt">
          <button type="button" class="btn-primary" data-action="att-reshuffle-apply">${icon('check', 16)}Approve and apply ${r.proposals.length === 1 ? '1 move' : `${r.proposals.length} moves`}</button>
          <a class="btn-secondary" href="#ripple" data-action="nav-go" data-section="ripple">${icon('sparkle', 16)}See the knock-on effects</a>
        </div>`
      : ''}
  </section>`;
}

export default {
  render(s) {
    const manager = isManager(s);
    const sum = attendanceSummary(s);
    const user = getCurrentUser(s);
    const resh = manager ? proposeReshuffle(s) : null;
    return html`
      <header class="page-hero">
        <span class="page-hero-icon" aria-hidden="true">${icon('users', 28)}</span>
        <div class="page-hero-text">
          <p class="page-hero-eyebrow">Team availability</p>
          <h1>Attendance</h1>
          <p>See who is in, who has not checked in and who is away. SyncAI plans only around people who are available, and moves work when someone is on MC.</p>
        </div>
      </header>

      ${statusStrip(sum)}
      ${manager ? mcAlert(s, resh) : ''}
      ${user.status === 'active' ? '' : html`<div class="callout warn">${icon('alert', 20)}<div>Your account is not active, so attendance is view only.</div></div>`}
      ${roster(s, manager, sum)}
      ${manager ? html`<div class="u-mt">${reshuffle(s, resh)}</div>` : ''}
    `;
  },
};

const scrollToReshuffle = () => {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => document.getElementById('att-reshuffle')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
};

/** Tasks that still need a new owner across the whole team, for the confirmation messages. */
function needMoving(s) {
  const r = proposeReshuffle(s);
  return r.proposals.length + r.unassigned.length;
}

/** Click handling for this page. Returns true when the click was handled. */
export function handleAttendanceClick(e) {
  const el = e.target.closest('[data-action^="att-"]');
  if (!el) return false;
  const action = el.dataset.action;
  if (action === 'att-goto-reshuffle') {
    scrollToReshuffle();
    return true;
  }
  const id = el.dataset.officer;
  const live = getState();
  const manager = isManager(live);
  // Team members can only change their own check in and out. Everything else is for managers.
  const own = id === live.currentOfficerId && (action === 'att-check-in' || action === 'att-check-out');
  if (getCurrentUser(live).status !== 'active' || !(manager || own)) {
    toast('Only a manager can change this.', 'error');
    return true;
  }
  const name = getOfficer(live, id)?.name || 'Officer';

  if (action === 'att-check-in') {
    update((s) => checkIn(s, id));
    toast(`${name} checked in at ${NOW_TIME}.`, 'success');
  } else if (action === 'att-check-out') {
    update((s) => checkOut(s, id));
    toast(`${name} checked out at ${NOW_TIME}.`, 'info');
  } else if (action === 'att-absent-mc' || action === 'att-absent-leave') {
    const kind = action === 'att-absent-mc' ? 'mc' : 'leave';
    update((s) => markAbsent(s, id, kind));
    const n = needMoving(getState());
    toast(`${name} marked ${kind === 'mc' ? 'on MC' : 'on leave'}. ${n ? `${plural(n, 'task')} now ${n === 1 ? 'needs' : 'need'} a new owner. Review the reshuffle.` : 'No open tasks need to move.'}`, 'info');
  } else if (action === 'att-clear') {
    update((s) => clearAbsence(s, id));
    toast(`${name} is marked as back.`, 'success');
  } else if (action === 'att-reshuffle-apply') {
    let moved = 0;
    update((s) => {
      moved = applyReshuffle(s, proposeReshuffle(s).proposals);
    });
    toast(moved ? `${plural(moved, 'task')} moved. The change is in the activity log.` : 'Nothing to move.', moved ? 'success' : 'info');
  } else {
    return false;
  }
  return true;
}
