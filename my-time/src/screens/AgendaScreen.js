import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Image, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import InlineDatePicker from '../components/InlineDatePicker';
import TaskBanner from '../components/TaskBanner';
import TaskDetailsModal from '../components/modals/TaskDetailsModal';
import { useCategories } from '../data/CategoryContext';
import { loadTasksSnapshot, pullRemoteTasks, subscribeTasks } from '../data/taskRepository';
import { storeCopiedTask } from '../domain/taskClipboard';
import * as taskService from '../services/taskService';
import { useTheme } from '../theme/ThemeContext';
import { createSegmentStyles } from '../theme/styles/taskSheets.styles';
import {
  dateFromKey,
  formatAgendaDayLabel,
  getAgendaTasksForDate,
  getUpcomingAgendaSections,
} from '../utils/agendaModel';
import { addDays, getDateKey } from '../utils/date';
import { startMinuteClock } from '../utils/minuteClock';
import { formatDateForInput, dateInputToStorageDate } from '../utils/taskDateInput';
import { formatDuration, formatTimeFromMinutes, timeToMinutes } from '../utils/time';
import { getTimelineDate } from '../utils/timelineDate';

const EMPTY_COPY = {
  upcoming: 'Não há tarefas agendadas a partir de agora.',
  date: 'Não há tarefas agendadas para este dia.',
};

