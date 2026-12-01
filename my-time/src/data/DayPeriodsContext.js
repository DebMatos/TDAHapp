import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  DEFAULT_DAY_PERIODS,
  normalizeDayPeriods,
  serializeDayPeriods,
} from '../domain/dayPeriods';

// Períodos do dia guardados só neste dispositivo (como o tema).
const STORAGE_KEY = '@tdahapp/day-periods';
const DayPeriodsContext = createContext({ periods: DEFAULT_DAY_PERIODS, savePeriods: async () => {} });

export function DayPeriodsProvider({ children }) {
  const [periods, setPeriods] = useState(DEFAULT_DAY_PERIODS);
  const changedRef = useRef(false);
  const currentRef = useRef(DEFAULT_DAY_PERIODS);
  currentRef.current = periods;

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!active || changedRef.current || raw === null) return;
        setPeriods(normalizeDayPeriods(JSON.parse(raw)));
      })
      .catch((error) => console.warn('[Períodos] Falha ao carregar:', error));
    return () => { active = false; };
  }, []);

  // Mostra logo a alteração; se não ficar guardada, volta ao que estava e avisa quem chamou.
  const savePeriods = useCallback(async (next) => {
    changedRef.current = true;
    const previous = currentRef.current;
    currentRef.current = next;
    setPeriods(next);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(serializeDayPeriods(next)));
    } catch (error) {
      console.warn('[Períodos] Falha ao guardar:', error);
      if (currentRef.current === next) {
        currentRef.current = previous;
        setPeriods(previous);
      }
      throw error;
    }
  }, []);

  const value = useMemo(() => ({ periods, savePeriods }), [periods, savePeriods]);
  return <DayPeriodsContext.Provider value={value}>{children}</DayPeriodsContext.Provider>;
}

export const useDayPeriods = () => useContext(DayPeriodsContext);
