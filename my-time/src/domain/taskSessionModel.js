// Uma sessão representa um intervalo de execução real de uma tarefa.
// O horário planeado continua a pertencer ao modelo Task.

const parseTimestamp = (value, field) => {
  if (typeof value !== 'string') {
    throw new TypeError(`${field} deve ser uma data ISO válida.`);
  }

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || !/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    throw new TypeError(`${field} deve ser uma data ISO válida.`);
  }

  return timestamp;
};

export const normalizeTaskSession = (session) => {
  if (!session || typeof session !== 'object') {
    throw new TypeError('Sessão inválida.');
  }

  if (typeof session.id !== 'string' || !session.id.trim()) {
    throw new TypeError('A sessão precisa de um id.');
  }

  if (typeof session.taskId !== 'string' || !session.taskId.trim()) {
    throw new TypeError('A sessão precisa de um taskId.');
  }

  const startedAtMs = parseTimestamp(session.startedAt, 'startedAt');
  const endedAt = session.endedAt ?? null;

  if (endedAt !== null) {
    const endedAtMs = parseTimestamp(endedAt, 'endedAt');
    if (endedAtMs < startedAtMs) {
      throw new RangeError('endedAt não pode ser anterior a startedAt.');
    }
  }

  return {
    id: session.id,
    taskId: session.taskId,
    startedAt: new Date(startedAtMs).toISOString(),
    endedAt: endedAt === null ? null : new Date(Date.parse(endedAt)).toISOString(),
  };
};

export const createTaskSession = ({ id, taskId, startedAt = new Date().toISOString() }) =>
  normalizeTaskSession({ id, taskId, startedAt, endedAt: null });

export const stopTaskSession = (session, endedAt = new Date().toISOString()) => {
  const current = normalizeTaskSession(session);
  if (current.endedAt !== null) {
    throw new Error('A sessão já terminou.');
  }
  return normalizeTaskSession({ ...current, endedAt });
};

export const getSessionDurationMs = (session, now = new Date().toISOString()) => {
  const current = normalizeTaskSession(session);
  const start = Date.parse(current.startedAt);
  const end = current.endedAt === null
    ? parseTimestamp(now, 'now')
    : Date.parse(current.endedAt);

  return Math.max(0, end - start);
};

export const getTaskDurationMs = (sessions, taskId, now = new Date().toISOString()) => {
  if (!Array.isArray(sessions)) {
    throw new TypeError('sessions deve ser uma lista.');
  }

  return sessions
    .filter((session) => session.taskId === taskId)
    .reduce((total, session) => total + getSessionDurationMs(session, now), 0);
};

export const correctTaskSession = (session, interval, sessions, now) => {
  const start = parseTimestamp(interval.startedAt, 'Início');
  const end = parseTimestamp(interval.endedAt, 'Fim');
  if (end <= start) throw new RangeError('O fim tem de ser posterior ao início.');
  const corrected = normalizeTaskSession({
    ...session,
    startedAt: interval.startedAt,
    endedAt: interval.endedAt,
  });
  if (end > parseTimestamp(now, 'now')) {
    throw new RangeError('O fim da sessão não pode ser no futuro.');
  }
  const overlaps = sessions.some((other) =>
    other.id !== session.id && other.taskId === session.taskId &&
    Date.parse(other.startedAt) < end &&
    (other.endedAt === null || (Date.parse(other.endedAt) > start && other.endedAt !== other.startedAt))
  );
  if (overlaps) throw new RangeError('O intervalo sobrepõe-se a outra sessão desta tarefa.');
  return corrected;
};
