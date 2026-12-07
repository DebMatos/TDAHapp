import AsyncStorage from '@react-native-async-storage/async-storage';
import { correctTaskSession, normalizeTaskSession } from '../domain/taskSessionModel';

const LEGACY_STORAGE_KEY = '@my_time_task_sessions_local_v1';
const STORAGE_PREFIX = '@my_time_task_sessions_local_v3:';
let activeUserId = null;
const listeners = new Set();

export const subscribeTaskSessions = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const storageContext = (requestedUserId = activeUserId) => {
  if (!requestedUserId) throw new Error('É necessária uma conta para aceder às sessões locais.');
  if (requestedUserId !== activeUserId) {
    throw new Error('A conta foi alterada durante a operação local.');
  }
  return {
    userId: requestedUserId,
    key: `${STORAGE_PREFIX}${encodeURIComponent(requestedUserId)}`,
  };
};

export const getTaskSessionRepositoryUser = () => storageContext().userId;

export const setTaskSessionRepositoryUser = (userId) => {
  activeUserId = typeof userId === 'string' && userId ? userId : null;
  AsyncStorage.removeItem(LEGACY_STORAGE_KEY).catch(error => {
    console.warn('[Sessions] Não foi possível remover dados locais sem proprietário:', error);
  });
};

// Todas as alterações são serializadas, incluindo confirmações remotas.
let queue = Promise.resolve();
const enqueue = (operation, userId = activeUserId) => {
  const context = storageContext(userId);
  const result = queue.then(() => {
    storageContext(context.userId);
    return operation(context);
  });
  queue = result.catch(() => {});
  return result;
};

const normalizeList = (sessions) => {
  if (!Array.isArray(sessions)) throw new TypeError('sessions deve ser uma lista.');
  const normalized = sessions.map(normalizeTaskSession);
  if (new Set(normalized.map((session) => session.id)).size !== normalized.length) {
    throw new Error('Existem IDs de sessão repetidos.');
  }
  return normalized;
};

const readState = async (context) => {
  const stored = await AsyncStorage.getItem(context.key);
  const defaults = { sessions: [], pendingIds: [], pendingDeletes: [], pausedTaskId: null, ownerId: context.userId };
  if (stored === null) return defaults;
  const parsed = JSON.parse(stored);
  if (Array.isArray(parsed)) {
    // Migração sem perda: as sessões antigas ainda não foram enviadas.
    const sessions = normalizeList(parsed);
    return { ...defaults, sessions, pendingIds: sessions.map((item) => item.id) };
  }
  if (!parsed || parsed.schemaVersion !== 3 ||
      !Array.isArray(parsed.sessions) || !Array.isArray(parsed.pendingIds)) {
    throw new Error('Dados locais de sessões inválidos.');
  }
  // Migração: a versão anterior marcava sessões apagadas com deletedAt.
  // Passam para a fila de eliminações para também desaparecerem no servidor.
  const softDeleted = parsed.sessions.filter((item) => item?.deletedAt).map((item) => item.id);
  const removed = new Set(softDeleted);
  const sessions = normalizeList(parsed.sessions.filter((item) => !removed.has(item?.id)));
  const ids = new Set(sessions.map((item) => item.id));
  const pendingIds = parsed.pendingIds.filter((id) => !removed.has(id));
  if (pendingIds.some((id) => !ids.has(id))) {
    throw new Error('Fila de sincronização inválida.');
  }
  if (parsed.ownerId !== null && (typeof parsed.ownerId !== 'string' || !parsed.ownerId)) {
    throw new Error('Proprietário das sessões inválido.');
  }
  const pausedTaskId = parsed.pausedTaskId ?? null;
  if (pausedTaskId !== null && (typeof pausedTaskId !== 'string' || !pausedTaskId)) {
    throw new Error('Tarefa pausada inválida.');
  }
  const pendingDeletes = [...(parsed.pendingDeletes ?? []), ...softDeleted];
  if (!Array.isArray(pendingDeletes) ||
      pendingDeletes.some((id) => typeof id !== 'string' || !id || ids.has(id))) {
    throw new Error('Fila de eliminações de sessões inválida.');
  }
  return {
    sessions,
    pausedTaskId,
    pendingDeletes: [...new Set(pendingDeletes)],
    pendingIds: [...new Set(pendingIds)],
    ownerId: parsed.ownerId,
  };
};

const persist = async (context, state, notify = false) => {
  storageContext(context.userId);
  await AsyncStorage.setItem(context.key, JSON.stringify({ schemaVersion: 3, ...state }));
  if (notify && context.userId === activeUserId) {
    for (const listener of listeners) {
      try {
        listener(state);
      } catch (error) {
        console.warn('[Sessions] Falha ao atualizar a apresentação:', error);
      }
    }
  }
  return state;
};

export const loadSessions = (userId) => enqueue(
  async context => (await readState(context)).sessions, userId,
);

