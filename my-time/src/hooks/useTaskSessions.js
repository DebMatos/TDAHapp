import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  loadSessionSyncState,
  subscribeTaskSessions,
} from '../repositories/localTaskSessionRepository';

export function useTaskSessions() {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let current = true;
    const publish = (state) => {
      if (!current) return;
      setSnapshot(state);
      setError(null);
    };
    const unsubscribe = subscribeTaskSessions(publish);
    const reload = () => loadSessionSyncState().then(publish).catch((failure) => {
      if (current) setError(failure);
    });
    reload();
    // A sessão pode ter sido iniciada pelo aviso "Vais começar?" em segundo plano.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload();
    });
    return () => {
      current = false;
      unsubscribe();
      subscription.remove();
    };
  }, []);

  return { snapshot, error };
}

export function useTrackingClock(running) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return undefined;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [running]);
  return now;
}
