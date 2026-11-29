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

export const roundTimestampToMinuteMs = (value, field = 'timestamp') =>
  Math.round(parseTimestamp(value, field) / 60000) * 60000;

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

  const deletedAt = session.deletedAt ?? null;
  if (deletedAt !== null) parseTimestamp(deletedAt, 'deletedAt');

  return {
    id: session.id,
    taskId: session.taskId,
    startedAt: new Date(startedAtMs).toISOString(),
    endedAt: endedAt === null ? null : new Date(Date.parse(endedAt)).toISOString(),
    // Apagar é uma marca, para que a remoção chegue aos outros dispositivos.
    deletedAt: deletedAt === null ? null : new Date(Date.parse(deletedAt)).toISOString(),
  };
};

export const isSessionDeleted = (session) => Boolean(session?.deletedAt);
export const visibleSessions = (sessions) => sessions.filter((session) => !isSessionDeleted(session));

// Corrige o início e o fim de uma sessão já terminada.
export const editTaskSessionTimes = (session, { startedAt, endedAt }, now = new Date().toISOString()) => {
  const current = normalizeTaskSession(session);
  if (current.deletedAt !== null) throw new Error('A sessão foi apagada.');
  if (current.endedAt === null) throw new Error('Termina a sessão antes de a corrigires.');
  const next = normalizeTaskSession({ ...current, startedAt, endedAt });
  if (Date.parse(next.endedAt) > parseTimestamp(now, 'now')) {
    throw new RangeError('O fim não pode ser no futuro.');
  }
  if (next.endedAt === next.startedAt) {
    throw new RangeError('A sessão tem de durar pelo menos um minuto.');
  }
  return next;
};

export const deleteTaskSession = (session, deletedAt = new Date().toISOString()) => {
  const current = normalizeTaskSession(session);
  if (current.endedAt === null) throw new Error('Termina a sessão antes de a apagares.');
  return normalizeTaskSession({ ...current, deletedAt });
};

// Duas sessões não podem ocupar o mesmo tempo, mesmo em tarefas diferentes.
export const findOverlappingSession = (sessions, candidate, now = new Date().toISOString()) => {
  const start = Date.parse(candidate.startedAt);
  const end = candidate.endedAt === null ? parseTimestamp(now, 'now') : Date.parse(candidate.endedAt);
  return visibleSessions(sessions).find((other) => {
    if (other.id === candidate.id) return false;
    const otherStart = Date.parse(other.startedAt);
    const otherEnd = other.endedAt === null ? parseTimestamp(now, 'now') : Date.parse(other.endedAt);
    return start < otherEnd && otherStart < end;
  }) ?? null;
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
  if (current.deletedAt !== null) return 0;
  const start = parseTimestamp(current.startedAt, 'startedAt');
  const end = current.endedAt === null
    ? parseTimestamp(now, 'now')
    : parseTimestamp(current.endedAt, 'endedAt');

  return Math.max(0, end - start);
};

export const getTaskDurationMs = (sessions, taskId, now = new Date().toISOString()) => {
  if (!Array.isArray(sessions)) {
    throw new TypeError('sessions deve ser uma lista.');
  }

  return sessions
    .filter((session) => session.taskId === taskId && !isSessionDeleted(session))
    .reduce((total, session) => total + getSessionDurationMs(session, now), 0);
};