// Guarda as alterações locais e a respetiva fila na MESMA escrita.
// Nunca apaga sessões remotas já importadas por usar uma lista desatualizada.
export const saveSessions = (
  sessions, userId, { pauseTaskId, finishTaskId, started = false } = {},
) => enqueue(async context => {
  const next = normalizeList(sessions);
  const state = await readState(context);
  if (!next.length && state.pausedTaskId !== finishTaskId) return next;
  const merged = new Map(state.sessions.map((item) => [item.id, item]));
  if (started && state.sessions.some((item) => item.endedAt === null)) {
    throw new Error('Já existe uma tarefa em execução.');
  }
  const pending = new Set(state.pendingIds);
  const deleting = new Set(state.pendingDeletes);
  for (const session of next) {
    if (deleting.has(session.id)) continue;
    const previous = merged.get(session.id);
    // Uma sincronização pode ter fechado ou removido a sessão entretanto.
    if ((pauseTaskId || finishTaskId) && previous?.endedAt !== null) continue;
    if (JSON.stringify(previous) !== JSON.stringify(session)) {
      pending.add(session.id);
      merged.set(session.id, session);
    }
  }
  const pausedTaskId = started || state.pausedTaskId === finishTaskId
    ? null
    : pauseTaskId ?? state.pausedTaskId;
  await persist(context, { ...state, pausedTaskId, sessions: [...merged.values()], pendingIds: [...pending] }, true);
  return next;
}, userId);

const changeClosedSession = (id, taskId, userId, change) => enqueue(async context => {
  const state = await readState(context);
  const target = state.sessions.find((item) => item.id === id && item.taskId === taskId);
  if (!target || target.endedAt === null) {
    throw new Error('O registo já não está disponível ou ainda está em curso.');
  }
  const next = change(state, target);
  await persist(context, next, true);
}, userId);

export const updateStoredSession = (id, taskId, interval, now, userId) =>
  changeClosedSession(id, taskId, userId, (state, target) => {
    // Conservar registos antigos intactos quando o formulário não foi alterado.
    if (target.startedAt === interval.startedAt && target.endedAt === interval.endedAt) return state;
    const corrected = correctTaskSession(target, interval, state.sessions, now);
    return {
      ...state,
      sessions: state.sessions.map((item) => item.id === id ? corrected : item),
      pendingIds: [...new Set([...state.pendingIds, id])],
    };
  });

export const deleteStoredSession = (id, taskId, userId) =>
  changeClosedSession(id, taskId, userId, (state) => {
    const sessions = state.sessions.filter((item) => item.id !== id);
    const pausedTaskId = state.pausedTaskId === taskId && !sessions.some((item) => item.taskId === taskId)
      ? null
      : state.pausedTaskId;
    return {
      ...state,
      pausedTaskId,
      sessions,
      pendingIds: state.pendingIds.filter((item) => item !== id),
      pendingDeletes: [...state.pendingDeletes, id],
    };
  });

export const confirmDeletedSession = (id, userId) => enqueue(async context => {
  const state = await readState(context);
  await persist(context, { ...state, pendingDeletes: state.pendingDeletes.filter((item) => item !== id) });
}, userId);

export const loadSessionSyncState = (userId) => enqueue(readState, userId);

export const claimSessionOwner = (userId) => enqueue(async context => {
  if (typeof userId !== 'string' || !userId) throw new Error('Utilizador inválido.');
  if (context.userId !== userId) {
    throw new Error('As sessões locais pertencem a outra conta; sincronização bloqueada.');
  }
});

export const confirmSyncedSession = (session, userId) => enqueue(async context => {
  const state = await readState(context);
  const local = state.sessions.find((item) => item.id === session.id);
  // Se houve uma pausa enquanto o envio decorria, o novo estado continua pendente.
  if (!local || JSON.stringify(local) !== JSON.stringify(normalizeTaskSession(session))) return;
  await persist(context, { ...state, pendingIds: state.pendingIds.filter((id) => id !== session.id) });
}, userId);

export const mergeRemoteSessions = (remoteSessions, userId) => enqueue(async context => {
  const remote = normalizeList(remoteSessions);
  const state = await readState(context);
  const remoteIds = new Set(remote.map((item) => item.id));
  const pending = new Set(state.pendingIds);
  const merged = new Map(state.sessions
    .filter((item) => pending.has(item.id) || remoteIds.has(item.id))
    .map((item) => [item.id, item]));
  const deleting = new Set(state.pendingDeletes);
  let localActive = [...merged.values()].find((item) => item.endedAt === null);
  for (const item of remote) {
    if (deleting.has(item.id)) continue;
    const previous = merged.get(item.id);
    // Uma pausa confirmada remotamente nunca deve ser desfeita por um início antigo.
    if (previous?.endedAt === null && item.endedAt !== null) {
      merged.set(item.id, item);
      pending.delete(item.id);
      if (localActive?.id === item.id) localActive = null;
      continue;
    }
    if (pending.has(item.id)) continue;
    // Não importar uma segunda sessão ativa de outro dispositivo.
    if (item.endedAt === null && localActive && localActive.id !== item.id) continue;
    // Não reabrir uma sessão já fechada localmente.
    if (previous?.endedAt !== null && previous?.endedAt !== undefined && item.endedAt === null) continue;
    merged.set(item.id, item);
    if (item.endedAt === null) localActive = item;
  }
  const sessions = [...merged.values()];
  const pausedTaskId = sessions.some((item) => item.taskId === state.pausedTaskId) ? state.pausedTaskId : null;
  const changed = JSON.stringify(sessions) !== JSON.stringify(state.sessions) || pausedTaskId !== state.pausedTaskId;
  await persist(context, { ...state, pausedTaskId, sessions, pendingIds: [...pending] }, changed);
  return sessions;
}, userId);

export const TASK_SESSION_STORAGE_INFO = {
  schemaVersion: 3,
  keyPrefix: STORAGE_PREFIX,
  legacyKey: LEGACY_STORAGE_KEY,
};
