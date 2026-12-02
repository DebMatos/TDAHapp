import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useCategories } from '../data/CategoryContext';
import { loadTasksSnapshot, subscribeTasks } from '../data/taskRepository';
import {
  buildDaySummary,
  buildWeekSummary,
  describeDone,
  describeHighlight,
  formatDayLabel,
  formatWeekdayLong,
  formatWeekdayShort,
  formatWeekLabel,
  groupDayByCategory,
  weekStartOf,
} from '../domain/timeReview';
import { shiftDateKey, timelineTodayKey } from '../domain/tomorrowPlan';
import { getAllSessions, subscribeSessions } from '../services/taskExecutionService';
import { createSegmentStyles } from '../theme/styles/taskSheets.styles';
import { useTheme } from '../theme/ThemeContext';
import { formatTrackingMinutes } from '../utils/taskSessionHistory';

const timeLabel = (minutes, approx) => (minutes > 0 ? `${approx ? '~' : ''}${formatTrackingMinutes(minutes)}` : '');
const tasksLabel = (count) => (count === 1 ? '1 tarefa' : `${count} tarefas`);

export default function TimeReviewScreen({ navigation, route }) {
  const { colors, isDark } = useTheme();
  const { resolveCategory } = useCategories();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [today, setToday] = useState(() => timelineTodayKey(new Date()));
  const [weekStart, setWeekStart] = useState(() => weekStartOf(today));
  const [selectedDay, setSelectedDay] = useState(today);
  const [mode, setMode] = useState('day');
  const [data, setData] = useState(null);
  const [now, setNow] = useState(() => new Date().toISOString());
  const [failed, setFailed] = useState(false);

  // Vindo da timeline: abre a vista Dia no dia escolhido (um dia futuro abre hoje).
  const requestedDay = route?.params?.day;
  const request = route?.params?.request;
  useEffect(() => {
    if (!requestedDay) return;
    const current = timelineTodayKey(new Date());
    const day = requestedDay > current ? current : requestedDay;
    setToday(current);
    setSelectedDay(day);
    setWeekStart(weekStartOf(day));
    setMode('day');
  }, [requestedDay, request]);

  const load = useCallback(async () => {
    try {
      const [{ tasks }, sessions] = await Promise.all([loadTasksSnapshot(), getAllSessions()]);
      setData({ tasks, sessions });
      setNow(new Date().toISOString());
      setFailed(false);
    } catch (error) {
      console.warn('[O meu tempo] Falha ao carregar:', error);
      setFailed(true);
    }
  }, []);

  // Recarrega ao abrir o ecrã e sempre que tarefas ou sessões mudam.
  useEffect(() => {
    void load();
    const unsubscribeTasks = subscribeTasks(() => void load());
    const unsubscribeSessions = subscribeSessions(() => void load());
    const unsubscribeFocus = navigation.addListener('focus', () => {
      setToday(timelineTodayKey(new Date()));
      void load();
    });
    return () => {
      unsubscribeTasks?.();
      unsubscribeSessions?.();
      unsubscribeFocus?.();
    };
  }, [load, navigation]);

  const week = useMemo(
    () => (data ? buildWeekSummary({ ...data, weekStart, today, now }) : null),
    [data, weekStart, today, now],
  );
  const daySummary = useMemo(
    () => (data ? buildDaySummary({ ...data, day: selectedDay, now }) : null),
    [data, selectedDay, now],
  );

  const thisWeek = weekStartOf(today);
  const moveWeek = (delta) => {
    const next = shiftDateKey(weekStart, delta * 7);
    setWeekStart(next);
    // Na semana atual mostra hoje; nas outras, o último dia.
    setSelectedDay(next === thisWeek ? today : shiftDateKey(next, 6));
  };

  const moveDay = (delta) => {
    const next = shiftDateKey(selectedDay, delta);
    setSelectedDay(next);
    setWeekStart(weekStartOf(next));
  };

  const navigator = (label, previousLabel, nextLabel, onPrevious, onNext, canGoNext) => (
    <View style={styles.navigator}>
      <Pressable accessibilityRole="button" accessibilityLabel={previousLabel} onPress={onPrevious}
        style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
        <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
      </Pressable>
      <Text accessibilityRole="header" style={styles.navigatorLabel}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={nextLabel} onPress={onNext}
        disabled={!canGoNext} accessibilityState={{ disabled: !canGoNext }}
        style={({ pressed }) => [styles.arrow, !canGoNext && styles.hidden, pressed && styles.pressed]}>
        <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
      </Pressable>
    </View>
  );

  const mascot = isDark ? require('../../assets/prilampoInicio.png') : require('../../assets/abelhaInicio.png');
  const maxCategory = week ? Math.max(1, ...week.categories.map((entry) => entry.done)) : 1;

  // A mascote só aparece quando não há nada feito; com tarefas, o número fala sozinho.
  const hero = (title, subtitle, empty) => (empty ? (
    <View style={styles.emptyHero}>
      <Image source={mascot} style={styles.heroMascot} resizeMode="contain" />
      <Text style={styles.emptyTitle}>{title}</Text>
    </View>
  ) : (
    <View style={styles.hero}>
      <Text style={styles.heroTitle}>{title}</Text>
      {!!subtitle && <Text style={styles.heroSubtitle}>{subtitle} de tarefas feitas</Text>}
    </View>
  ));

  const weekHero = () => hero(
    week.doneCount > 0
      ? describeDone(week.doneCount)
      : weekStart === thisWeek ? 'Uma semana nova começa aqui' : 'Uma semana tranquila',
    week.doneCount > 0 ? timeLabel(week.minutes, week.approx) : '',
    week.doneCount === 0,
  );

  const dayHero = () => {
    const count = daySummary.done.length;
    const doneMinutes = daySummary.done.reduce((sum, item) => sum + item.minutes, 0);
    const title = count > 0
      ? describeDone(count)
      : daySummary.worked.length > 0 ? 'Avançaste em algumas tarefas'
        : selectedDay === today ? 'O dia ainda está a começar' : 'Um dia tranquilo';
    return hero(title, count > 0 ? timeLabel(doneMinutes, daySummary.approx) : '',
      count === 0 && daySummary.worked.length === 0);
  };

  // Dia agrupado por categoria; o que avançou sem ficar feito fica na sua categoria, marcado.
  const dayList = () => (
    <View style={styles.dayList}>
      {groupDayByCategory(daySummary).map((group) => {
        const category = resolveCategory(group.categoryId);
        const meta = [group.done > 0 ? tasksLabel(group.done) : '', timeLabel(group.minutes, group.approx)]
          .filter(Boolean).join(' · ');
        return (
          <View key={group.categoryId} style={styles.group}>
            <View style={styles.groupHeader} accessible accessibilityRole="header"
              accessibilityLabel={`${category.label}: ${meta}`}>
              <Ionicons name={category.icon} size={18} color={category.color} />
              <Text numberOfLines={1} style={styles.groupTitle}>{category.label}</Text>
              <Text style={styles.groupMeta}>{meta}</Text>
            </View>
            {group.items.map(({ task, minutes, approx, done }) => (
              <View key={task.id} style={styles.itemRow} accessible
                accessibilityLabel={`${done ? 'Feito' : 'Avançaste em'}: ${task.title}${minutes ? `, ${timeLabel(minutes, approx)}` : ''}`}>
                <Text numberOfLines={1} style={[styles.itemTitle, !done && styles.itemProgress]}>{task.title}</Text>
                <Text style={styles.itemTime}>
                  {done ? timeLabel(minutes, approx) : `avançaste · ${timeLabel(minutes, false)}`}
                </Text>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );

  const categories = () => week.categories.length > 0 && (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>Por categoria</Text>
      {week.categories.map((entry) => {
        const category = resolveCategory(entry.categoryId);
        return (
          <View key={entry.categoryId} style={styles.categoryRow} accessible
            accessibilityLabel={`${category.label}: ${tasksLabel(entry.done)}, ${timeLabel(entry.minutes, entry.approx)}`}>
            <View style={styles.categoryLine}>
              <Ionicons name={category.icon} size={18} color={category.color} />
              <Text numberOfLines={1} style={styles.itemTitle}>{category.label}</Text>
              <Text style={styles.categoryMeta}>
                {tasksLabel(entry.done)}{entry.minutes ? ` · ${timeLabel(entry.minutes, entry.approx)}` : ''}
              </Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${(entry.done / maxCategory) * 100}%`, backgroundColor: category.color }]} />
            </View>
          </View>
        );
      })}
    </View>
  );

  // Um só destaque: o mais forte da semana.
  const highlight = () => week.highlight && (
    <View style={styles.highlightRow}>
      <Ionicons name="sparkles" size={16} color={colors.selectionText} />
      <Text style={styles.highlightText}>{describeHighlight(week.highlight)}</Text>
    </View>
  );

  // Tarefas feitas em cada dia da semana; tocar num dia abre a vista Dia.
  const maxDay = week ? Math.max(1, ...week.days.map((item) => item.done)) : 1;
  const dayStrip = () => (
    <View style={styles.strip}>
      {week.days.map((item) => {
        const label = formatWeekdayShort(item.day);
        return (
          <Pressable key={item.day} disabled={item.future}
            accessibilityRole="button" accessibilityState={{ disabled: item.future }}
            accessibilityLabel={`${formatWeekdayLong(item.day)}${item.today ? ', hoje' : ''}: ${item.done === 1 ? '1 tarefa feita' : `${item.done} tarefas feitas`}. Ver dia`}
            onPress={() => { setSelectedDay(item.day); setMode('day'); }}
            style={({ pressed }) => [styles.stripDay, pressed && styles.pressed]}>
            <Text style={[styles.stripCount, item.done === 0 && styles.hidden]}>{item.done}</Text>
            <View style={styles.stripTrack}>
              <View style={[styles.stripBar, item.done > 0
                ? { height: `${Math.max(12, (item.done / maxDay) * 100)}%` }
                : styles.stripEmpty]} />
            </View>
            <Text style={[styles.stripLabel, item.today && styles.stripToday, item.future && styles.stripFuture]}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => navigation.goBack()}
          style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>O meu tempo</Text>
        <View style={styles.headerButton} />
      </View>

      <View style={[styles.bar, styles.tabs]} accessibilityRole="tablist">
        {[['day', 'Dia'], ['week', 'Semana']].map(([value, label]) => {
          const selected = mode === value;
          return (
            <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected }}
              onPress={() => {
                setMode(value);
                if (value === 'week') setWeekStart(weekStartOf(selectedDay));
              }}
              style={({ pressed }) => [styles.segment, selected && styles.segmentSelected, pressed && styles.pressed]}>
              <Text style={[styles.segmentText, styles.tabText, selected && styles.segmentTextSelected]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {!data && !failed && <ActivityIndicator style={styles.loading} color={colors.selection} />}
        {failed && !data && (
          <View style={styles.failure}>
            <Text accessibilityLiveRegion="polite" style={styles.error}>Não foi possível carregar.</Text>
            <Pressable accessibilityRole="button" onPress={() => void load()}
              style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
              <Text style={styles.retryText}>Tentar novamente</Text>
            </Pressable>
          </View>
        )}
        {week && daySummary && mode === 'day' && (
          <>
            {navigator(formatDayLabel(selectedDay, today), 'Dia anterior', 'Dia seguinte',
              () => moveDay(-1), () => moveDay(1), selectedDay < today)}
            {dayHero()}
            {dayList()}
          </>
        )}
        {week && daySummary && mode === 'week' && (
          <>
            {navigator(formatWeekLabel(weekStart, today), 'Semana anterior', 'Semana seguinte',
              () => moveWeek(-1), () => moveWeek(1), weekStart < thisWeek)}
            {weekHero()}
            {dayStrip()}
            {highlight()}
            {categories()}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors, isDark) => StyleSheet.create({
  ...createSegmentStyles(colors, isDark),
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { minHeight: 56, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  tabs: { marginHorizontal: 20, marginTop: 12 },
  tabText: { fontSize: 14 },
  dayList: { marginTop: 12 },
  loading: { marginTop: 40 },
  navigator: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0 },
  navigatorLabel: { flex: 1, color: colors.textSecondary, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  hero: { paddingVertical: 8, gap: 2 },
  heroTitle: { color: colors.text, fontSize: 22, fontWeight: '700' },
  heroSubtitle: { color: colors.textMuted, fontSize: 14, fontVariant: ['tabular-nums'] },
  emptyHero: { alignItems: 'center', gap: 8, paddingTop: 32, paddingBottom: 8 },
  heroMascot: { width: 58, height: 58, opacity: 0.78 },
  emptyTitle: { color: colors.textMuted, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  strip: { flexDirection: 'row', gap: 6, marginTop: 16 },
  stripDay: { flex: 1, minHeight: 44, alignItems: 'center', gap: 4 },
  stripCount: { color: colors.textMuted, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  stripTrack: { width: '100%', maxWidth: 28, height: 48, justifyContent: 'flex-end' },
  stripBar: { width: '100%', borderRadius: 6, backgroundColor: colors.selection },
  stripEmpty: { height: 4, backgroundColor: colors.surfaceMuted },
  stripLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  stripToday: { color: colors.selectionText, fontWeight: '700' },
  stripFuture: { color: colors.textFaint },
  highlightRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 16 },
  highlightText: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 },
  section: { marginTop: 24 },
  sectionTitle: { color: colors.textMuted, fontSize: 13, fontWeight: '600', marginBottom: 4 },
  group: { marginTop: 12 },
  groupHeader: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 12 },
  groupTitle: { flex: 1, color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  groupMeta: { color: colors.textMuted, fontSize: 13, fontVariant: ['tabular-nums'] },
  itemRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 30 },
  itemProgress: { color: colors.textSecondary },
  itemTitle: { flex: 1, color: colors.text, fontSize: 15 },
  itemTime: { color: colors.textMuted, fontSize: 13, fontVariant: ['tabular-nums'] },
  categoryRow: { paddingVertical: 8, gap: 6 },
  categoryLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  categoryMeta: { color: colors.textSecondary, fontSize: 13, fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceMuted, overflow: 'hidden', marginLeft: 30 },
  fill: { height: 8, borderRadius: 4 },
  failure: { alignItems: 'center', gap: 4, marginTop: 40 },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  retry: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  retryText: { color: colors.selectionText, fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});