export default function AgendaScreen({ navigation }) {
  const { colors, isDark } = useTheme();
  const { resolveCategory } = useCategories();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [tab, setTab] = useState('upcoming');
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [selectedDate, setSelectedDate] = useState(() => getTimelineDate(new Date()));
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [detailsTask, setDetailsTask] = useState(null);

  useEffect(() => startMinuteClock({
    onTick: setNow,
    subscribeAppState: listener => AppState.addEventListener('change', listener),
  }), []);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const snapshot = await loadTasksSnapshot();
      setTasks(snapshot.tasks);
      await pullRemoteTasks({ automatic: true }).catch(error => {
        console.warn('[Agenda] Atualização remota adiada:', error);
      });
      return true;
    } catch {
      setNotice({
        title: 'Não foi possível carregar a agenda',
        message: 'As tarefas locais não foram alteradas. Tenta novamente.',
        retry: load,
      });
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let latestRevision = -1;
    const applySnapshot = ({ tasks: nextTasks, revision }) => {
      if (!active || revision <= latestRevision) return;
      latestRevision = revision;
      setTasks(nextTasks);
    };
    const unsubscribe = subscribeTasks(applySnapshot);
    void loadTasksSnapshot()
      .then(applySnapshot)
      .catch(() => {
        if (active) setNotice({
          title: 'Não foi possível carregar a agenda',
          message: 'As tarefas locais não foram alteradas. Tenta novamente.',
          retry: load,
        });
      })
      .finally(() => { if (active) setLoading(false); });
    pullRemoteTasks({ automatic: true }).catch(error => {
      console.warn('[Agenda] Atualização remota adiada:', error);
    });
    return () => { active = false; unsubscribe(); };
  }, [load]);

  const nowDate = useMemo(() => new Date(now), [now]);
  const upcomingSections = useMemo(
    () => getUpcomingAgendaSections(tasks, nowDate),
    [tasks, nowDate],
  );
  const selectedWindows = useMemo(
    () => getAgendaTasksForDate(tasks, selectedDate),
    [tasks, selectedDate],
  );
  const sections = tab === 'upcoming'
    ? upcomingSections
    : [{ key: getDateKey(selectedDate), title: '', data: selectedWindows }];

  const selectDate = value => {
    const key = dateInputToStorageDate(value);
    const date = dateFromKey(key);
    if (date) setSelectedDate(date);
    setCalendarOpen(false);
  };

  const saveDetails = async changes => {
    try {
      await taskService.updateTask(detailsTask.id, changes);
      setDetailsTask(null);
    } catch (error) {
      setNotice({
        title: 'Não foi possível guardar a tarefa',
        message: error?.code === 'TASK_NOT_FOUND'
          ? 'Esta tarefa já não existe neste dispositivo.'
          : 'A alteração não ficou guardada neste dispositivo. Tenta novamente.',
      });
      throw error;
    }
  };

  const removeDetails = async () => {
    try {
      await taskService.deleteTask(detailsTask.id);
      setDetailsTask(null);
    } catch {
      setNotice({
        title: 'Não foi possível apagar a tarefa',
        message: 'A tarefa continua guardada neste dispositivo.',
      });
    }
  };

  const openTimeline = () => navigation.navigate('Home', {
    agendaDate: getDateKey(selectedDate),
    agendaRequest: Date.now(),
  });

  const todayKey = getDateKey(getTimelineDate(nowDate));

  const renderCard = ({ item, section }) => {
    const task = item.task;
    const category = resolveCategory(task.categoryId ?? 'inbox');
    const completed = task.status === 'completed';
    const abandoned = task.status === 'abandoned';
    const neutral = completed || abandoned;
    const startMinutes = timeToMinutes(task.startTime, 420);
    const duration = item.durationMinutes ?? Math.max(1, Number(task.durationMinutes) || 30);
    const endTime = formatTimeFromMinutes(startMinutes + duration);
    // Later days already say when in their section title; only today, the current and the
    // next task keep a distance indicator.
    const indicator = item.indicator
      && (item.indicator.emphasis !== 'quiet' || section?.key === todayKey) ? item.indicator : null;
    const current = indicator?.emphasis === 'current';
    const next = indicator?.emphasis === 'next';
    const statusLabel = completed ? 'Concluída' : abandoned ? 'Abandonada' : 'Pendente';
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Abrir tarefa ${task.title}. ${category.label}. ${statusLabel}. ${task.startTime} a ${endTime}, ${formatDuration(duration)}.${indicator ? ` ${indicator.label}.` : ''}`}
        onPress={() => setDetailsTask(task)}
        style={({ pressed }) => [
          styles.card,
          { backgroundColor: neutral ? colors.taskCardNeutral : category.surface },
          pressed && styles.pressed,
        ]}
      >
        <Ionicons name={category.icon} size={20} color={category.color} />
        <View style={styles.cardCopy}>
          <Text numberOfLines={1} style={[
            styles.cardTitle,
            abandoned && styles.abandonedText,
            completed && styles.completedText,
          ]}>{task.title}</Text>
          <View style={styles.metaRow}>
            <Text numberOfLines={1} style={[styles.schedule, neutral && styles.neutralText]}>
              {task.startTime}–{endTime} · {formatDuration(duration)}
            </Text>
            {indicator && (
              <View style={styles.indicator}>
                {current && <View style={styles.nowDot} />}
                {current && <Ionicons name="hourglass-outline" size={13} color={colors.selectionText} />}
                <Text numberOfLines={1} style={[
                  styles.indicatorText,
                  (current || next) && styles.indicatorTextStrong,
                ]}>{indicator.label}</Text>
              </View>
            )}
          </View>
        </View>
      </Pressable>
    );
  };

  const empty = () => (
    <View style={styles.empty}>
      <Image source={isDark ? require('../../assets/pirilampo.png') : require('../../assets/abelha.png')}
        style={styles.emptyMascot} resizeMode="contain" />
      <Text style={styles.emptyText}>{loading ? 'A carregar agenda…' : EMPTY_COPY[tab]}</Text>
    </View>
  );

  const dateHeader = tab === 'date' ? (
    <View style={styles.dateArea}>
      <View style={styles.dateNavigation}>
        <Pressable accessibilityRole="button" accessibilityLabel="Dia anterior"
          onPress={() => setSelectedDate(value => addDays(value, -1))} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Selecionar data, ${formatAgendaDayLabel(getDateKey(selectedDate), nowDate)}`}
          accessibilityState={{ expanded: calendarOpen }} onPress={() => setCalendarOpen(value => !value)}
          style={({ pressed }) => [styles.dateButton, pressed && styles.pressed]}>
          <Ionicons name="calendar-outline" size={18} color={colors.selectionText} />
          <Text style={styles.dateLabel}>{formatAgendaDayLabel(getDateKey(selectedDate), nowDate)}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Dia seguinte"
          onPress={() => setSelectedDate(value => addDays(value, 1))} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
        </Pressable>
      </View>
      {calendarOpen && <InlineDatePicker value={formatDateForInput(selectedDate)} onSelect={selectDate} onClose={() => setCalendarOpen(false)} />}
      <Pressable accessibilityRole="button" accessibilityLabel="Abrir este dia na timeline" onPress={openTimeline}
        style={({ pressed }) => [styles.timelineAction, pressed && styles.pressed]}>
        <Text style={styles.timelineActionText}>Abrir na timeline</Text>
        <Ionicons name="arrow-forward" size={17} color={colors.selectionText} />
      </Pressable>
    </View>
  ) : null;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar à timeline" onPress={() => navigation.navigate('Home')}
          style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>Agenda</Text>
        <View style={styles.headerButton} />
      </View>
      <View accessibilityRole="tablist" style={[styles.bar, styles.tabs]}>
        {[
          ['upcoming', 'Próximas'],
          ['date', 'Por data'],
        ].map(([key, label]) => {
          const selected = tab === key;
          return (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected }}
              onPress={() => { setTab(key); setCalendarOpen(false); }}
              style={({ pressed }) => [styles.segment, selected && styles.segmentSelected, pressed && styles.pressed]}>
              <Text style={[styles.segmentText, styles.tabText, selected && styles.segmentTextSelected]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Planear amanhã"
        onPress={() => navigation.navigate('PlanTomorrow', { request: Date.now() })}
        style={({ pressed }) => [styles.planAction, pressed && styles.pressed]}>
        <Ionicons name="moon-outline" size={17} color={colors.selectionText} />
        <Text style={styles.planActionText}>Planear amanhã</Text>
        <Ionicons name="arrow-forward" size={17} color={colors.selectionText} />
      </Pressable>
      {dateHeader}
      <SectionList
        sections={sections}
        keyExtractor={item => item.task.id}
        renderItem={renderCard}
        renderSectionHeader={({ section }) => tab === 'upcoming' ? <Text style={styles.sectionTitle}>{section.title}</Text> : null}
        ListEmptyComponent={empty}
        contentContainerStyle={[styles.content, sections.every(section => section.data.length === 0) && styles.emptyContent]}
        stickySectionHeadersEnabled={false}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      />
      <TaskBanner notice={detailsTask ? null : notice} onDismiss={() => setNotice(null)} placement="top" />
      <TaskDetailsModal
        visible={Boolean(detailsTask)} mode="edit" initialValues={detailsTask}
        banner={notice} onDismissBanner={() => setNotice(null)} onClose={() => setDetailsTask(null)}
        onSave={saveDetails} onDelete={removeDetails}
        onCopy={() => storeCopiedTask(detailsTask)}
        onOpenSessionHistory={() => {
          const task = detailsTask;
          setDetailsTask(null);
          navigation.navigate('TaskSessionHistory', { task });
        }}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors, isDark) => StyleSheet.create({
  ...createSegmentStyles(colors, isDark),
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { minHeight: 56, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  tabs: { marginHorizontal: 20, marginTop: 12 },
  tabText: { fontSize: 14 },
  dateArea: { paddingHorizontal: 20, paddingTop: 10 },
  dateNavigation: { minHeight: 48, flexDirection: 'row', alignItems: 'center' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dateButton: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  dateLabel: { color: colors.text, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  planAction: { minHeight: 44, marginHorizontal: 20, marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  planActionText: { flex: 1, color: colors.selectionText, fontSize: 14, fontWeight: '600' },
  timelineAction: { minHeight: 40, alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  timelineActionText: { color: colors.selectionText, fontSize: 13, fontWeight: '600' },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 32 },
  emptyContent: { flexGrow: 1 },
  sectionTitle: { color: colors.text, fontSize: 15, fontWeight: '700', paddingTop: 16, paddingBottom: 9 },
  card: { minHeight: 60, marginBottom: 8, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardCopy: { flex: 1, minWidth: 0, gap: 2 },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  schedule: { flexShrink: 1, color: colors.textSecondary, fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  neutralText: { color: colors.taskCardMuted },
  completedText: { color: colors.completed, textDecorationLine: 'line-through' },
  abandonedText: { color: colors.textFaint },
  indicator: { marginLeft: 'auto', flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  nowDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.now },
  indicatorText: { color: colors.textMuted, fontSize: 12, lineHeight: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  indicatorTextStrong: { color: colors.selectionText, fontWeight: '700' },
  empty: { flex: 1, minHeight: 260, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 },
  emptyMascot: { width: 58, height: 58, opacity: 0.78 },
  emptyText: { color: colors.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
