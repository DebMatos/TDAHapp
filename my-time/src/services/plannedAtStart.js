// "Previsto" da mini timeline das sessões: ao começar a PRIMEIRA sessão de uma
// tarefa, guarda o plano que ela tem nesse momento. Não muda o tracking: só
// observa se já havia sessões e, depois de iniciar, regista o plano uma vez.
import { recordPlannedAtStart } from '../data/taskRepository';
import { getTaskSessions } from './taskExecutionService';

export const startTrackingWithPlan = async (taskId, start) => {
  const first = await getTaskSessions(taskId)
    .then(sessions => sessions.length === 0)
    .catch(() => false);
  const result = await start(taskId);
  if (first) {
    await recordPlannedAtStart(taskId).catch(error => {
      console.warn('[Sessions] Não foi possível guardar o previsto:', error);
    });
  }
  return result;
};
