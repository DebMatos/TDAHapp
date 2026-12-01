import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  VirtualizedList,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import TaskSyncStatus from './TaskSyncStatus';
import { isSameDay } from '../utils/date';
import { formatClock, periodCountdown } from '../domain/dayPeriods';
import { useDayPeriods } from '../data/DayPeriodsContext';
import { formatDuration } from '../utils/time';
const { width: SCREEN_WIDTH } = Dimensions.get('window');
const STRIP_PADDING = 12;
const DAY_WIDTH = (SCREEN_WIDTH - STRIP_PADDING * 2) / 7;
const TOTAL_DAYS = 100001;
import { getTimelineDate } from '../utils/timelineDate';
const CENTER_INDEX = Math.floor(TOTAL_DAYS / 2);

const REFERENCE_DATE = new Date();

REFERENCE_DATE.setHours(0, 0, 0, 0);

const getDateForIndex = (index) => {
  const date = new Date(REFERENCE_DATE);

  const offset = index - CENTER_INDEX;

  date.setDate(date.getDate() + offset);

  return date;
};

const getIndexForDate = (date) => {
  const normalized = new Date(date);

  normalized.setHours(0, 0, 0, 0);

  const diffMs = normalized - REFERENCE_DATE;

  const diffDays = Math.round(diffMs / (24 * 60 * 60 * 1000));

  return CENTER_INDEX + diffDays;
};

