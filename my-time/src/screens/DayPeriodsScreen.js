import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import InlineTimePicker from '../components/InlineTimePicker';
import { useDayPeriods } from '../data/DayPeriodsContext';
import {
  changePeriodStart,
  DEFAULT_DAY_PERIODS,
  formatClock,
  isDefaultDayPeriods,
  MAX_PERIOD_NAME,
  periodSpans,
  renamePeriod,
} from '../domain/dayPeriods';
import { useTheme } from '../theme/ThemeContext';
import { timeToMinutes } from '../utils/time';

export default function DayPeriodsScreen({ navigation }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { periods, savePeriods } = useDayPeriods();
  const [open, setOpen] = useState(null);
  const [names, setNames] = useState(() => periods.map((period) => period.name));
  const [error, setError] = useState('');

  useEffect(() => { setNames(periods.map((period) => period.name)); }, [periods]);

  const persist = async (next) => {
    setError('');
    try {
      await savePeriods(next);
    } catch {
      setError('Não foi possível guardar. Tenta novamente.');
    }
  };

  const changeStart = (index, time) => {
    const result = changePeriodStart(periods, index, timeToMinutes(time, periods[index].start));
    if (result.error) {
      setError(result.error);
      return;
    }
    void persist(result.periods);
  };

  const commitName = (index) => {
    const next = renamePeriod(periods, index, names[index]);
    if (next[index].name === periods[index].name) {
      setNames(periods.map((period) => period.name));
      return;
    }
    void persist(next);
  };

  const spans = periodSpans(periods);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => navigation.goBack()}
          style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>Períodos do dia</Text>
        <View style={styles.headerButton} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>
          Dividem a timeline e mostram no topo quanto resta do atual. O dia começa sempre às 07:00.
        </Text>

        {spans.map((span, index) => {
          const fixed = index === 0;
          const expanded = open === index;
          const range = `${formatClock(span.start)}–${formatClock(span.end)}`;
          return (
            <View key={span.key} style={styles.period}>
              <View style={styles.row}>
                <Ionicons name={span.icon} size={20} color={colors.timeOfDay[index]} />
                <TextInput
                  accessibilityLabel={`Nome do período ${index + 1}`}
                  value={names[index]}
                  onChangeText={(text) => setNames((current) => current.map((name, position) => (position === index ? text : name)))}
                  onEndEditing={() => commitName(index)}
                  onSubmitEditing={() => commitName(index)}
                  placeholder={DEFAULT_DAY_PERIODS[index].name}
                  placeholderTextColor={colors.placeholder}
                  maxLength={MAX_PERIOD_NAME}
                  returnKeyType="done"
                  style={styles.name}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={fixed
                    ? `${span.name}, ${range}. Começa sempre às 07:00`
                    : `${span.name}, ${range}. Mudar a hora de início`}
                  accessibilityState={{ disabled: fixed, expanded }}
                  disabled={fixed}
                  onPress={() => { setError(''); setOpen(expanded ? null : index); }}
                  hitSlop={6}
                  style={({ pressed }) => [styles.timeButton, pressed && styles.pressed]}
                >
                  <Text style={[styles.time, expanded && styles.timeOpen, fixed && styles.timeFixed]}>{range}</Text>
                </Pressable>
              </View>
              {expanded && (
                <View style={styles.editor}>
                  <Text style={styles.editorLabel}>Começa às</Text>
                  <InlineTimePicker value={formatClock(span.start)} showNow={false} onChange={(time) => changeStart(index, time)} />
                </View>
              )}
              {expanded && !!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
            </View>
          );
        })}

        {open === null && !!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}

        {!isDefaultDayPeriods(periods) && (
          <Pressable accessibilityRole="button" onPress={() => { setOpen(null); void persist(DEFAULT_DAY_PERIODS); }}
            style={({ pressed }) => [styles.reset, pressed && styles.pressed]}>
            <Ionicons name="refresh" size={18} color={colors.textSecondary} />
            <Text style={styles.resetText}>Repor predefinição</Text>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { minHeight: 56, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 },
  intro: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: 12 },
  period: { paddingVertical: 2 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, minWidth: 0, color: colors.text, fontSize: 15, fontWeight: '600', paddingVertical: 8 },
  timeButton: { minHeight: 44, justifyContent: 'center', paddingLeft: 8 },
  time: { color: colors.textSecondary, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  timeOpen: { color: colors.text, fontWeight: '700' },
  timeFixed: { color: colors.textMuted, fontWeight: '500' },
  editor: { paddingLeft: 32, paddingBottom: 8, gap: 6 },
  editorLabel: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18, paddingLeft: 32, paddingBottom: 6 },
  reset: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginTop: 16 },
  resetText: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});
