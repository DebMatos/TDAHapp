const parseTimestamp = (value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
};

export const getChronometerDurationMs = (sessions, taskId, now = new Date().toISOString()) => {
  const nowMs = parseTimestamp(now);
  if (!Array.isArray(sessions) || nowMs === null) return 0;

  return sessions
    .filter((session) => session.taskId === taskId)
    .reduce((total, session) => {
      const startMs = parseTimestamp(session.startedAt);
      const endMs = session.endedAt === null ? nowMs : parseTimestamp(session.endedAt);
      if (startMs === null || endMs === null) return total;
      return total + Math.max(0, endMs - startMs);
    }, 0);
};

export const formatChronometerDuration = (milliseconds) => {
  const totalSeconds = Math.floor(Math.max(0, Number(milliseconds) || 0) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

// Share of the estimate still left, from 1 (just started) down to 0 (estimate used up).
export const getRemainingEstimateFraction = (milliseconds, estimatedMinutes) => {
  const estimateMs = Number(estimatedMinutes) * 60000;
  if (!Number.isFinite(estimateMs) || estimateMs <= 0) return null;
  const elapsed = Math.max(0, Number(milliseconds) || 0);
  return Math.max(0, Math.min(1, 1 - elapsed / estimateMs));
};

export const formatEstimate = (minutes) => {
  const total = Math.round(Number(minutes) || 0);
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
};