const WEEK_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export default function Header({
  onMenuPress,
  selectedDate,
  onSelectDate,
  goToNowRequest = 0,
  onSummaryPress,
}) {
  const { colors } = useTheme();
  const { periods } = useDayPeriods();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const flatListRef = useRef(null);
  const now = getTimelineDate(new Date());
  const safeSelectedDate =
    selectedDate instanceof Date ? selectedDate : new Date();

  // Estado para o título do mês
  const [visibleDate, setVisibleDate] = useState(safeSelectedDate);

  const monthName = MONTHS[visibleDate.getMonth()];
  const year = visibleDate.getFullYear();
  // Atualiza o indicador do dia a cada minuto.
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const clockDay = getTimelineDate(clock);
  const relation = isSameDay(safeSelectedDate, clockDay) ? 'today'
    : safeSelectedDate < clockDay ? 'past' : 'future';
  // Só hoje faz sentido contar o período; num dia passado fica o atalho para o resumo.
  const countdown = relation === 'today'
    ? periodCountdown(clock.getHours() * 60 + clock.getMinutes(), periods)
    : null;

  const initialSelectedIndex = getIndexForDate(safeSelectedDate);
  const initialCenteredIndex = Math.max(0, initialSelectedIndex - 3);

  // Deteta os itens visíveis para atualizar o título do mês ao deslizar (swipe)
  const onViewableItemsChanged = useRef(({ viewableItems }) => {
    if (viewableItems && viewableItems.length > 0) {
      const middleIndex = Math.floor(viewableItems.length / 2);
      const middleItem = viewableItems[middleIndex].item;
      setVisibleDate(middleItem);
    }
  }).current;

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 50,
  }).current;

  const lastGoToNowRequest = useRef(goToNowRequest);

  useEffect(() => {
    if (lastGoToNowRequest.current === goToNowRequest) return;
    lastGoToNowRequest.current = goToNowRequest;

    const currentTimelineDate = getTimelineDate(new Date());
    const centeredIndex = Math.max(0, getIndexForDate(currentTimelineDate) - 3);
    flatListRef.current?.scrollToIndex({ index: centeredIndex, animated: true });
    setVisibleDate(currentTimelineDate);
  }, [goToNowRequest]);
  return (
    <View style={styles.headerContainer}>
      {/* 1. LINHA SUPERIOR */}
      <View style={styles.topRow}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Abrir menu"
          onPress={onMenuPress}
          style={styles.iconButton}
        >
          <Ionicons name="menu-outline" size={22} color={colors.text} />
        </TouchableOpacity>

        <Text numberOfLines={1} style={styles.monthTitle}>
          {`${monthName}`}
        </Text>

        {/* Contagem do período atual; abre "O meu tempo" nesse dia. */}
        {countdown && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`${countdown.period.name}, até às ${formatClock(countdown.period.end)}. Restam ${formatDuration(countdown.remaining)}. Ver o meu tempo de hoje`}
            disabled={!onSummaryPress}
            onPress={onSummaryPress}
            activeOpacity={0.7}
            hitSlop={4}
            style={[styles.periodPill, styles.centerTasksContainer]}
          >
            <Ionicons name={countdown.period.icon} size={16} color={colors.timeOfDay[countdown.period.index]} />
            <View style={styles.periodCopy}>
              <Text numberOfLines={1} style={styles.periodText}>
                {countdown.period.name}
                <Text style={styles.periodRemaining}>{` · restam ${formatDuration(countdown.remaining)}`}</Text>
              </Text>
              <View style={styles.periodTrack}>
                <View style={[styles.periodFill, {
                  width: `${countdown.fraction * 100}%`,
                  backgroundColor: colors.timelineSegments[countdown.period.index],
                }]} />
              </View>
            </View>
          </TouchableOpacity>
        )}
        {relation === 'past' && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Ver o meu tempo deste dia"
            disabled={!onSummaryPress}
            onPress={onSummaryPress}
            activeOpacity={0.7}
            hitSlop={4}
            style={[styles.periodPill, styles.centerTasksContainer]}
          >
            <Ionicons name="stats-chart-outline" size={16} color={colors.textSecondary} />
            <Text style={styles.periodText}>Resumo</Text>
          </TouchableOpacity>
        )}

        <TaskSyncStatus />
      </View>

      {/* 2. FAIXA DESLIZÁVEL */}
      <View style={{ height: 60 }}>
        <VirtualizedList
          ref={flatListRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={initialCenteredIndex}
          initialNumToRender={14}
          windowSize={7}
          getItemCount={() => TOTAL_DAYS}
          getItem={(_data, index) => getDateForIndex(index)}
          getItemLayout={(_data, index) => ({
            length: DAY_WIDTH,

            offset: DAY_WIDTH * index,

            index,
          })}
          keyExtractor={(item) => item.toISOString()}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          contentContainerStyle={styles.flatListContainer}
          renderItem={({ item: dateItem }) => {
            const isSelected = isSameDay(dateItem, safeSelectedDate);

            const isToday = isSameDay(dateItem, now);

            return (
              <TouchableOpacity
                style={styles.dayColumn}
                onPress={() => onSelectDate?.(dateItem)}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.weekLabelText,
                    isSelected && styles.selectedWeekLabel,
                  ]}
                >
                  {WEEK_LABELS[dateItem.getDay()]}
                </Text>

                <View
                  style={[
                    styles.dayNumberCircle,
                    isSelected && styles.selectedDayCircle,
                    !isSelected && isToday && styles.todayCircle,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayNumberText,
                      isSelected && styles.selectedDayText,
                      !isSelected && isToday && styles.todayText,
                    ]}
                  >
                    {dateItem.getDate()}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      </View>
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    headerContainer: {
      backgroundColor: colors.surface,
      paddingTop: 12,
      paddingBottom: 4,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderSoft,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      marginBottom: 14,
      position: 'relative',
    },
    monthTitle: {
      flex: 1,
      minWidth: 0,
      fontSize: 20,
      fontWeight: '700',
      color: colors.text,
    },
    centerTasksContainer: {
      marginHorizontal: 6,
      flexShrink: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tasksInline: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    periodPill: {
      minHeight: 36,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 8,
    },
    periodCopy: {
      gap: 4,
    },
    periodTrack: {
      height: 3,
      borderRadius: 2,
      overflow: 'hidden',
      backgroundColor: colors.surfaceMuted,
    },
    periodFill: {
      height: 3,
    },
    periodText: {
      maxWidth: 170,
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,
      includeFontPadding: false,
    },
    periodRemaining: {
      fontWeight: '500',
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
 
    nowButton: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceSoft,
      borderWidth: 1,
      borderColor: colors.borderSoft,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      gap: 5,
    },
    nowText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.text,
    },

    /* FLATLIST STYLES */
    flatListContainer: {
      paddingHorizontal: STRIP_PADDING,
    },
    dayColumn: {
      alignItems: 'center',
      width: DAY_WIDTH, //Garante que 7 dias cabem matematicamente no ecrã
    },
    weekLabelText: {
      fontSize: 11,
      fontWeight: '500',
      color: colors.textMuted,
      marginBottom: 6,
    },
    selectedWeekLabel: {
      color: colors.selectionText,
      fontWeight: '700',
    },
    dayNumberCircle: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayNumberText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    selectedDayCircle: {
      backgroundColor: colors.selection,
      borderRadius: 17,
    },
    selectedDayText: {
      color: colors.surface,
      fontWeight: '700',
    },
    todayCircle: {
      borderRadius: 17,
      borderWidth: 1.5,
      borderColor: colors.selectionText,
      backgroundColor: colors.selectionSoft,
    },
    todayText: {
      color: colors.selectionText,
      fontWeight: '700',
    },

    iconButton: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bee: {
      resizeMode: 'contain',
    },
  });
