import TaskBanner from '../TaskBanner';
import InlineDatePicker from '../InlineDatePicker';
import InlineTimePicker from '../InlineTimePicker';
import { formatTimeInput, isValidTime } from '../../utils/time';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  Animated,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCategories } from '../../data/CategoryContext';
import { useTheme } from '../../theme/ThemeContext';
import {
  createSegmentStyles,
  createTaskSheetStyles,
  TASK_DETAILS_HEIGHT_RATIO,
} from '../../theme/styles/taskSheets.styles';
import {
  formatDateForInput,
  getTodayDateInput,
  formatDateInput,
  isValidDateInput,
  dateInputToStorageDate,
  addDaysToDateInput,
  getDateDisplayLabel,
  postponeSchedule,
} from '../../utils/taskDateInput';

import { getFloatingButtonStyles } from '../../theme/styles/buttons.styles';
import { formatTrackingMinutes, getTrackingComparisonLabel } from '../../utils/taskSessionHistory';

const DAY_MINUTES = 24 * 60;
const SCREEN_HEIGHT = Dimensions.get('screen').height;

const NORMAL_SHEET_HEIGHT = Math.round(SCREEN_HEIGHT * TASK_DETAILS_HEIGHT_RATIO);

const MIN_SHEET_HEIGHT = 260;

const DURATION_PRESETS = [15, 30, 45, 60, 120];

// Each option saves immediately, relative to the last committed schedule.
const POSTPONE_OPTIONS = [
  { id: '15', label: '+15 min', minutes: 15 },
  { id: '30', label: '+30 min', minutes: 30 },
  { id: '60', label: '+1 h', minutes: 60 },
  { id: 'tomorrow', label: 'Amanhã', days: 1 },
];

const STATUS_LABELS = { completed: 'Concluída', abandoned: 'Abandonada' };

const getPriorityOptions = (colors) => [
  {
    id: null,
    label: 'Sem prioridade',
    icon: 'flag-outline',
    color: colors.textMuted,
  },
  {
    id: 'low',
    label: 'Baixa',
    icon: 'flag',
    color: colors.priority.low,
  },
  {
    id: 'medium',
    label: 'Média',
    icon: 'flag',
    color: colors.priority.medium,
  },
  {
    id: 'high',
    label: 'Alta',
    icon: 'flag',
    color: colors.priority.high,
  },
];

const getPriorityLabel = (priority, options) =>
  options.find((item) => item.id === priority)?.label ?? 'Sem prioridade';

const getPriorityColor = (priority, options, colors) =>
  options.find((item) => item.id === priority)?.color ?? colors.textMuted;

/* -------------------------------------------------------
   HELPERS
------------------------------------------------------- */

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const normalizeMinutes = (minutes) => ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

const formatTime = (minutes) => {
  const normalized = normalizeMinutes(minutes);

  const hours = Math.floor(normalized / 60);

  const mins = normalized % 60;

  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
};

const parseTime = (value, fallback = 7 * 60) => {
  if (!value || !value.includes(':')) {
    return fallback;
  }

  const [hours, minutes] = value.split(':').map(Number);

  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return fallback;
  }

  return normalizeMinutes(hours * 60 + minutes);
};

const formatDuration = (minutes) => {
  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);

  const mins = minutes % 60;

  if (mins === 0) {
    return `${hours} h`;
  }

  return `${hours} h ${mins} min`;
};

/* -------------------------------------------------------
   TIME
------------------------------------------------------- */

/* -------------------------------------------------------
   DATE
------------------------------------------------------- */

/* -------------------------------------------------------
   COMPONENT
------------------------------------------------------- */

