import { runSyncRequest, syncDataClient } from '../lib/supabase';
import { normalizeTaskSession } from '../domain/taskSessionModel';

const toDatabase = (session, userId) => {
  const normalized = normalizeTaskSession(session);
  return {
    id: normalized.id,
    user_id: userId,
    task_id: normalized.taskId,
    started_at: normalized.startedAt,
    ended_at: normalized.endedAt,
  };
};

const fromDatabase = (row) => normalizeTaskSession({
  id: row.id,
  taskId: row.task_id,
  startedAt: row.started_at,
  endedAt: row.ended_at,
});

export const loadRemoteSessions = async (userId, signal) => {
  const sessions = [];
  let cursor = null;
  // A fusão usa uma leitura completa para reconhecer eliminações noutro dispositivo.
  for (;;) {
    const { data, error } = await runSyncRequest(userId, signal, () => {
      const query = syncDataClient
        .from('task_sessions')
        .select('id, task_id, started_at, ended_at, deleted_at')
        .eq('user_id', userId)
        .order('id')
        .limit(500);
      return cursor === null ? query : query.gt('id', cursor);
    });
    if (error) throw error;
    if (!data?.length) return sessions;
    // Linhas apagadas pela versão anterior (deleted_at) contam como removidas.
    sessions.push(...data.filter((row) => !row.deleted_at).map(fromDatabase));
    cursor = data[data.length - 1].id;
  }
};

// Idempotente: repetir o envio não duplica a sessão.
export const upsertRemoteSession = async (userId, session, signal) => {
  const { error } = await runSyncRequest(userId, signal, () => syncDataClient
    .from('task_sessions')
    .upsert(toDatabase(session, userId), { onConflict: 'id' }));
  if (error) throw error;
};

export const deleteRemoteSession = async (userId, id, signal) => {
  const { error } = await runSyncRequest(userId, signal, () => syncDataClient
    .from('task_sessions')
    .delete()
    .eq('user_id', userId)
    .eq('id', id));
  if (error) throw error;
};
