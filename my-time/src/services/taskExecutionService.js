import {
  createTaskSession,
  deleteTaskSession,
  editTaskSessionTimes,
  findOverlappingSession,
  stopTaskSession,
  getTaskDurationMs,
  isSessionDeleted,
} from '../domain/taskSessionModel';
import {
  getTaskSessionRepositoryUser,
  loadSessions,
  saveSessions,
} from '../repositories/localTaskSessionRepository';

// Quem precisa de reagir a sessões (ex.: o aviso "Já acabaste?") subscreve aqui.
const sessionListeners = new Set();
export const subscribeSessions = (listener) => {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
};
const notifySessions = () => {
  for (const listener of sessionListeners) {
    try { listener(); } catch (error) { console.warn('[Sessions] Listener falhou:', error); }
  }
};

// Serializa operações para evitar duas sessões simultâneas no dispositivo.
// A sincronização entre dispositivos será tratada numa fase posterior.
export const createTaskExecutionService = ({
  load = loadSessions,
  save = saveSessions,
  getUser = getTaskSessionRepositoryUser,
  now = () => new Date().toISOString(),
  makeId = () => `session-${Date.now()}-${Math.random().toString(36).slice(2)}`,
} = {}) => {
  let writeQueue = Promise.resolve();

  const enqueue = (operation) => {
    const result = writeQueue.then(operation);
    writeQueue = result.catch(() => {});
    return result;
  };
  const persist = async (sessions, userId) => {
    await save(sessions, userId);
    notifySessions();
  };

  const findActive = (sessions) =>
    sessions.find((session) => session.endedAt === null && !isSessionDeleted(session)) ?? null;

  const startTask = (taskId) => {
    const userId = getUser?.();
    return enqueue(async () => {
      if (typeof taskId !== 'string' || !taskId.trim()) {
        throw new TypeError('É necessário identificar a tarefa.');
      }

      const sessions = await load(userId);
      const active = findActive(sessions);
      if (active) {
        throw new Error(`Já existe uma tarefa em execução: ${active.taskId}`);
      }

      const session = createTaskSession({
        id: makeId(),
        taskId,
        startedAt: now(),
      });
      await persist([...sessions, session], userId);
      return session;
    });
  };

  const pauseTask = (taskId) => {
    const userId = getUser?.();
    return enqueue(async () => {
      const sessions = await load(userId);
      const active = findActive(sessions);
      if (!active || active.taskId !== taskId) {
        throw new Error('A tarefa não tem uma sessão em execução.');
      }

      const stopped = stopTaskSession(active, now());
      await persist(sessions.map((session) =>
        session.id === active.id ? stopped : session
      ), userId);
      return stopped;
    });
  };

  // Termina a execução sem alterar o estado da tarefa.
  // É seguro chamar quando a tarefa já está pausada ou não tem sessão aberta.
  const finishTask = (taskId) => {
    const userId = getUser?.();
    return enqueue(async () => {
      const sessions = await load(userId);
      const active = findActive(sessions);
      if (!active || active.taskId !== taskId) return null;
      const finished = stopTaskSession(active, now());
      await persist(sessions.map((session) =>
        session.id === active.id ? finished : session
      ), userId);
      return finished;
    });
  };

  const getActiveSession = async () => {
    const userId = getUser?.();
    await writeQueue;
    return findActive(await load(userId));
  };

  const getTrackedDurationMs = async (taskId, timestamp = now()) => {
    const userId = getUser?.();
    await writeQueue;
    return getTaskDurationMs(await load(userId), taskId, timestamp);
  };

  // null significa que nunca foi iniciada uma medição para esta tarefa.
  const getRecordedDurationMs = async (taskId, timestamp = now()) => {
    const userId = getUser?.();
    await writeQueue;
    const sessions = await load(userId);
    if (!sessions.some((session) => session.taskId === taskId && !isSessionDeleted(session))) return null;
    return getTaskDurationMs(sessions, taskId, timestamp);
  };

  const getTaskSessions = async (taskId) => {
    const userId = getUser?.();
    await writeQueue;
    return (await load(userId))
      .filter((session) => session.taskId === taskId && !isSessionDeleted(session))
      .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  };

  // Todas as sessões visíveis da conta, para as vistas de dia e semana.
  const getAllSessions = async () => {
    const userId = getUser?.();
    await writeQueue;
    return (await load(userId)).filter((session) => !isSessionDeleted(session));
  };

  const replaceSession = (sessionId, build) => {
    const userId = getUser?.();
    return enqueue(async () => {
      const sessions = await load(userId);
      const current = sessions.find((session) => session.id === sessionId);
      if (!current || isSessionDeleted(current)) throw new Error('A sessão já não existe.');
      const next = build(current, sessions);
      await persist(sessions.map((session) => (session.id === sessionId ? next : session)), userId);
      return next;
    });
  };

  const updateSessionTimes = (sessionId, times) => replaceSession(sessionId, (current, sessions) => {
    const timestamp = now();
    const next = editTaskSessionTimes(current, times, timestamp);
    if (findOverlappingSession(sessions, next, timestamp)) {
      throw new Error('Este horário sobrepõe-se a outra sessão.');
    }
    return next;
  });

  const deleteSession = (sessionId) =>
    replaceSession(sessionId, (current) => deleteTaskSession(current, now()));

  return {
    updateSessionTimes,
    deleteSession,
    startTask,
    resumeTask: startTask,
    pauseTask,
    finishTask,
    getActiveSession,
    getTrackedDurationMs,
    getRecordedDurationMs,
    getTaskSessions,
    getAllSessions,
  };
};

const taskExecutionService = createTaskExecutionService();
export const startTask = taskExecutionService.startTask;
export const resumeTask = taskExecutionService.resumeTask;
export const pauseTask = taskExecutionService.pauseTask;
export const finishTask = taskExecutionService.finishTask;
export const getActiveSession = taskExecutionService.getActiveSession;
export const getTrackedDurationMs = taskExecutionService.getTrackedDurationMs;

export const getRecordedDurationMs = taskExecutionService.getRecordedDurationMs;
export const getTaskSessions = taskExecutionService.getTaskSessions;
export const updateSessionTimes = taskExecutionService.updateSessionTimes;
export const deleteSession = taskExecutionService.deleteSession;
export const getAllSessions = taskExecutionService.getAllSessions;
