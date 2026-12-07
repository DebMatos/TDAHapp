import {
  getSessionDurationMs,
  getTaskDurationMs,
} from '../domain/taskSessionModel';

// Convert the aggregate once, keeping the visible precision shared by the comparison.
const toDisplaySeconds = (minutes) =>
  Number.isFinite(minutes) ? Math.floor(Math.max(0, minutes) * 60 + 1e-8) : 0;

export const formatTrackingMinutes = (minutes) => {
  const totalSeconds = toDisplaySeconds(minutes);
  const hours = Math.floor(totalSeconds / 3600);
  const remaining = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  const base = hours ? `${hours}h ${String(remaining).padStart(2, '0')}min` : `${remaining} min`;
  if (!seconds) return base;
  return hours || remaining ? `${base} ${seconds}s` : `${seconds}s`;
};

export const getTrackingComparisonLabel = (recordedMinutes, estimatedMinutes) => {
  const difference = toDisplaySeconds(recordedMinutes) - toDisplaySeconds(estimatedMinutes);
  if (difference === 0) return 'Dentro do previsto';
  const duration = formatTrackingMinutes(Math.abs(difference) / 60);
  return difference < 0
    ? `${duration} abaixo do previsto`
    : `${duration} acima do previsto`;
};

const getLocalDateKey = (value) => {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const formatTime = (value) => new Intl.DateTimeFormat('pt-PT', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
}).format(new Date(value));

const formatDate = (value) => new Intl.DateTimeFormat('pt-PT', {
  day: 'numeric',
  month: 'long',
}).format(new Date(value));

export const buildTaskSessionHistory = (sessions, taskId, now = new Date().toISOString()) => {
  const unique = [...new Map(
    sessions.filter((session) => session.taskId === taskId).map((session) => [session.id, session]),
  ).values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

  const groups = [];
  for (const session of unique) {
    const key = getLocalDateKey(session.startedAt);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, label: formatDate(session.startedAt), sessions: [] };
      groups.push(group);
    }
    group.sessions.push({
      ...session,
      startLabel: formatTime(session.startedAt),
      endLabel: session.endedAt === null ? 'Em curso' : (
        getLocalDateKey(session.endedAt) === key
          ? formatTime(session.endedAt)
          : `${formatTime(session.endedAt)} (${formatDate(session.endedAt)})`
      ),
      durationMinutes: getSessionDurationMs(session, now) / 60000,
    });
  }

  return {
    sessions: unique,
    groups,
    totalMinutes: getTaskDurationMs(unique, taskId, now) / 60000,
  };
};

export const formatSessionTimestampInput = (timestamp) => {
  const date = new Date(timestamp);
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

export const parseSessionTimestampInput = (input, original) => {
  const value = input.trim();
  // Preserva milissegundos e o offset original numa hora ambígua.
  if (value === formatSessionTimestampInput(original)) return original;
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) throw new RangeError('Introduz a data e a hora no formato AAAA-MM-DD HH:MM:SS.');
  const [, year, month, day, hour, minute, seconds = '00'] = match;
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${seconds}`);
  const normalized = `${year}-${month}-${day} ${hour}:${minute}:${seconds}`;
  if (!Number.isFinite(date.getTime()) || formatSessionTimestampInput(date) !== normalized) {
    throw new RangeError('Introduz uma data e hora válidas.');
  }
  return date.toISOString();
};

export const getPlannedDurationMinutes = (activeDurationMs) =>
  activeDurationMs > 0 ? Math.max(1, Math.round(activeDurationMs / 60000)) : null;