export default function TaskDetailsModal({
  visible,
  embedded = false,
  mode = 'create',
  initialValues = null,
  onClose,
  onSave,
  banner,
  onDismissBanner,
  onDelete,
  onCopy,
  onStartTracking,
  onPauseTracking,
  onOpenSessionHistory,
  isTracking = false,
  trackingBusy = false,
  trackedDurationMs = null,
}) {
  const { colors, isDark } = useTheme();
  const { favoriteCategories: categoryOptions, otherCategories = [], resolveCategory } = useCategories();
  const buttonStyles = getFloatingButtonStyles(isDark);
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const insets = useSafeAreaInsets();
  const EXPANDED_SHEET_HEIGHT = Math.max(MIN_SHEET_HEIGHT, SCREEN_HEIGHT - insets.top);
  const priorityOptions = useMemo(() => getPriorityOptions(colors), [colors]);
  const isEdit = mode === 'edit';

  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [copyConfirmed, setCopyConfirmed] = useState(false);
  const copyFeedbackTimer = useRef(null);
  const isBusy = isSaving || isDeleting;

  useEffect(() => () => clearTimeout(copyFeedbackTimer.current), []);
  useEffect(() => {
    setCopyConfirmed(false);
    setPanel(null);
    clearTimeout(copyFeedbackTimer.current);
  }, [visible, initialValues?.id]);

  const [title, setTitle] = useState('');

  // One inline editor at a time; task values remain in their existing state.
  const [activeField, setActiveField] = useState(isEdit ? null : 'title');
  const isEditingTitle = activeField === 'title';
  const isEditingPriority = activeField === 'priority';

  const [dateValue, setDateValue] = useState(getTodayDateInput());

  const [startTime, setStartTime] = useState('07:00');

  const [endTime, setEndTime] = useState('07:30');

  const [duration, setDuration] = useState(30);

  const [customDuration, setCustomDuration] = useState('');

  const [customDurationOpen, setCustomDurationOpen] = useState(false);

  // “…” in the category bar reveals the non-favorite categories.
  const [otherCategoriesOpen, setOtherCategoriesOpen] = useState(false);

  // Secondary surfaces: 'postpone' options, the header 'menu' or its 'confirmDelete' step.
  const [panel, setPanel] = useState(null);

  const [menuTop, setMenuTop] = useState(0);

  const [categoryId, setCategoryId] = useState('inbox');

  const [status, setStatus] = useState('pending');

  const [priority, setPriority] = useState(null);

  const [repeat, setRepeat] = useState('never');

  const [notes, setNotes] = useState('');

  const trackedMinutes = trackedDurationMs === null
    ? null
    : Math.max(0, trackedDurationMs) / 60000;
  const displayedTrackedMinutes = trackedMinutes ?? 0;

  const [savedSnapshot, setSavedSnapshot] = useState(null);

  const [isExpanded, setIsExpanded] = useState(false);

  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const titleInputRef = useRef(null);

  const scrollRef = useRef(null);

  const scheduleBaseRef = useRef({
    date: getTodayDateInput(),

    startTime: '07:00',
  });

  const sheetHeight = useRef(new Animated.Value(NORMAL_SHEET_HEIGHT)).current;

  const sheetBottom = useRef(new Animated.Value(0)).current;
  const activeAnimation = useRef(null);

  const stopSheetAnimation = useCallback(() => {
    const animation = activeAnimation.current;
    activeAnimation.current = null;
    animation?.stop();
  }, []);

  const dismissDetails = () => {
    stopSheetAnimation();
    onClose?.();
  };

  const dragStartHeightRef = useRef(NORMAL_SHEET_HEIGHT);
  const selectedCategory = useMemo(() => resolveCategory(categoryId), [categoryId, resolveCategory]);
  const otherSelected = !categoryOptions.some((item) => item.id === categoryId);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        title: title.trim(),
        date: dateValue,
        startTime,
        endTime,
        duration,
        categoryId,
        priority,
        status,
        repeat,
        notes: notes.trim(),
      }),
    [title, dateValue, startTime, endTime, duration, categoryId, priority, status, repeat, notes],
  );

  const canSave =
    title.trim().length > 0 &&
    isValidDateInput(dateValue) &&
    isValidTime(startTime) &&
    isValidTime(endTime);

  const isDirty = savedSnapshot !== null && currentSnapshot !== savedSnapshot;

  const saveIconColor = !canSave
    ? colors.textFaint
    : isDirty
      ? colors.saveAction
      : colors.textMuted;

  /* -------------------------------------------------------
     SHEET
  ------------------------------------------------------- */

  const animateGeometry = (baseHeight, bottomValue) => {
    stopSheetAnimation();
    const height = Math.max(
      MIN_SHEET_HEIGHT,

      baseHeight - bottomValue,
    );

    const animation = Animated.parallel([
      Animated.spring(sheetHeight, {
        toValue: height,

        useNativeDriver: false,

        tension: 70,

        friction: 11,
      }),

      Animated.spring(sheetBottom, {
        // KeyboardAvoidingView owns the keyboard offset; do not apply it twice.
        toValue: 0,

        useNativeDriver: false,

        tension: 70,

        friction: 11,
      }),
    ]);
    activeAnimation.current = animation;
    animation.start(() => {
      if (activeAnimation.current === animation) activeAnimation.current = null;
    });
  };

  const animateSheetTo = (expanded) => {
    const baseHeight = expanded ? EXPANDED_SHEET_HEIGHT : NORMAL_SHEET_HEIGHT;

    setIsExpanded(expanded);

    animateGeometry(baseHeight, keyboardHeight);
  };

  const closeFromDrag = () => {
    stopSheetAnimation();
    const animation = Animated.parallel([
      Animated.timing(sheetHeight, {
        toValue: 0,

        duration: 180,

        useNativeDriver: false,
      }),

      Animated.timing(sheetBottom, {
        toValue: 0,

        duration: 180,

        useNativeDriver: false,
      }),
    ]);
    activeAnimation.current = animation;
    animation.start(({ finished }) => {
      if (activeAnimation.current !== animation) return;
      activeAnimation.current = null;
      if (!finished) return;
      sheetHeight.setValue(NORMAL_SHEET_HEIGHT);

      sheetBottom.setValue(0);

      setIsExpanded(false);

      setKeyboardHeight(0);

      onClose?.();
    });
  };

  const sheetPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => keyboardHeight === 0,

        onMoveShouldSetPanResponder: (_, gesture) =>
          keyboardHeight === 0 && Math.abs(gesture.dy) > 3,

        onPanResponderGrant: () => {
          stopSheetAnimation();
          sheetHeight.stopAnimation((height) => {
            dragStartHeightRef.current = height;
          });
        },

        onPanResponderMove: (_, gesture) => {
          const nextHeight = clamp(
            dragStartHeightRef.current - gesture.dy,

            MIN_SHEET_HEIGHT,

            EXPANDED_SHEET_HEIGHT,
          );

          sheetHeight.setValue(nextHeight);
        },

        onPanResponderRelease: (_, gesture) => {
          const draggedUp = gesture.dy < -45 || gesture.vy < -0.55;

          const draggedDown = gesture.dy > 55 || gesture.vy > 0.65;

          if (!isExpanded) {
            if (draggedUp) {
              animateSheetTo(true);

              return;
            }

            if (draggedDown) {
              closeFromDrag();

              return;
            }

            animateSheetTo(false);

            return;
          }

          if (draggedDown) {
            animateSheetTo(false);

            return;
          }

          animateSheetTo(true);
        },

        onPanResponderTerminate: () => {
          animateSheetTo(isExpanded);
        },
      }),
    [isExpanded, keyboardHeight, sheetHeight, stopSheetAnimation, EXPANDED_SHEET_HEIGHT],
  );

  /* -------------------------------------------------------
     KEYBOARD
  ------------------------------------------------------- */

  useEffect(() => {
    if (!visible) {
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';

    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (event) => {
      const height = event.endCoordinates?.height || 0;

      setKeyboardHeight(height);

      const baseHeight = isExpanded ? EXPANDED_SHEET_HEIGHT : NORMAL_SHEET_HEIGHT;

      animateGeometry(baseHeight, height);

      if (isEditingTitle) {
        requestAnimationFrame(() => {
          scrollRef.current?.scrollTo({
            y: 0,

            animated: false,
          });
        });
      }
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);

      const baseHeight =
        isExpanded || ['date', 'startTime', 'endTime'].includes(activeField)
          ? EXPANDED_SHEET_HEIGHT
          : NORMAL_SHEET_HEIGHT;

      animateGeometry(baseHeight, 0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible, isExpanded, isEditingTitle, activeField, EXPANDED_SHEET_HEIGHT]);

  /* -------------------------------------------------------
     FOCUS
  ------------------------------------------------------- */

  useEffect(() => {
    if (!visible || !isEditingTitle) {
      return;
    }

    scrollRef.current?.scrollTo({
      y: 0,

      animated: false,
    });

    const timer = setTimeout(() => {
      titleInputRef.current?.focus();
    }, 80);

    return () => clearTimeout(timer);
  }, [visible, isEditingTitle]);

  /* -------------------------------------------------------
     RESET
  ------------------------------------------------------- */

  useLayoutEffect(() => {
    stopSheetAnimation();
    if (!visible) {
      return;
    }

    setIsExpanded(true);

    setKeyboardHeight(0);

    setSavedSnapshot(null);

    sheetHeight.setValue(EXPANDED_SHEET_HEIGHT);

    sheetBottom.setValue(0);
    return stopSheetAnimation;
  }, [visible, sheetHeight, sheetBottom, stopSheetAnimation]);

  /* -------------------------------------------------------
     LOAD
  ------------------------------------------------------- */

  useLayoutEffect(() => {
    if (!visible) {
      return;
    }

    const initialStart = initialValues?.startTime ?? '07:00';

    const initialDuration = Math.max(
      1,

      Number(initialValues?.durationMinutes) || 30,
    );

    const startMinutes = parseTime(initialStart);

    const initialEnd = formatTime(startMinutes + initialDuration);

    const initialStatus = initialValues?.status ?? 'pending';

    let initialDate = getTodayDateInput();

    if (initialValues?.date) {
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(initialValues.date)) {
        initialDate = initialValues.date;
      } else {
        const formatted = formatDateForInput(initialValues.date);

        if (formatted) {
          initialDate = formatted;
        }
      }
    }

    const initialTitle = initialValues?.title || '';

    const initialCategory = initialValues?.categoryId || 'inbox';

    const initialPriority = initialValues?.priority ?? null;

    const initialRepeat = initialValues?.repeat ?? 'never';

    const initialNotes = initialValues?.notes ?? '';

    scheduleBaseRef.current = {
      date: initialDate,

      startTime: initialStart,
    };

    setTitle(initialTitle);

    setDateValue(initialDate);

    setStartTime(initialStart);

    setDuration(initialDuration);

    setEndTime(initialEnd);

    setCategoryId(initialCategory);

    setStatus(initialStatus);

    setRepeat(initialRepeat);

    setActiveField(isEdit ? null : 'title');

    setNotes(initialNotes);

    setPriority(initialPriority);

    if (DURATION_PRESETS.includes(initialDuration)) {
      setCustomDuration('');
    } else {
      setCustomDuration(String(initialDuration));
    }

    setSavedSnapshot(
      JSON.stringify({
        title: initialTitle.trim(),

        date: initialDate,

        startTime: initialStart,

        endTime: initialEnd,

        duration: initialDuration,

        categoryId: initialCategory,

        priority: initialPriority,

        status: initialStatus,

        repeat: initialRepeat,

        notes: initialNotes.trim(),
      }),
    );
  }, [visible, initialValues, isEdit]);

  /* -------------------------------------------------------
     SCHEDULE EDIT
  ------------------------------------------------------- */

  const commitManualScheduleBase = (
    nextDate = dateValue,

    nextStart = startTime,
  ) => {
    if (isValidDateInput(nextDate) && isValidTime(nextStart)) {
      scheduleBaseRef.current = {
        date: nextDate,

        startTime: nextStart,
      };
    }
  };

  const updateDate = (value) => {
    const formatted = formatDateInput(value);

    setDateValue(formatted);

    if (isValidDateInput(formatted)) {
      commitManualScheduleBase(formatted, startTime);
    }
  };

  const updateStartTime = (value) => {
    const formatted = formatTimeInput(value);

    setStartTime(formatted);

    if (!isValidTime(formatted)) {
      return;
    }

    const startMinutes = parseTime(formatted);

    setEndTime(formatTime(startMinutes + duration));

    commitManualScheduleBase(dateValue, formatted);
  };

  const updateEndTime = (value) => {
    const formatted = formatTimeInput(value);

    setEndTime(formatted);

    if (!isValidTime(formatted) || !isValidTime(startTime)) {
      return;
    }

    const startMinutes = parseTime(startTime);

    let endMinutes = parseTime(formatted);

    if (endMinutes <= startMinutes) {
      endMinutes += DAY_MINUTES;
    }

    const nextDuration = Math.max(
      1,

      endMinutes - startMinutes,
    );

    setDuration(nextDuration);

    if (DURATION_PRESETS.includes(nextDuration)) {
      setCustomDuration('');
    } else {
      setCustomDuration(String(nextDuration));
    }
  };

  const updateDuration = (value) => {
    const safeValue = Math.max(
      1,

      Number(value) || 1,
    );

    setDuration(safeValue);

    if (!isValidTime(startTime)) {
      return;
    }

    const startMinutes = parseTime(startTime);

    setEndTime(formatTime(startMinutes + safeValue));
  };

  const handlePresetDuration = (preset) => {
    setCustomDuration('');

    setCustomDurationOpen(false);

    updateDuration(preset);

    setActiveField(null);

    Keyboard.dismiss();
  };

  const handleCustomDuration = (value) => {
    const digits = value.replace(/\D/g, '').slice(0, 4);

    setCustomDuration(digits);

    if (!digits) {
      return;
    }

    updateDuration(Number(digits));
  };

  /* -------------------------------------------------------
     POSTPONE
  ------------------------------------------------------- */

  /* -------------------------------------------------------
     SAVE
  ------------------------------------------------------- */

  // Saves the whole draft; quick actions pass the fields they change.
  const handleSave = async (overrides = {}) => {
    if (!canSave || isBusy) {
      return;
    }

    const startMinutes = parseTime(startTime);

    try {
      setIsSaving(true);

      await onSave({
        title: title.trim(),
        date: dateInputToStorageDate(dateValue),
        startTime: formatTime(startMinutes),
        durationMinutes: duration,
        categoryId,
        notes: notes.trim(),
        repeat,
        status,
        priority,
        ...overrides,
      });

      setSavedSnapshot(currentSnapshot);
    } catch (error) {
      // O HomeScreen já mostra o erro ao utilizador.
    } finally {
      setIsSaving(false);
    }
  };

  const setTaskStatus = (nextStatus) => {
    setPanel(null);
    closeInlineEditor();
    return handleSave({ status: nextStatus });
  };

  const postponeTask = (option) => {
    const base = scheduleBaseRef.current;

    if (!isValidDateInput(base.date) || !isValidTime(base.startTime)) {
      return undefined;
    }

    const next = option.days
      ? { date: addDaysToDateInput(base.date, option.days), startMinutes: parseTime(base.startTime) }
      : postponeSchedule(base.date, base.startTime, option.minutes);

    setPanel(null);
    closeInlineEditor();

    return handleSave({
      date: dateInputToStorageDate(next.date),
      startTime: formatTime(next.startMinutes),
    });
  };

  const handleDelete = async () => {
    if (isBusy || !onDelete) return;
    setIsDeleting(true);
    try {
      await onDelete();
    } catch {
      // The parent presents the local error; keep the form open.
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCopy = () => {
    if (isBusy || !onCopy) return;
    setPanel(null);
    onCopy();
    setCopyConfirmed(true);
    clearTimeout(copyFeedbackTimer.current);
    copyFeedbackTimer.current = setTimeout(() => setCopyConfirmed(false), 1200);
    copyFeedbackTimer.current?.unref?.();
  };

  const closeInlineEditor = () => {
    setActiveField(null);
    setCustomDurationOpen(false);
    setOtherCategoriesOpen(false);
    Keyboard.dismiss();
  };

  const openInlineEditor = (field) => {
    Keyboard.dismiss();
    setPanel(null);
    setCustomDurationOpen(false);
    setOtherCategoriesOpen(false);
    setActiveField(field);
    if (['date', 'startTime', 'endTime'].includes(field)) {
      // Let the keyboard's hide event own geometry until it has gone away.
      if (keyboardHeight > 0) setIsExpanded(true);
      else animateSheetTo(true);
    }
  };

  const canConfirmField =
    activeField === 'title'
      ? Boolean(title.trim())
      : activeField === 'date'
        ? isValidDateInput(dateValue)
        : true;

  const confirmInlineEditor = () => {
    if (!isBusy && canConfirmField) closeInlineEditor();
  };

  /* -------------------------------------------------------
     SCHEDULE RENDER
  ------------------------------------------------------- */

  const renderScheduleLine = () => {
    const dateContent = (
      <TouchableOpacity
        disabled={isBusy}
        accessibilityRole="button"
        accessibilityState={{ disabled: isBusy, expanded: activeField === 'date' }}
        activeOpacity={0.7}
        style={styles.propertyTouch}
        accessibilityLabel="Editar data"
        onPress={() => (activeField === 'date' ? closeInlineEditor() : openInlineEditor('date'))}
      >
        <Text style={styles.inlineDateText}>{getDateDisplayLabel(dateValue)}</Text>
      </TouchableOpacity>
    );

    const timeContent = (
      <View style={styles.inlineTimeEditor}>
        {['startTime', 'endTime'].map((field, index) => (
          <React.Fragment key={field}>
            {index === 1 && <Text style={styles.inlineArrow}>→</Text>}
            <TouchableOpacity
              disabled={isBusy}
              accessibilityRole="button"
              accessibilityState={{
                disabled: isBusy,
                expanded: activeField === field,
                selected: activeField === field,
              }}
              accessibilityLabel={index === 0 ? 'Editar hora de início' : 'Editar hora de fim'}
              activeOpacity={0.7}
              style={[styles.propertyTouch, activeField === field && styles.activeTimeTouch]}
              onPress={() =>
                activeField === field ? closeInlineEditor() : openInlineEditor(field)
              }
            >
              <Text
                style={[
                  styles.inlineTimeText,
                  activeField === field && styles.activeInlineTimeText,
                ]}
              >
                {index === 0 ? startTime : endTime}
              </Text>
            </TouchableOpacity>
          </React.Fragment>
        ))}
      </View>
    );

    const durationContent = (
      <TouchableOpacity
        disabled={isBusy}
        accessibilityRole="button"
        accessibilityState={{ disabled: isBusy, expanded: activeField === 'duration' }}
        activeOpacity={0.7}
        style={styles.propertyTouch}
        accessibilityLabel="Editar duração"
        onPress={() => (activeField === 'duration' ? closeInlineEditor() : openInlineEditor('duration'))}
      >
        <Text style={styles.inlineDurationText}>{formatDuration(duration)}</Text>
      </TouchableOpacity>
    );

    const customSelected = customDurationOpen || !DURATION_PRESETS.includes(duration);

    const renderDurationOptions = () => (
      <View style={styles.editorArea}>
        <View style={styles.bar}>
          {DURATION_PRESETS.map((preset) => segment({
            key: String(preset),
            label: preset === 120 ? '2 h' : preset === 60 ? '1 h' : `${preset} min`,
            selected: !customSelected && duration === preset,
            grow: true,
            onPress: () => handlePresetDuration(preset),
          }))}
          {segment({
            key: 'custom',
            label: '…',
            accessibilityLabel: 'Outra duração',
            selected: customSelected,
            onPress: () => {
              setCustomDuration(String(duration));
              setCustomDurationOpen(true);
            },
          })}
        </View>
        {customSelected && (
          <View style={styles.customDuration}>
            <TextInput
              editable={!isBusy}
              accessibilityLabel="Duração em minutos"
              style={styles.customDurationInput}
              value={customDuration}
              onBlur={() => setActiveField((field) => (field === 'duration' ? null : field))}
              onChangeText={handleCustomDuration}
              keyboardType="number-pad"
              maxLength={4}
              autoFocus={customDurationOpen}
              placeholder="45"
              placeholderTextColor={colors.textFaint}
              onSubmitEditing={confirmInlineEditor}
            />
            <Text style={styles.customDurationUnit}>min</Text>
          </View>
        )}
      </View>
    );


    return (
      <>
        <ScrollView
          horizontal
          contentContainerStyle={styles.scheduleLine}
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator={false}
        >
          {[
            { field: 'date', icon: 'calendar-outline', content: dateContent },
            { field: 'time', icon: 'time-outline', content: timeContent },
            { field: 'duration', icon: 'timer-outline', content: durationContent },
          ].map(({ field, icon, content }) => (
            <View key={field} style={styles.scheduleItem}>
              <Ionicons name={icon} size={16} color={colors.textMuted} />
              {content}
            </View>
          ))}
        </ScrollView>
        {activeField === 'duration' && renderDurationOptions()}
      </>
    );
  };

  const menuOpen = panel === 'menu';
  const confirmingDelete = panel === 'confirmDelete';
  const menuItems = [
    onCopy && { label: 'Copiar tarefa', icon: 'copy-outline', onPress: handleCopy },
    status === 'pending' && { label: 'Abandonar tarefa', icon: 'close-circle-outline', onPress: () => setTaskStatus('abandoned') },
    onDelete && { label: 'Apagar tarefa', icon: 'trash-outline', danger: true, onPress: () => setPanel('confirmDelete') },
  ].filter(Boolean);
  const hasMenu = isEdit && menuItems.length > 0;

  // One segmented-bar language for every choice and action in the sheet.
  const segment = ({
    key, label, accessibilityLabel, icon, iconColor, textColor, onPress,
    disabled = isBusy, selected = false, grow = false, compact = false, expanded, iconSize = 17,
  }) => (
    <TouchableOpacity
      key={key ?? label}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled, selected, ...(expanded !== undefined && { expanded }) }}
      style={[
        styles.segment,
        grow && styles.segmentGrow,
        compact && styles.segmentCompact,
        selected && styles.segmentSelected,
        disabled && styles.segmentDisabled,
      ]}
      activeOpacity={0.7}
      onPress={onPress}
    >
      {icon && (
        <Ionicons
          name={icon}
          size={iconSize}
          color={iconColor ?? (selected ? colors.selectionText : colors.textSecondary)}
        />
      )}
      {!!label && (
        <Text
          numberOfLines={1}
          style={[
            styles.segmentText,
            selected && styles.segmentTextSelected,
            textColor && { color: textColor },
          ]}
        >
          {label}
        </Text>
      )}
    </TouchableOpacity>
  );

  const renderActions = () => {
    if (status !== 'pending') {
      // A state, not an action: a plain read row with one quiet way back.
      const reopenDisabled = !canSave || isBusy;
      return (
        <View style={styles.statusRow}>
          <Ionicons
            name={status === 'completed' ? 'checkmark-circle-outline' : 'close-circle-outline'}
            size={18}
            color={colors.textMuted}
          />
          <Text style={styles.statusText}>{STATUS_LABELS[status]}</Text>
          <TouchableOpacity
            disabled={reopenDisabled}
            accessibilityRole="button"
            accessibilityLabel="Reabrir tarefa"
            accessibilityState={{ disabled: reopenDisabled }}
            style={[styles.reopenButton, reopenDisabled && styles.segmentDisabled]}
            activeOpacity={0.7}
            onPress={() => setTaskStatus('pending')}
          >
            <Ionicons name="arrow-undo-outline" size={16} color={colors.selectionText} />
            <Text style={styles.reopenText}>Reabrir</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (panel === 'postpone') {
      return (
        <View style={[styles.bar, styles.actionsBar]}>
          {segment({
            key: 'back',
            accessibilityLabel: 'Voltar às ações',
            icon: 'chevron-back',
            compact: true,
            expanded: true,
            onPress: () => setPanel(null),
          })}
          {POSTPONE_OPTIONS.map((option) => segment({
            key: option.id,
            label: option.label,
            accessibilityLabel: `Adiar ${option.label}`,
            onPress: () => postponeTask(option),
          }))}
        </View>
      );
    }

    const canPause = isTracking && Boolean(onPauseTracking);
    const startLabel = isTracking
      ? canPause ? 'Pausar' : 'Em execução'
      : trackingBusy
        ? trackedMinutes !== null ? 'A continuar…' : 'A iniciar…'
        : trackedMinutes !== null ? 'Continuar' : 'Iniciar';

    return (
      <View style={[styles.bar, styles.actionsBar]}>
        {onStartTracking && segment({
          label: startLabel,
          accessibilityLabel: canPause
            ? 'Pausar tarefa'
            : isTracking
              ? 'Tarefa em execução'
              : trackedMinutes !== null ? 'Continuar tarefa' : 'Iniciar tarefa',
          icon: canPause ? 'pause' : isTracking ? 'time-outline' : 'play',
          selected: true,
          grow: true,
          disabled: isBusy || trackingBusy || (isTracking && !canPause),
          onPress: canPause ? onPauseTracking : onStartTracking,
        })}
        {segment({
          label: 'Concluir',
          accessibilityLabel: 'Concluir tarefa',
          icon: 'checkmark',
          grow: true,
          disabled: !canSave || isBusy,
          onPress: () => setTaskStatus('completed'),
        })}
        {segment({
          label: 'Adiar',
          accessibilityLabel: 'Adiar tarefa',
          icon: 'play-skip-forward-outline',
          grow: true,
          disabled: !canSave || isBusy,
          expanded: false,
          onPress: () => {
            closeInlineEditor();
            setPanel('postpone');
          },
        })}
      </View>
    );
  };

  const content = (
    <View style={styles.overlay}>
      <Pressable style={styles.backdrop} onPress={dismissDetails} />
      <TaskBanner notice={visible ? banner : null} onDismiss={onDismissBanner} placement="top" />

      <KeyboardAvoidingView style={styles.keyboardContainer} behavior="padding" pointerEvents="box-none">
        <View style={styles.keyboardContainer} pointerEvents="box-none">
          <Animated.View
            testID="task-details-sheet"
            style={[
              styles.sheet,

              {
                height: sheetHeight,

                bottom: sheetBottom,
              },
            ]}
          >
            {/* TOP */}

            <View style={styles.topBar}>
              <View {...sheetPanResponder.panHandlers} style={styles.dragZone}>
                <View style={styles.handle} />
              </View>
            </View>

            {/* TITLE */}

            <View
              style={[styles.titleRow, styles.stickyTitle]}
              onLayout={({ nativeEvent }) => setMenuTop(nativeEvent.layout.y + nativeEvent.layout.height)}
            >
              <Ionicons
                name={selectedCategory.icon}
                size={24}
                color={selectedCategory.color}
                style={styles.titleCategoryIcon}
              />

              {isEditingTitle ? (
                <TextInput
                  editable={!isBusy}
                  accessibilityLabel="Título da tarefa"
                  ref={titleInputRef}
                  style={[styles.titleInput, styles.editTitleInput]}
                  value={title}
                  onChangeText={setTitle}
                  returnKeyType="done"
                  onBlur={() => setActiveField((field) => (field === 'title' ? null : field))}
                  onSubmitEditing={confirmInlineEditor}
                  placeholder="O que vais fazer?"
                  placeholderTextColor={colors.textFaint}
                />
              ) : (
                <TouchableOpacity
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isBusy }}
                  style={styles.editTitleTouch}
                  accessibilityLabel="Editar título da tarefa"
                  activeOpacity={0.7}
                  onPress={() => {
                    closeInlineEditor();

                    scrollRef.current?.scrollTo({
                      y: 0,

                      animated: false,
                    });

                    setActiveField('title');
                  }}
                >
                  <Text style={styles.editTitle} numberOfLines={3}>
                    {title || 'O que vais fazer?'}
                  </Text>
                </TouchableOpacity>
              )}
              {hasMenu && (
                <TouchableOpacity
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isBusy, expanded: menuOpen }}
                  accessibilityLabel={copyConfirmed ? 'Tarefa copiada' : 'Mais ações'}
                  style={styles.menuHeaderButton}
                  activeOpacity={0.65}
                  onPress={() => {
                    closeInlineEditor();
                    setPanel(menuOpen ? null : 'menu');
                  }}
                >
                  <Ionicons
                    name={copyConfirmed ? 'checkmark' : 'ellipsis-horizontal'}
                    size={20}
                    color={copyConfirmed ? colors.selectionText : colors.textMuted}
                  />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView
              ref={scrollRef}
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              onScrollBeginDrag={
                ['date', 'startTime', 'endTime'].includes(activeField) ? undefined : closeInlineEditor
              }
            >
              {/* SCHEDULE */}

              <View style={styles.scheduleArea}>{renderScheduleLine()}</View>

              {visible && activeField === 'date' && keyboardHeight === 0 && (
                <InlineDatePicker
                  value={dateValue}
                  disabled={isBusy}
                  onSelect={(date) => {
                    updateDate(date);
                    closeInlineEditor();
                  }}
                  onClose={closeInlineEditor}
                />
              )}

              {visible && ['startTime', 'endTime'].includes(activeField) && (
                <InlineTimePicker
                  key={activeField}
                  value={activeField === 'startTime' ? startTime : endTime}
                  disabled={isBusy}
                  onChange={(time) => {
                    if (activeField === 'startTime') updateStartTime(time);
                    else updateEndTime(time);
                    closeInlineEditor();
                  }}
                />
              )}

              {/* ACTIONS — the frequent decisions, each saved with one tap */}

              {isEdit && renderActions()}

              {/* CATEGORY */}

              {activeField !== 'category' ? (
                <TouchableOpacity
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Editar categoria"
                  accessibilityState={{ disabled: isBusy }}
                  style={styles.propertyRow}
                  activeOpacity={0.7}
                  onPress={() => openInlineEditor('category')}
                >
                  <View style={styles.propertyIcon}>
                    <Ionicons name={selectedCategory.icon} size={20} color={selectedCategory.color} />
                  </View>
                  <View style={styles.propertyContent}>
                    <Text style={styles.propertyLabel}>Categoria</Text>
                    <Text style={[styles.propertyText, { color: selectedCategory.color }]}>
                      {selectedCategory.label}
                    </Text>
                  </View>
                </TouchableOpacity>
              ) : (
                <View>
                  <View style={[styles.bar, styles.selectorBar]}>
                    {categoryOptions.map((item) => {
                      const selected = item.id === categoryId;
                      return segment({
                        key: item.id,
                        label: selected ? item.label : '',
                        accessibilityLabel: item.label,
                        icon: item.icon,
                        iconSize: 20,
                        iconColor: selected ? item.color : colors.textMuted,
                        textColor: item.color,
                        selected,
                        grow: selected,
                        onPress: () => {
                          closeInlineEditor();
                          setCategoryId(item.id);
                        },
                      });
                    })}
                    {(otherSelected || otherCategories.length > 0) && segment({
                      key: 'other',
                      label: otherSelected ? selectedCategory.label : '…',
                      accessibilityLabel: otherSelected ? `${selectedCategory.label}, outras categorias` : 'Outras categorias',
                      icon: otherSelected ? selectedCategory.icon : undefined,
                      iconSize: 20,
                      iconColor: otherSelected ? selectedCategory.color : undefined,
                      textColor: otherSelected ? selectedCategory.color : undefined,
                      selected: otherSelected,
                      grow: otherSelected,
                      expanded: otherCategoriesOpen,
                      onPress: () => setOtherCategoriesOpen((open) => !open),
                    })}
                  </View>
                  {otherCategoriesOpen && (
                    <View style={styles.list}>
                      {otherCategories.map((item) => {
                        const selected = item.id === categoryId;
                        return (
                          <TouchableOpacity
                            key={item.id}
                            disabled={isBusy}
                            accessibilityRole="button"
                            accessibilityLabel={item.label}
                            accessibilityState={{ disabled: isBusy, selected }}
                            style={[styles.listItem, selected && styles.segmentSelected]}
                            activeOpacity={0.7}
                            onPress={() => {
                              closeInlineEditor();
                              setCategoryId(item.id);
                            }}
                          >
                            <Ionicons name={item.icon} size={20} color={item.color} />
                            <Text numberOfLines={1} style={[styles.listItemText, selected && { color: item.color }]}>{item.label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              )}

              {/* PRIORITY */}

              {!isEditingPriority ? (
                <TouchableOpacity
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isBusy }}
                  style={styles.propertyRow}
                  accessibilityLabel="Editar prioridade"
                  activeOpacity={0.7}
                  onPress={() => {
                    closeInlineEditor();
                    setActiveField('priority');
                  }}
                >
                  <Ionicons
                    name={priority ? 'flag' : 'flag-outline'}
                    style={styles.propertyIcon}
                    size={20}
                    color={getPriorityColor(priority, priorityOptions, colors)}
                  />

                  <View style={styles.propertyContent}>
                    <Text style={styles.propertyLabel}>Prioridade</Text>
                    <Text
                      style={[
                        styles.propertyText,
                        { color: getPriorityColor(priority, priorityOptions, colors) },
                      ]}
                    >
                      {getPriorityLabel(priority, priorityOptions)}
                    </Text>
                  </View>
                </TouchableOpacity>
              ) : (
                <View style={[styles.bar, styles.selectorBar]}>
                  {priorityOptions.map((item) => {
                    const selected = item.id === priority;
                    return segment({
                      key: item.id ?? 'none',
                      label: selected ? item.label : '',
                      accessibilityLabel: item.label,
                      icon: item.icon,
                      iconSize: 20,
                      iconColor: item.color,
                      textColor: item.color,
                      selected,
                      grow: selected,
                      onPress: () => {
                        setPriority(item.id);
                        setActiveField(null);
                      },
                    });
                  })}
                </View>
              )}

              {/* NOTES */}

              {activeField !== 'notes' ? (
                <TouchableOpacity
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Editar notas"
                  accessibilityState={{ disabled: isBusy }}
                  style={styles.propertyRow}
                  activeOpacity={0.7}
                  onPress={() => openInlineEditor('notes')}
                >
                  <Ionicons
                    name="document-text-outline"
                    size={20}
                    color={colors.textMuted}
                    style={styles.propertyIcon}
                  />
                  <View style={styles.propertyContent}>
                    <Text style={styles.propertyLabel}>Notas</Text>
                    <Text style={[styles.propertyText, !notes && styles.neutralText]}>
                      {notes || 'Adicionar notas…'}
                    </Text>
                  </View>
                </TouchableOpacity>
              ) : (
                <View style={styles.propertyRow}>
                  <Ionicons
                    name="document-text-outline"
                    size={20}
                    color={colors.textMuted}
                    style={styles.propertyIcon}
                  />
                  <View style={styles.propertyContent}>
                    <Text style={styles.propertyLabel}>Notas</Text>
                    <TextInput
                      editable={!isBusy}
                      accessibilityLabel="Notas"
                      style={styles.notesInput}
                      value={notes}
                      onBlur={() => setActiveField((field) => (field === 'notes' ? null : field))}
                      onChangeText={setNotes}
                      multiline
                      autoFocus
                      placeholder="Adicionar notas..."
                      placeholderTextColor={colors.textFaint}
                      textAlignVertical="top"
                    />
                  </View>
                </View>
              )}
              {/* EXECUÇÃO — apresentação uniforme e independente do horário planeado */}
              {isEdit && (
                <View style={styles.trackingSection}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Abrir histórico de sessões"
                    accessibilityState={{ disabled: !onOpenSessionHistory }}
                    disabled={!onOpenSessionHistory}
                    onPress={onOpenSessionHistory}
                    activeOpacity={0.7}
                    style={styles.trackingRow}
                  >
                    <Ionicons name="time-outline" size={20} color={colors.textMuted} />
                    <View style={styles.trackingContent}>
                      <Text style={styles.trackingPrimary}>
                        Tempo registado: {formatTrackingMinutes(displayedTrackedMinutes)}
                      </Text>
                      {status === 'completed' && (
                        <Text style={styles.trackingSecondary}>
                          {getTrackingComparisonLabel(displayedTrackedMinutes, duration)}
                        </Text>
                      )}
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
            <View
              style={[
                styles.footer,
                { paddingBottom: 24 + (keyboardHeight > 0 ? 0 : insets.bottom) },
              ]}
            >
              <TouchableOpacity
                style={[buttonStyles.floatingButton, styles.sheetActionButton]}
                disabled={!canSave || isBusy}
                onPress={() => handleSave()}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSave || isBusy, busy: isSaving }}
                accessibilityLabel="Guardar tarefa"
              >
                <Ionicons
                  name={isSaving ? 'hourglass-outline' : 'arrow-up'}
                  size={22}
                  color={colors.text}
                />
              </TouchableOpacity>
            </View>
            {(menuOpen || confirmingDelete) && (
              <>
                <Pressable
                  style={styles.menuDismiss}
                  accessibilityRole="button"
                  accessibilityLabel="Fechar menu"
                  onPress={() => setPanel(null)}
                />
                <View style={[styles.menu, { top: menuTop }]}>
                  {confirmingDelete ? (
                    <View style={styles.confirm}>
                      <Text style={styles.confirmText}>Apagar esta tarefa?</Text>
                      <View style={styles.confirmActions}>
                        <TouchableOpacity
                          disabled={isBusy}
                          accessibilityRole="button"
                          accessibilityState={{ disabled: isBusy }}
                          accessibilityLabel="Cancelar"
                          style={styles.confirmButton}
                          activeOpacity={0.7}
                          onPress={() => setPanel(null)}
                        >
                          <Text style={styles.menuItemText}>Cancelar</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          disabled={isBusy}
                          accessibilityRole="button"
                          accessibilityState={{ disabled: isBusy, busy: isDeleting }}
                          accessibilityLabel="Confirmar apagar tarefa"
                          style={styles.confirmButton}
                          activeOpacity={0.7}
                          onPress={() => {
                            setPanel(null);
                            void handleDelete();
                          }}
                        >
                          <Text style={[styles.menuItemText, styles.dangerText]}>Apagar</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    menuItems.map((item) => (
                      <TouchableOpacity
                        key={item.label}
                        disabled={isBusy}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: isBusy }}
                        accessibilityLabel={item.label}
                        style={styles.menuItem}
                        activeOpacity={0.7}
                        onPress={item.onPress}
                      >
                        <Ionicons name={item.icon} size={19} color={item.danger ? colors.danger : colors.textSecondary} />
                        <Text style={[styles.menuItemText, item.danger && styles.dangerText]}>{item.label}</Text>
                      </TouchableOpacity>
                    ))
                  )}
                </View>
              </>
            )}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
  if (embedded) return visible ? content : null;
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={dismissDetails}
      statusBarTranslucent
    >
      {content}
    </Modal>
  );
}

/* -------------------------------------------------------
   STYLES
------------------------------------------------------- */

const createStyles = (colors, isDark) => {
  const sheetStyles = createTaskSheetStyles(colors);
  return StyleSheet.create({
    overlay: sheetStyles.overlay,

    backdrop: sheetStyles.backdrop,

    keyboardContainer: { flex: 1, minHeight: 0 },

    sheet: { ...sheetStyles.surface, position: 'absolute', left: 0, right: 0, maxHeight: '100%' },

    topBar: sheetStyles.topBar,

    dragZone: sheetStyles.dragZone,

    handle: sheetStyles.handle,

    sheetActionButton: sheetStyles.actionButton,

    footer: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      paddingHorizontal: 24,
      paddingTop: 12,
      flexShrink: 0,
    },

    scroll: {
      flex: 1,
      flexShrink: 1,
      minHeight: 0,
    },

    scrollContent: {
      ...sheetStyles.content,

      paddingTop: 2,

      paddingBottom: 12,
    },

    propertyRow: {
      minHeight: 60,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 6,
    },
    propertyIcon: { width: 24, alignItems: 'center', textAlign: 'center' },
    propertyContent: { flex: 1, minWidth: 0 },
    propertyLabel: { fontSize: 11, lineHeight: 16, color: colors.textMuted },
    propertyText: { fontSize: 14, lineHeight: 21, fontWeight: '600', color: colors.text },
    neutralText: { color: colors.textMuted, fontWeight: '400' },
    propertyTouch: { minHeight: 44, justifyContent: 'center' },
    stickyTitle: { paddingHorizontal: 18 },
    scheduleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    scheduleItem: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },

    /* TITLE */

    titleRow: {
      flexDirection: 'row',

      alignItems: 'center',

      gap: 10,
    },

    titleCategoryIcon: {
      flexShrink: 0,
    },

    menuHeaderButton: {
      width: 44,
      height: 44,
      flexShrink: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },

    titleInput: {
      height: 42,

      borderRadius: 8,

      backgroundColor: colors.surfaceSoft,

      paddingHorizontal: 11,

      fontSize: 15,

      fontWeight: '500',

      color: colors.text,
    },

    editTitleTouch: {
      flex: 1,

      minHeight: 48,

      justifyContent: 'center',

      paddingVertical: 3,
    },

    editTitle: {
      fontSize: 24,

      lineHeight: 30,

      fontWeight: '700',

      color: colors.text,
    },

    editTitleInput: {
      flex: 1,

      minWidth: 0,

      fontSize: 20,

      fontWeight: '700',

      color: colors.text,
    },

    /* SCHEDULE */

    scheduleArea: {
      marginTop: 11,

      minHeight: 36,

      justifyContent: 'center',
    },

    inlineDateText: {
      fontSize: 16,

      lineHeight: 20,

      fontWeight: '700',

      color: colors.selection,
    },

    inlineTimeText: {
      fontSize: 16,
      lineHeight: 20,
      fontWeight: '600',
      color: colors.text,
    },
    activeInlineTimeText: {
      color: colors.selectionText,
    },
    activeTimeTouch: {
      backgroundColor: colors.selectionSoft,
      borderRadius: 8,
      paddingHorizontal: 8,
    },

    inlineDurationText: {
      fontSize: 15,

      lineHeight: 20,

      fontWeight: '700',

      color: colors.selectionText,
    },

    inlineTimeEditor: {
      flexDirection: 'row',

      alignItems: 'center',

      gap: 5,
    },

    inlineTimeInput: {
      width: 54,

      minHeight: 44,

      paddingHorizontal: 4,

      paddingVertical: 4,

      textAlign: 'center',

      fontSize: 14,

      fontWeight: '600',

      color: colors.text,
    },

    inlineArrow: {
      fontSize: 14,

      color: colors.textMuted,
    },

    editorArea: {
      paddingVertical: 8,
      gap: 8,
    },

    customDuration: {
      alignSelf: 'flex-end',
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: isDark ? colors.taskSheet.chipBackground : colors.surfaceMuted,
    },

    customDurationInput: {
      minWidth: 44,
      minHeight: 44,
      padding: 0,
      textAlign: 'center',
      fontSize: 16,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
      color: colors.text,
    },

    customDurationUnit: {
      fontSize: 14,
      color: colors.textSecondary,
    },

    /* SEGMENTED BAR — the single button language of the sheet */

    ...createSegmentStyles(colors, isDark),

    actionsBar: {
      marginTop: 10,
      marginBottom: 6,
    },

    selectorBar: {
      marginVertical: 6,
    },

    statusRow: {
      minHeight: 48,
      marginTop: 6,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },

    statusText: {
      flex: 1,
      fontSize: 15,
      fontWeight: '600',
      color: colors.textSecondary,
    },

    reopenButton: {
      minHeight: 44,
      paddingHorizontal: 4,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },

    reopenText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.selectionText,
    },

    /* HEADER MENU — rare and destructive actions */

    menuDismiss: { ...StyleSheet.absoluteFillObject },

    menu: {
      position: 'absolute',
      right: 18,
      minWidth: 210,
      paddingVertical: 4,
      borderRadius: 16,
      backgroundColor: colors.taskSheet.chipBackground,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.taskSheet.chipBorder,
      ...(!isDark && {
        shadowColor: colors.floatingButton.shadow,
        shadowOpacity: 0.1,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 4,
      }),
    },

    menuItem: {
      minHeight: 48,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },

    menuItemText: {
      fontSize: 15,
      fontWeight: '500',
      color: colors.text,
    },

    dangerText: { color: colors.danger, fontWeight: '600' },

    confirm: { paddingHorizontal: 14, paddingTop: 10 },

    confirmText: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.text,
    },

    confirmActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 4,
    },

    confirmButton: {
      minHeight: 44,
      minWidth: 44,
      paddingHorizontal: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },

    /* NOTES */

    notesInput: {
      minHeight: 68,

      maxHeight: 120,

      borderRadius: 10,

      backgroundColor: colors.surfaceSoft,

      paddingHorizontal: 11,

      paddingVertical: 9,

      fontSize: 14,

      color: colors.text,
    },

    trackingSection: {
      alignSelf: 'stretch',
      marginTop: 14,
      paddingTop: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSoft,
    },

    trackingRow: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },

    trackingContent: {
      flex: 1,
      paddingVertical: 8,
    },

    trackingPrimary: {
      flex: 1,
      color: colors.text,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '600',
    },

    trackingSecondary: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 19,
      marginTop: 3,
    },

  });
};
