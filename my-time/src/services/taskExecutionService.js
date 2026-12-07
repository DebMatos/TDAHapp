import {
  createTaskSession,
  stopTaskSession,
  getTaskDurationMs,
} from '../domain/taskSessionModel';
import {
  getTaskSessionRepositoryUser,
  loadSessions,
  saveSessions,
  updateStoredSession,
  deleteStoredSession,
  subscribeTaskSessions,
} from '../repositories/localTaskSessionRepository';

// Quem precisa de reagir a sessões (ex.: o aviso "Já acabaste?") subscreve aqui.
// O repositório avisa em cada escrita local e em cada sincronização com mudanças.
export const subscribeSessions = (listener) => subscribeTaskSessions(() => listener());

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

  const findActive = (sessions) =>
    sessions.find((session) => session.endedAt === null) ?? null;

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
      await save([session], userId, { started: true });
      return session;
    });
  };

  const pauseTask = (taskId) => {
    const timestamp = now();
    const userId = getUser?.();
    return enqueue(async () => {
      const sessions = await load(userId);
      const active = findActive(sessions);
      if (!active || active.taskId !== taskId) {
        throw new Error('A tarefa não tem uma sessão em execução.');
      }

      const stopped = closeAt(active, timestamp);
      await save([stopped], userId, { pauseTaskId: taskId });
      return stopped;
    });
  };

  // Um ajuste do relógio não pode impedir o fecho da sessão.
  const closeAt = (session, timestamp) => stopTaskSession(
    session,
    Date.parse(timestamp) < Date.parse(session.startedAt) ? session.startedAt : timestamp,
  );

  // Fechar a sessão e limpar a pausa numa única escrita local.
  const finishTask = (taskId, timestamp = now()) => {
    const userId = getUser?.();
    return enqueue(async () => {
      const active = findActive(await load(userId));
      const finished = active?.taskId === taskId ? closeAt(active, timestamp) : null;
      await save(finished ? [finished] : [], userId, { finishTaskId: taskId });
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
    if (!sessions.some((session) => session.taskId === taskId)) return null;
    return getTaskDurationMs(sessions, taskId, timestamp);
  };

  const getTaskSessions = async (taskId) => {
    const userId = getUser?.();
    await writeQueue;
    return (await load(userId))
      .filter((session) => session.taskId === taskId)
      .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  };

  // Todas as sessões da conta, para as vistas de dia e semana.
  const getAllSessions = async () => {
    const userId = getUser?.();
    await writeQueue;
    return load(userId);
  };

  return {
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
export const getAllSessions = taskExecutionService.getAllSessions;

export const updateTaskSession = (taskId, id, interval) =>
  updateStoredSession(id, taskId, interval, new Date().toISOString());

export const deleteTaskSession = (taskId, id) => deleteStoredSession(id, taskId);
