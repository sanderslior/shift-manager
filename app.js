const STORAGE_KEY = 'office-shift-manager';

const MIN_SHIFT_HOURS = 1;
const MAX_SHIFT_HOURS = 4;
const MIN_REST_HOURS = 4;
const DURATION_OPTIONS = [4, 3, 2, 1];

const DEFAULT_STATE = {
  workers: [
    { id: 'w1', name: 'Dan' },
    { id: 'w2', name: 'Dave' },
    { id: 'w3', name: 'Bob' },
    { id: 'w4', name: 'Linda' },
    { id: 'w5', name: 'Amy' },
    { id: 'w6', name: 'Charles' },
    { id: 'w7', name: 'Christian' },
    { id: 'w8', name: 'David' },
  ],
  shiftTypes: [
    { id: 's1', name: 'Watching main screen', color: '#6366f1' },
    { id: 's2', name: 'Watching side screen', color: '#8b5cf6' },
    { id: 's3', name: 'Manning the barista bar', color: '#f59e0b' },
    { id: 's4', name: 'Writing things down in meetings', color: '#22c55e' },
  ],
  shiftBlocks: [{ id: 'b1', name: 'Shin Gimel', startTime: '06:00', endTime: '18:00' }],
  assignments: [],
};

let state = loadState();
let refreshTimer = null;
let fillPreviewData = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const loaded = {
        workers: parsed.workers ?? DEFAULT_STATE.workers,
        shiftTypes: parsed.shiftTypes ?? DEFAULT_STATE.shiftTypes,
        shiftBlocks: parsed.shiftBlocks ?? DEFAULT_STATE.shiftBlocks,
        assignments: (parsed.assignments ?? []).map(normalizeAssignment),
      };
      return loaded;
    }
  } catch {
    // fall through
  }
  return structuredClone(DEFAULT_STATE);
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function uid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function timeToMinutes(timeStr) {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

function toDateStr(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function toTimeStr(date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function normalizeAssignment(a) {
  const copy = { ...a };
  if (!copy.endDate) {
    if (timeToMinutes(copy.endTime) <= timeToMinutes(copy.startTime)) {
      copy.endDate = addDays(copy.date, 1);
    } else {
      copy.endDate = copy.date;
    }
  }
  return copy;
}

function createAssignment({ workerId, shiftTypeId, date, startTime, durationHours }) {
  const start = parseDateTime(date, startTime);
  const end = new Date(start.getTime() + durationHours * 60 * 60 * 1000);
  const endDate = toDateStr(end);
  const endTime = toTimeStr(end);
  return normalizeAssignment({
    id: uid(),
    workerId,
    shiftTypeId,
    date,
    startTime,
    endTime,
    endDate,
  });
}

function getWorker(id) {
  return state.workers.find((w) => w.id === id);
}

function getShiftType(id) {
  return state.shiftTypes.find((s) => s.id === id);
}

function getShiftBlock(id) {
  return state.shiftBlocks.find((b) => b.id === id);
}

function parseDateTime(dateStr, timeStr) {
  return new Date(`${dateStr}T${timeStr}:00`);
}

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDate(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatTimeRange(a) {
  const start = assignmentStart(a);
  const end = assignmentEnd(a);
  let range = `${formatTime(start)} – ${formatTime(end)}`;
  if (a.endDate && a.endDate !== a.date) {
    range += ' (next day)';
  }
  return range;
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function assignmentStart(a) {
  return parseDateTime(a.date, a.startTime);
}

function assignmentEnd(a) {
  const endDate = a.endDate || a.date;
  return parseDateTime(endDate, a.endTime);
}

function assignmentDurationHours(a) {
  const ms = assignmentEnd(a) - assignmentStart(a);
  return Math.max(0, ms / (1000 * 60 * 60));
}

function blockEndDateTime(block, date) {
  const endDate =
    timeToMinutes(block.endTime) <= timeToMinutes(block.startTime) ? addDays(date, 1) : date;
  return parseDateTime(endDate, block.endTime);
}

function isAssignmentActive(a, now = new Date()) {
  const start = assignmentStart(a);
  const end = assignmentEnd(a);
  return now >= start && now < end;
}

function getActiveAssignments(now = new Date()) {
  return state.assignments.filter((a) => isAssignmentActive(a, now));
}

function getWorkerLocation(workerId, now = new Date()) {
  const active = getActiveAssignments(now).find((a) => a.workerId === workerId);
  if (!active) return null;
  const shift = getShiftType(active.shiftTypeId);
  return { assignment: active, shift };
}

function getWorkerAssignments(workerId, excludeId = null) {
  return state.assignments.filter((a) => a.workerId === workerId && a.id !== excludeId);
}

function assignmentsOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart;
}

function checkRestViolation(workerId, startDate, startTime, durationHours, excludeId = null, extraAssignments = []) {
  const newStart = parseDateTime(startDate, startTime);
  const newEnd = new Date(newStart.getTime() + durationHours * 60 * 60 * 1000);
  const allAssignments = [...getWorkerAssignments(workerId, excludeId), ...extraAssignments];

  for (const a of allAssignments) {
    const aStart = assignmentStart(a);
    const aEnd = assignmentEnd(a);
    const aDuration = assignmentDurationHours(a);

    if (assignmentsOverlap(newStart, newEnd, aStart, aEnd)) {
      return {
        type: 'overlap',
        assignment: a,
        message: `Overlaps with existing shift (${formatTimeRange(a)})`,
      };
    }

    const needsRest = durationHours >= MAX_SHIFT_HOURS || aDuration >= MAX_SHIFT_HOURS;
    if (!needsRest) continue;

    if (aEnd <= newStart) {
      const gapHours = (newStart - aEnd) / (1000 * 60 * 60);
      if (gapHours < MIN_REST_HOURS) {
        return {
          type: 'rest',
          assignment: a,
          gapHours,
          message: `Only ${gapHours.toFixed(1)}h rest after ${formatTimeRange(a)} (need ${MIN_REST_HOURS}h after a 4-hour shift)`,
        };
      }
    }

    if (newEnd <= aStart) {
      const gapHours = (aStart - newEnd) / (1000 * 60 * 60);
      if (gapHours < MIN_REST_HOURS) {
        return {
          type: 'rest',
          assignment: a,
          gapHours,
          message: `Only ${gapHours.toFixed(1)}h before next shift (${formatTimeRange(a)}) (need ${MIN_REST_HOURS}h after a 4-hour shift)`,
        };
      }
    }
  }

  return null;
}

function computeFairness(extraAssignments = []) {
  const totals = {};
  const byShift = {};

  for (const w of state.workers) {
    totals[w.id] = 0;
    byShift[w.id] = {};
    for (const s of state.shiftTypes) {
      byShift[w.id][s.id] = 0;
    }
  }

  for (const a of [...state.assignments, ...extraAssignments]) {
    const hours = assignmentDurationHours(a);
    if (totals[a.workerId] !== undefined) {
      totals[a.workerId] += hours;
      byShift[a.workerId][a.shiftTypeId] += hours;
    }
  }

  return { totals, byShift };
}

function workerFairnessScore(workerId, shiftTypeId, extraAssignments = []) {
  const { totals, byShift } = computeFairness(extraAssignments);
  const shiftHours = byShift[workerId]?.[shiftTypeId] ?? 0;
  const totalHours = totals[workerId] ?? 0;
  return shiftHours * 2 + totalHours;
}

function suggestFairestWorker(shiftTypeId, startDate, startTime, durationHours, extraAssignments = []) {
  let best = null;
  let bestScore = Infinity;

  for (const w of state.workers) {
    const violation = checkRestViolation(w.id, startDate, startTime, durationHours, null, extraAssignments);
    if (violation) continue;

    const score = workerFairnessScore(w.id, shiftTypeId, extraAssignments);
    if (score < bestScore) {
      bestScore = score;
      best = w;
    }
  }

  return best;
}

function pickWorkerForSlot(cursor, durationHours, shiftTypeId, poolAssignments) {
  const startDate = toDateStr(cursor);
  const startTime = toTimeStr(cursor);

  const eligible = state.workers
    .map((w) => ({
      worker: w,
      score: workerFairnessScore(w.id, shiftTypeId, poolAssignments),
      violation: checkRestViolation(w.id, startDate, startTime, durationHours, null, poolAssignments),
    }))
    .filter((x) => !x.violation)
    .sort((a, b) => a.score - b.score);

  return eligible[0]?.worker ?? null;
}

function fillShiftBlock(blockId, date, shiftTypeId, replaceExisting = false) {
  const block = getShiftBlock(blockId);
  if (!block) return { assignments: [], gaps: [] };

  const blockStart = parseDateTime(date, block.startTime);
  const blockEnd = blockEndDateTime(block, date);

  let pool = replaceExisting
    ? state.assignments.filter((a) => {
        if (a.shiftTypeId !== shiftTypeId) return true;
        const aStart = assignmentStart(a);
        const aEnd = assignmentEnd(a);
        return !assignmentsOverlap(aStart, aEnd, blockStart, blockEnd);
      })
    : [...state.assignments];

  const newAssignments = [];
  const gaps = [];
  let cursor = new Date(blockStart);

  while (cursor < blockEnd) {
    const remainingHours = (blockEnd - cursor) / (1000 * 60 * 60);
    let placed = false;

    for (const duration of DURATION_OPTIONS) {
      if (duration > remainingHours + 0.001) continue;

      const worker = pickWorkerForSlot(cursor, duration, shiftTypeId, [...pool, ...newAssignments]);
      if (!worker) continue;

      const startDate = toDateStr(cursor);
      const startTime = toTimeStr(cursor);
      const assignment = createAssignment({
        workerId: worker.id,
        shiftTypeId,
        date: startDate,
        startTime,
        durationHours: duration,
      });

      newAssignments.push(assignment);
      cursor = assignmentEnd(assignment);
      placed = true;
      break;
    }

    if (!placed) {
      const gapStart = new Date(cursor);
      cursor = new Date(cursor.getTime() + 60 * 60 * 1000);
      if (cursor > blockEnd) break;
      gaps.push({
        start: formatTime(gapStart),
        end: formatTime(cursor),
      });
    }
  }

  return { assignments: newAssignments, gaps };
}

function showToast(message, type = 'success') {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `toast ${type}`;
  el.hidden = false;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => {
    el.hidden = true;
  }, 2800);
}

function renderDatetime() {
  const el = document.getElementById('current-datetime');
  el.textContent = new Date().toLocaleString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderLiveBoard() {
  const board = document.getElementById('live-board');
  const offDuty = document.getElementById('off-duty');
  const now = new Date();
  const activeByShift = {};

  for (const s of state.shiftTypes) {
    activeByShift[s.id] = null;
  }

  for (const a of getActiveAssignments(now)) {
    activeByShift[a.shiftTypeId] = a;
  }

  board.innerHTML = state.shiftTypes
    .map((shift) => {
      const assignment = activeByShift[shift.id];
      const worker = assignment ? getWorker(assignment.workerId) : null;

      return `
        <div class="shift-card ${assignment ? 'active-shift' : ''}" style="--shift-color: ${shift.color}">
          <h3>${escapeHtml(shift.name)}</h3>
          ${
            worker
              ? `<div class="worker-name">${escapeHtml(worker.name)}</div>
                 <div class="time-range">${formatTimeRange(assignment)}</div>`
              : `<div class="empty">Unassigned</div>`
          }
        </div>
      `;
    })
    .join('');

  const onDutyIds = new Set(getActiveAssignments(now).map((a) => a.workerId));
  const offDutyWorkers = state.workers.filter((w) => !onDutyIds.has(w.id));

  offDuty.innerHTML =
    offDutyWorkers.length > 0
      ? offDutyWorkers.map((w) => `<span class="chip">${escapeHtml(w.name)}</span>`).join('')
      : '<span class="chip">Everyone is on shift</span>';
}

function renderSchedule() {
  const dateInput = document.getElementById('schedule-date');
  const list = document.getElementById('schedule-list');
  const selectedDate = dateInput.value || todayStr();
  const now = new Date();

  const dayAssignments = state.assignments
    .filter((a) => a.date === selectedDate || a.endDate === selectedDate)
    .sort((a, b) => assignmentStart(a) - assignmentStart(b));

  if (dayAssignments.length === 0) {
    list.innerHTML = `<div class="empty-state">No shifts scheduled for ${formatDate(selectedDate)}.</div>`;
    return;
  }

  list.innerHTML = dayAssignments
    .map((a) => {
      const worker = getWorker(a.workerId);
      const shift = getShiftType(a.shiftTypeId);
      const isCurrent = isAssignmentActive(a, now);
      const hours = assignmentDurationHours(a).toFixed(1);

      return `
        <div class="schedule-item ${isCurrent ? 'current' : ''}" style="--shift-color: ${shift?.color ?? '#6366f1'}">
          <div class="schedule-item-info">
            <strong>${escapeHtml(worker?.name ?? 'Unknown')}</strong>
            <span>${escapeHtml(shift?.name ?? 'Unknown')} · ${formatTimeRange(a)} (${hours}h)</span>
          </div>
          ${isCurrent ? '<span class="chip chip-live">Live now</span>' : '<span class="chip-spacer"></span>'}
          <div class="schedule-item-actions">
            <button class="btn btn-edit" data-edit-assignment="${a.id}">Edit</button>
            <button class="btn btn-danger" data-delete-assignment="${a.id}">Delete</button>
          </div>
        </div>
      `;
    })
    .join('');

  list.querySelectorAll('[data-delete-assignment]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.assignments = state.assignments.filter((a) => a.id !== btn.dataset.deleteAssignment);
      saveState();
      renderAll();
      showToast('Shift removed');
    });
  });

  list.querySelectorAll('[data-edit-assignment]').forEach((btn) => {
    btn.addEventListener('click', () => openEditAssignment(btn.dataset.editAssignment));
  });
}

function openEditAssignment(id) {
  const a = state.assignments.find((x) => x.id === id);
  if (!a) return;

  const worker = getWorker(a.workerId);
  const shift = getShiftType(a.shiftTypeId);
  const hours = Math.round(assignmentDurationHours(a));

  const newWorkerName = prompt('Worker name:', worker?.name ?? '');
  if (newWorkerName === null) return;

  const newShiftName = prompt('Shift name:', shift?.name ?? '');
  if (newShiftName === null) return;

  const newDate = prompt('Date (YYYY-MM-DD):', a.date);
  if (newDate === null) return;

  const newStart = prompt('Start time (HH:MM):', a.startTime);
  if (newStart === null) return;

  const newDuration = prompt(`Duration in hours (${MIN_SHIFT_HOURS}–${MAX_SHIFT_HOURS}):`, String(hours));
  if (newDuration === null) return;

  const duration = Math.min(MAX_SHIFT_HOURS, Math.max(MIN_SHIFT_HOURS, parseFloat(newDuration) || hours));

  let workerId = a.workerId;
  const existingWorker = state.workers.find(
    (w) => w.name.toLowerCase() === newWorkerName.trim().toLowerCase()
  );
  if (existingWorker) workerId = existingWorker.id;
  else if (newWorkerName.trim()) {
    workerId = uid();
    state.workers.push({ id: workerId, name: newWorkerName.trim() });
  }

  let shiftTypeId = a.shiftTypeId;
  const existingShift = state.shiftTypes.find(
    (s) => s.name.toLowerCase() === newShiftName.trim().toLowerCase()
  );
  if (existingShift) shiftTypeId = existingShift.id;
  else if (newShiftName.trim()) {
    shiftTypeId = uid();
    state.shiftTypes.push({ id: shiftTypeId, name: newShiftName.trim(), color: '#6366f1' });
  }

  const violation = checkRestViolation(workerId, newDate, newStart, duration, id);
  if (violation && !confirm(`Rest rule warning: ${violation.message}\n\nSave anyway?`)) return;

  const updated = createAssignment({
    workerId,
    shiftTypeId,
    date: newDate,
    startTime: newStart,
    durationHours: duration,
  });
  updated.id = id;

  const idx = state.assignments.findIndex((x) => x.id === id);
  state.assignments[idx] = updated;

  saveState();
  renderAll();
  showToast('Shift updated');
}

function renderFairness() {
  const { totals, byShift } = computeFairness();
  const table = document.getElementById('fairness-table');
  const byShiftEl = document.getElementById('fairness-by-shift');
  const maxTotal = Math.max(...Object.values(totals), 1);

  const rows = state.workers
    .map((w) => {
      const hours = totals[w.id] ?? 0;
      const pct = (hours / maxTotal) * 100;
      const isHigh = hours === maxTotal && maxTotal > 0;

      const shiftBreakdown = state.shiftTypes
        .map((s) => {
          const h = byShift[w.id][s.id] ?? 0;
          return h > 0 ? `${s.name.split(' ').slice(0, 2).join(' ')}: ${h.toFixed(1)}h` : null;
        })
        .filter(Boolean)
        .join(' · ');

      return `
        <tr>
          <td><strong>${escapeHtml(w.name)}</strong></td>
          <td>${hours.toFixed(1)}h</td>
          <td class="bar-cell">
            <div class="bar-track">
              <div class="bar-fill ${isHigh ? 'high' : ''}" style="width: ${pct}%"></div>
            </div>
          </td>
          <td class="breakdown-cell">${escapeHtml(shiftBreakdown) || '—'}</td>
        </tr>
      `;
    })
    .join('');

  table.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Worker</th>
          <th>Total hours</th>
          <th>Load</th>
          <th>Breakdown</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  byShiftEl.innerHTML = state.shiftTypes
    .map((shift) => {
      const workerHours = state.workers
        .map((w) => ({ name: w.name, hours: byShift[w.id][shift.id] ?? 0 }))
        .sort((a, b) => a.hours - b.hours);

      return `
        <div class="mini-fairness-card" style="--shift-color: ${shift.color}">
          <h4>${escapeHtml(shift.name)}</h4>
          ${workerHours
            .map(
              (wh) => `
            <div class="mini-row">
              <span>${escapeHtml(wh.name)}</span>
              <span class="hours">${wh.hours.toFixed(1)}h</span>
            </div>
          `
            )
            .join('')}
        </div>
      `;
    })
    .join('');
}

function renderManage() {
  const workerList = document.getElementById('worker-list');
  const shiftList = document.getElementById('shift-list');
  const blockList = document.getElementById('block-list');

  workerList.innerHTML = state.workers
    .map(
      (w) => `
      <li class="manage-item">
        <input class="name-input" type="text" value="${escapeHtml(w.name)}" data-worker-id="${w.id}" />
        <button class="btn btn-danger" data-remove-worker="${w.id}">Remove</button>
      </li>
    `
    )
    .join('');

  shiftList.innerHTML = state.shiftTypes
    .map(
      (s) => `
      <li class="manage-item">
        <span class="color-dot" style="background: ${s.color}"></span>
        <input class="name-input" type="text" value="${escapeHtml(s.name)}" data-shift-id="${s.id}" />
        <input type="color" value="${s.color}" data-shift-color="${s.id}" title="Color" />
        <button class="btn btn-danger" data-remove-shift="${s.id}">Remove</button>
      </li>
    `
    )
    .join('');

  blockList.innerHTML = state.shiftBlocks
    .map(
      (b) => `
      <li class="manage-item manage-item-block">
        <input class="name-input" type="text" value="${escapeHtml(b.name)}" data-block-name="${b.id}" />
        <input type="time" value="${b.startTime}" data-block-start="${b.id}" />
        <span class="block-sep">–</span>
        <input type="time" value="${b.endTime}" data-block-end="${b.id}" />
        <button class="btn btn-danger" data-remove-block="${b.id}">Remove</button>
      </li>
    `
    )
    .join('');

  bindManageEvents();
}

function bindManageEvents() {
  document.querySelectorAll('[data-worker-id]').forEach((input) => {
    input.onchange = () => {
      const w = getWorker(input.dataset.workerId);
      if (w) {
        w.name = input.value.trim() || w.name;
        saveState();
        populateSelects();
        renderAll();
        showToast('Worker updated');
      }
    };
  });

  document.querySelectorAll('[data-remove-worker]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.removeWorker;
      if (!confirm('Remove this worker? Their past assignments will also be removed.')) return;
      state.workers = state.workers.filter((w) => w.id !== id);
      state.assignments = state.assignments.filter((a) => a.workerId !== id);
      saveState();
      renderAll();
      showToast('Worker removed');
    };
  });

  document.querySelectorAll('[data-shift-id]').forEach((input) => {
    input.onchange = () => {
      const s = getShiftType(input.dataset.shiftId);
      if (s) {
        s.name = input.value.trim() || s.name;
        saveState();
        populateSelects();
        renderAll();
        showToast('Shift updated');
      }
    };
  });

  document.querySelectorAll('[data-shift-color]').forEach((input) => {
    input.onchange = () => {
      const s = getShiftType(input.dataset.shiftColor);
      if (s) {
        s.color = input.value;
        saveState();
        renderAll();
      }
    };
  });

  document.querySelectorAll('[data-remove-shift]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.removeShift;
      if (!confirm('Remove this shift type? Related assignments will also be removed.')) return;
      state.shiftTypes = state.shiftTypes.filter((s) => s.id !== id);
      state.assignments = state.assignments.filter((a) => a.shiftTypeId !== id);
      saveState();
      renderAll();
      showToast('Shift type removed');
    };
  });

  document.querySelectorAll('[data-block-name]').forEach((input) => {
    input.onchange = () => {
      const b = getShiftBlock(input.dataset.blockName);
      if (b) {
        b.name = input.value.trim() || b.name;
        saveState();
        populateSelects();
        showToast('Block updated');
      }
    };
  });

  document.querySelectorAll('[data-block-start]').forEach((input) => {
    input.onchange = () => {
      const b = getShiftBlock(input.dataset.blockStart);
      if (b) {
        b.startTime = input.value;
        saveState();
        populateSelects();
      }
    };
  });

  document.querySelectorAll('[data-block-end]').forEach((input) => {
    input.onchange = () => {
      const b = getShiftBlock(input.dataset.blockEnd);
      if (b) {
        b.endTime = input.value;
        saveState();
        populateSelects();
      }
    };
  });

  document.querySelectorAll('[data-remove-block]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.removeBlock;
      if (!confirm('Remove this shift block?')) return;
      state.shiftBlocks = state.shiftBlocks.filter((b) => b.id !== id);
      saveState();
      renderAll();
      showToast('Block removed');
    };
  });
}

function populateSelects() {
  const workerSelect = document.getElementById('assign-worker');
  const shiftSelect = document.getElementById('assign-shift');
  const fillBlock = document.getElementById('fill-block');
  const fillShift = document.getElementById('fill-shift-type');

  const workerOptions = state.workers
    .map((w) => `<option value="${w.id}">${escapeHtml(w.name)}</option>`)
    .join('');
  workerSelect.innerHTML = workerOptions;

  const shiftOptions = state.shiftTypes
    .map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`)
    .join('');
  shiftSelect.innerHTML = shiftOptions;
  fillShift.innerHTML = shiftOptions;

  fillBlock.innerHTML = state.shiftBlocks
    .map((b) => {
      const endLabel = timeToMinutes(b.endTime) <= timeToMinutes(b.startTime) ? `${b.endTime} (+1)` : b.endTime;
      return `<option value="${b.id}">${escapeHtml(b.name)} (${b.startTime} – ${endLabel})</option>`;
    })
    .join('');
}

function populateAssignForm() {
  populateSelects();
  document.getElementById('assign-date').value = todayStr();
  document.getElementById('fill-date').value = todayStr();

  const now = new Date();
  const roundedMinutes = Math.ceil(now.getMinutes() / 15) * 15;
  const startHour = roundedMinutes >= 60 ? now.getHours() + 1 : now.getHours();
  const startMin = roundedMinutes >= 60 ? 0 : roundedMinutes;
  document.getElementById('assign-start').value = `${String(startHour).padStart(2, '0')}:${String(startMin).padStart(2, '0')}`;

  updateFairSuggestion();
  updateRestWarning();
}

function updateFairSuggestion() {
  const shiftId = document.getElementById('assign-shift').value;
  const date = document.getElementById('assign-date').value;
  const startTime = document.getElementById('assign-start').value;
  const duration = parseFloat(document.getElementById('assign-duration').value);
  const el = document.getElementById('fair-suggestion');

  if (!shiftId || !date || !startTime) {
    el.textContent = '';
    return;
  }

  const suggested = suggestFairestWorker(shiftId, date, startTime, duration);
  const shift = getShiftType(shiftId);

  if (suggested) {
    const { totals, byShift } = computeFairness();
    const shiftH = (byShift[suggested.id][shiftId] ?? 0).toFixed(1);
    const totalH = (totals[suggested.id] ?? 0).toFixed(1);
    el.innerHTML = `Fairest pick for <strong>${escapeHtml(shift?.name ?? 'this shift')}</strong>: <strong>${escapeHtml(suggested.name)}</strong> (${shiftH}h on this shift, ${totalH}h total)`;
  } else {
    el.innerHTML = `No worker available for this slot without breaking the ${MIN_REST_HOURS}h rest rule after 4-hour shifts. Try a shorter duration.`;
  }
}

function updateRestWarning() {
  const workerId = document.getElementById('assign-worker').value;
  const date = document.getElementById('assign-date').value;
  const startTime = document.getElementById('assign-start').value;
  const duration = parseFloat(document.getElementById('assign-duration').value);
  const el = document.getElementById('rest-warning');

  if (!workerId || !date || !startTime) {
    el.hidden = true;
    return;
  }

  const violation = checkRestViolation(workerId, date, startTime, duration);
  if (violation) {
    el.textContent = violation.message;
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}

function handleAssignSubmit(e) {
  e.preventDefault();

  const workerId = document.getElementById('assign-worker').value;
  const shiftTypeId = document.getElementById('assign-shift').value;
  const date = document.getElementById('assign-date').value;
  const startTime = document.getElementById('assign-start').value;
  const duration = parseFloat(document.getElementById('assign-duration').value);

  const violation = checkRestViolation(workerId, date, startTime, duration);
  if (violation) {
    if (!confirm(`${violation.message}\n\nAssign anyway?`)) return;
  }

  const assignment = createAssignment({
    workerId,
    shiftTypeId,
    date,
    startTime,
    durationHours: duration,
  });

  state.assignments.push(assignment);
  saveState();
  renderAll();
  showToast(`Shift assigned to ${getWorker(workerId)?.name}`);
  switchTab('board');
}

function renderFillPreview(result) {
  const area = document.getElementById('fill-preview-area');
  const list = document.getElementById('fill-preview-list');
  const summary = document.getElementById('fill-preview-summary');
  const shift = getShiftType(document.getElementById('fill-shift-type').value);

  if (!result || result.assignments.length === 0) {
    area.hidden = false;
    list.innerHTML = `<div class="empty-state">Could not fill any slots. Try a different date or shift role.</div>`;
    summary.textContent = '';
    return;
  }

  area.hidden = false;
  list.innerHTML = result.assignments
    .map((a) => {
      const worker = getWorker(a.workerId);
      const hours = assignmentDurationHours(a).toFixed(0);
      return `
        <div class="schedule-item" style="--shift-color: ${shift?.color ?? '#6366f1'}">
          <div class="schedule-item-info">
            <strong>${escapeHtml(worker?.name ?? 'Unknown')}</strong>
            <span>${formatTimeRange(a)} (${hours}h)</span>
          </div>
          <span class="chip-spacer"></span>
          <span class="chip">New</span>
        </div>
      `;
    })
    .join('');

  const totalHours = result.assignments.reduce((sum, a) => sum + assignmentDurationHours(a), 0);
  const gapText =
    result.gaps.length > 0
      ? ` ${result.gaps.length} uncovered hour(s): ${result.gaps.map((g) => `${g.start}–${g.end}`).join(', ')}.`
      : '';
  summary.textContent = `${result.assignments.length} shifts (${totalHours.toFixed(0)}h total).${gapText}`;
}

function handleFillPreview() {
  const blockId = document.getElementById('fill-block').value;
  const shiftTypeId = document.getElementById('fill-shift-type').value;
  const date = document.getElementById('fill-date').value;

  fillPreviewData = fillShiftBlock(blockId, date, shiftTypeId, false);
  renderFillPreview(fillPreviewData);
}

function handleFillSubmit(e) {
  e.preventDefault();

  const blockId = document.getElementById('fill-block').value;
  const shiftTypeId = document.getElementById('fill-shift-type').value;
  const date = document.getElementById('fill-date').value;
  const block = getShiftBlock(blockId);

  const replace = confirm(
    `Apply auto-fill for "${block?.name}" on ${formatDate(date)}?\n\nThis replaces any existing assignments for this shift role during that block.`
  );
  if (!replace) return;

  const result = fillShiftBlock(blockId, date, shiftTypeId, true);
  state.assignments.push(...result.assignments);
  saveState();
  fillPreviewData = result;
  renderFillPreview(result);
  renderAll();
  showToast(`Added ${result.assignments.length} shifts`);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function switchTab(tabId) {
  document.querySelectorAll('.tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === tabId);
  });
  document.querySelectorAll('.panel').forEach((p) => {
    const isActive = p.id === `panel-${tabId}`;
    p.classList.toggle('active', isActive);
    p.hidden = !isActive;
  });
}

function renderAll() {
  renderDatetime();
  renderLiveBoard();
  renderSchedule();
  renderFairness();
  renderManage();
  populateAssignForm();
}

function setupTabs() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });
}

function setupForms() {
  document.getElementById('assign-form').addEventListener('submit', handleAssignSubmit);
  document.getElementById('fill-form').addEventListener('submit', handleFillSubmit);
  document.getElementById('fill-preview').addEventListener('click', handleFillPreview);

  ['assign-shift', 'assign-date', 'assign-start', 'assign-duration'].forEach((id) => {
    document.getElementById(id).addEventListener('change', () => {
      updateFairSuggestion();
      updateRestWarning();
    });
  });

  document.getElementById('assign-worker').addEventListener('change', updateRestWarning);

  document.getElementById('suggest-fair').addEventListener('click', () => {
    const shiftId = document.getElementById('assign-shift').value;
    const date = document.getElementById('assign-date').value;
    const startTime = document.getElementById('assign-start').value;
    const duration = parseFloat(document.getElementById('assign-duration').value);
    const suggested = suggestFairestWorker(shiftId, date, startTime, duration);
    if (suggested) {
      document.getElementById('assign-worker').value = suggested.id;
      updateRestWarning();
      showToast(`Selected ${suggested.name} (fairest pick)`);
    } else {
      showToast('No eligible worker for this slot', 'error');
    }
  });

  document.getElementById('add-worker-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('new-worker-name');
    const name = input.value.trim();
    if (!name) return;
    if (state.workers.some((w) => w.name.toLowerCase() === name.toLowerCase())) {
      showToast('Worker already exists', 'error');
      return;
    }
    state.workers.push({ id: uid(), name });
    input.value = '';
    saveState();
    renderAll();
    showToast(`Added ${name}`);
  });

  document.getElementById('add-shift-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const nameInput = document.getElementById('new-shift-name');
    const colorInput = document.getElementById('new-shift-color');
    const name = nameInput.value.trim();
    if (!name) return;
    state.shiftTypes.push({ id: uid(), name, color: colorInput.value });
    nameInput.value = '';
    saveState();
    renderAll();
    showToast(`Added shift: ${name}`);
  });

  document.getElementById('add-block-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('new-block-name').value.trim();
    const startTime = document.getElementById('new-block-start').value;
    const endTime = document.getElementById('new-block-end').value;
    if (!name) return;
    state.shiftBlocks.push({ id: uid(), name, startTime, endTime });
    document.getElementById('new-block-name').value = '';
    saveState();
    renderAll();
    showToast(`Added block: ${name}`);
  });

  document.getElementById('schedule-date').addEventListener('change', renderSchedule);
  document.getElementById('refresh-board').addEventListener('click', renderLiveBoard);
}

function startAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    renderDatetime();
    if (document.getElementById('panel-board').classList.contains('active')) renderLiveBoard();
    if (document.getElementById('panel-schedule').classList.contains('active')) renderSchedule();
  }, 30000);
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('schedule-date').value = todayStr();
  setupTabs();
  setupForms();
  renderAll();
  startAutoRefresh();
});
