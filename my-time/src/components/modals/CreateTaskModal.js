import TaskBanner from '../TaskBanner';
import InlineDatePicker from '../InlineDatePicker';
import InlineTimePicker from '../InlineTimePicker';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  Animated,
  useWindowDimensions,
  Keyboard,
  PanResponder,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ionicons } from '@expo/vector-icons';

import { useCategories } from '../../data/CategoryContext';
import { useTheme } from '../../theme/ThemeContext';
import {
  createSegmentStyles,
  createTaskSheetStyles,
  TASK_DETAILS_HEIGHT_RATIO,
} from '../../theme/styles/taskSheets.styles';
import { formatTimeFromMinutes } from '../../utils/time';
import { TIMELINE_START_MINUTES } from '../../constants/timeline';
import {
  formatDateForInput,
  getTodayDateInput,
  isValidDateInput,
  dateInputToStorageDate,
  getDateDisplayLabel,
} from '../../utils/taskDateInput';
/* -------------------------------------------------------
   OPÇÕES
------------------------------------------------------- */
import { getFloatingButtonStyles } from '../../theme/styles/buttons.styles';

// Same presets as Task Details; any other value goes through “…”.
const DURATION_PRESETS = [15, 30, 45, 60, 120];

const formatPreset = (minutes) => (minutes === 120 ? '2 h' : minutes === 60 ? '1 h' : `${minutes} min`);

/* -------------------------------------------------------
   HELPERS
------------------------------------------------------- */

const formatDuration = (minutes) => {
  if (minutes < 60) {
    return `${minutes} min`;
  }

  if (minutes % 60 === 0) {
    return `${minutes / 60} h`;
  }

  const hours = Math.floor(minutes / 60);

  const mins = minutes % 60;

  return `${hours} h ${mins} min`;
};

/* -------------------------------------------------------
   COMPONENTE
------------------------------------------------------- */

export default function CreateTaskModal({
  visible,
  onClose,
  onSave,
  banner,
  onDismissBanner,
  onExpand,
  expandedContent = null,
  onExpandedClose,
  initialDate = null,
  initialMinutes = null,
}) {
  const { colors, isDark } = useTheme();
  const { favoriteCategories: categoryOptions, otherCategories = [], resolveCategory } = useCategories();
  const { height: windowHeight } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const buttonStyles = getFloatingButtonStyles(isDark);
  const [title, setTitle] = useState('');

  const [duration, setDuration] = useState(30);

  const [categoryId, setCategoryId] = useState('inbox');

  // One inline editor at a time: 'date' | 'time' | 'duration' | 'category'.
  // Priority is set in Details, keeping capture to a single line.
  const [activeEditor, setActiveEditor] = useState(null);

  const [customDuration, setCustomDuration] = useState('');

  const [customDurationOpen, setCustomDurationOpen] = useState(false);

  // “…” in the category bar reveals the non-favorite categories.
  const [otherCategoriesOpen, setOtherCategoriesOpen] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isHandleActive, setIsHandleActive] = useState(false);
  const isBusy = isSaving || isTransitioning;
  const [dateValue, setDateValue] = useState(getTodayDateInput);
  const [startMinutes, setStartMinutes] = useState(initialMinutes ?? TIMELINE_START_MINUTES);
  const isDateValid = isValidDateInput(dateValue);
  const isFormValid = Boolean(title.trim()) && isDateValid;
  const translateY = useRef(new Animated.Value(0)).current;
  const sheetHeight = useRef(300);
  const dragOriginHeight = useRef(300);
  const animatedHeight = useRef(new Animated.Value(0)).current;
  const gestureActions = useRef(null);
  const transitioned = useRef(false);
  const handleDragged = useRef(false);
  const activeAnimation = useRef(null);

  const stopSheetAnimation = useCallback(() => {
    const animation = activeAnimation.current;
    // Invalidate first: stop() can synchronously invoke the completion callback.
    activeAnimation.current = null;
    animation?.stop();
  }, []);

  useLayoutEffect(() => {
    if (!visible || expandedContent) stopSheetAnimation();
    return stopSheetAnimation;
  }, [visible, expandedContent, stopSheetAnimation]);

  const selectedCategory = useMemo(() => resolveCategory(categoryId), [categoryId, resolveCategory]);
  const otherSelected = !categoryOptions.some((item) => item.id === categoryId);

  /* -------------------------------------------------------
     RESET AO ABRIR
  ------------------------------------------------------- */

  useEffect(() => {
    if (!visible) {
      return;
    }

    stopSheetAnimation();
    setTitle('');
    setDuration(30);
    setCategoryId('inbox');
    setDateValue(initialDate ? formatDateForInput(initialDate) : getTodayDateInput());
    setActiveEditor(null);
    setCustomDuration('');
    setCustomDurationOpen(false);
    setStartMinutes(initialMinutes ?? TIMELINE_START_MINUTES);
    transitioned.current = false;
    handleDragged.current = false;
    setIsTransitioning(false);
    setIsHandleActive(false);
    translateY.setValue(0);
  }, [visible, initialDate, initialMinutes, translateY, stopSheetAnimation]);

  /* -------------------------------------------------------
     GUARDAR
  ------------------------------------------------------- */

  const handleSave = async () => {
    if (!title.trim() || !isDateValid || isBusy || transitioned.current) {
      return;
    }

    try {
      setIsSaving(true);

      await onSave({
        title: title.trim(),
        notes: '',
        durationMinutes: duration,
        categoryId,
        priority: null,
        date: dateInputToStorageDate(dateValue),
        startTime: formatTimeFromMinutes(startMinutes),
      });
    } catch {
      // The parent presents the local error; keep this draft open.
    } finally {
      setIsSaving(false);
    }
  };

  /* -------------------------------------------------------
     EXPANSÃO PELO HANDLE
  ------------------------------------------------------- */

  const startSheetAnimation = (animation, onComplete) => {
    stopSheetAnimation();
    activeAnimation.current = animation;
    animation.start(({ finished }) => {
      if (activeAnimation.current !== animation) return;
      activeAnimation.current = null;
      if (!finished) {
        transitioned.current = false;
        setIsTransitioning(false);
        setIsHandleActive(false);
        translateY.setValue(0);
        return;
      }
      onComplete();
    });
  };

  const dismissQuickCreate = () => {
    stopSheetAnimation();
    transitioned.current = true;
    onClose();
  };

  const resetDrag = () => {
    if (transitioned.current) return;
    // Height and transform share one Animated.View, so both stay JS-driven.
    startSheetAnimation(
      Animated.parallel([
        Animated.spring(translateY, { toValue: 0, useNativeDriver: false }),
        Animated.spring(animatedHeight, {
          toValue: dragOriginHeight.current,
          useNativeDriver: false,
        }),
      ]),
      () => setIsHandleActive(false),
    );
  };

  const handleExpand = () => {
    if (isBusy || transitioned.current || !onExpand) return;
    if (!isDateValid) {
      setActiveEditor('date');
      resetDrag();
      return;
    }
    const draft = {
      title,
      notes: '',
      date: dateInputToStorageDate(dateValue),
      startTime: formatTimeFromMinutes(startMinutes),
      durationMinutes: duration,
      categoryId,
      priority: null,
    };
    stopSheetAnimation();
    transitioned.current = true;
    setIsTransitioning(true);
    Keyboard.dismiss();
    if (!isHandleActive) animatedHeight.setValue(sheetHeight.current);
    startSheetAnimation(
      Animated.parallel([
        Animated.timing(animatedHeight, {
          toValue: windowHeight,
          duration: 200,
          useNativeDriver: false,
        }),
        Animated.timing(translateY, { toValue: 0, duration: 200, useNativeDriver: false }),
      ]),
      () => onExpand(draft),
    );
  };

  const closeFromDrag = () => {
    if (isBusy || transitioned.current) return;
    stopSheetAnimation();
    transitioned.current = true;
    setIsTransitioning(true);
    Keyboard.dismiss();
    startSheetAnimation(
      Animated.timing(translateY, {
        toValue: sheetHeight.current,
        duration: 160,
        useNativeDriver: false,
      }),
      onClose,
    );
  };

  // Keep the responder stable while renders update draft and active-handle state.
  gestureActions.current = {
    isBusy,
    expand: handleExpand,
    close: closeFromDrag,
    reset: resetDrag,
    windowHeight,
  };
  const handlePanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !gestureActions.current.isBusy && !transitioned.current,
        onStartShouldSetPanResponderCapture: () =>
          !gestureActions.current.isBusy && !transitioned.current,
        onMoveShouldSetPanResponder: () => !gestureActions.current.isBusy && !transitioned.current,
        onMoveShouldSetPanResponderCapture: () =>
          !gestureActions.current.isBusy && !transitioned.current,
        onPanResponderGrant: () => {
          stopSheetAnimation();
          handleDragged.current = true;
          dragOriginHeight.current = sheetHeight.current;
          animatedHeight.setValue(sheetHeight.current);
          setIsHandleActive(true);
          Keyboard.dismiss();
        },
        onPanResponderMove: (_, gesture) => {
          if (gesture.dy < 0) {
            animatedHeight.setValue(
              Math.min(
                gestureActions.current.windowHeight * 0.94,
                dragOriginHeight.current - gesture.dy,
              ),
            );
            translateY.setValue(0);
          } else {
            animatedHeight.setValue(dragOriginHeight.current);
            translateY.setValue(gesture.dy);
          }
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy < -45 || (Math.abs(gesture.dy) < 4 && Math.abs(gesture.dx) < 4))
            gestureActions.current.expand();
          else if (gesture.dy > 55) gestureActions.current.close();
          else gestureActions.current.reset();
        },
        onPanResponderTerminate: () => gestureActions.current.reset(),
      }),
    [animatedHeight, translateY, stopSheetAnimation],
  );

  const timeLabel = formatTimeFromMinutes(startMinutes);
  const dateLabel = isDateValid ? getDateDisplayLabel(dateValue) : 'Data inválida';
  const customSelected = customDurationOpen || !DURATION_PRESETS.includes(duration);

  const toggleEditor = (editor) => {
    // Choices need no keyboard; the time picker owns its own numeric inputs.
    if (editor !== 'time') Keyboard.dismiss();
    setCustomDurationOpen(false);
    setOtherCategoriesOpen(false);
    setActiveEditor((current) => (current === editor ? null : editor));
  };

  // Plain text items, as in the Task Details schedule line.
  const lineItem = ({ editor, icon, iconColor, iconSize = 16, label, accessibilityLabel, textStyle }) => {
    const open = activeEditor === editor;
    return (
      <TouchableOpacity
        key={editor}
        disabled={isBusy}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled: isBusy, expanded: open }}
        style={[styles.lineItem, !label && styles.lineIconItem, open && styles.lineItemOpen]}
        activeOpacity={0.7}
        onPress={() => toggleEditor(editor)}
      >
        <Ionicons name={icon} size={iconSize} color={iconColor ?? (open ? colors.selectionText : colors.textMuted)} />
        {!!label && <Text style={[styles.lineText, textStyle, open && styles.lineTextOpen]}>{label}</Text>}
      </TouchableOpacity>
    );
  };

  const segment = ({ key, label, accessibilityLabel, icon, iconColor, textColor, onPress, selected = false, grow = false, iconSize = 17, expanded }) => (
    <TouchableOpacity
      key={key}
      disabled={isBusy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isBusy, selected, ...(expanded !== undefined && { expanded }) }}
      style={[styles.segment, grow && styles.segmentGrow, selected && styles.segmentSelected]}
      activeOpacity={0.7}
      onPress={onPress}
    >
      {icon && (
        <Ionicons name={icon} size={iconSize} color={iconColor ?? (selected ? colors.selectionText : colors.textSecondary)} />
      )}
      {!!label && (
        <Text numberOfLines={1} style={[styles.segmentText, selected && styles.segmentTextSelected, textColor && { color: textColor }]}>
          {label}
        </Text>
      )}
    </TouchableOpacity>
  );

  /* -------------------------------------------------------
     RENDER
  ------------------------------------------------------- */

  return (
    <>
      {/* ---------------------------------------------------
          QUICK CREATE
      --------------------------------------------------- */}

      <Modal
        visible={visible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={expandedContent ? onExpandedClose : dismissQuickCreate}
      >
        {expandedContent || (
          <KeyboardAvoidingView
            style={styles.overlay}
            behavior="padding"
            keyboardVerticalOffset={0}
          >
            {/* FUNDO */}

            <Pressable style={styles.backdrop} onPress={dismissQuickCreate} />
            <TaskBanner
              notice={visible ? banner : null}
              onDismiss={onDismissBanner}
              placement="top"
            />

            {/* SHEET */}
            <SafeAreaView style={styles.safe} edges={['bottom']}>
              <Animated.View
                testID="quick-task-sheet"
                style={[
                  styles.sheet,
                  { transform: [{ translateY }] },
                  (isHandleActive || isTransitioning) && { height: animatedHeight },
                ]}
                onLayout={(event) => {
                  sheetHeight.current = event.nativeEvent.layout.height;
                }}
              >
                <View style={styles.topBar}>
                  <View {...handlePanResponder.panHandlers} style={styles.dragZone}>
                    <Pressable
                      style={styles.expandHandle}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel="Expandir detalhes da tarefa"
                      accessibilityHint="Arrasta para cima para abrir detalhes ou para baixo para fechar"
                      accessibilityState={{ disabled: isBusy }}
                      accessibilityActions={[{ name: 'activate', label: 'Abrir detalhes' }]}
                      onAccessibilityAction={(event) => {
                        if (event.nativeEvent.actionName === 'activate') handleExpand();
                      }}
                      onPressIn={() => {
                        handleDragged.current = true;
                      }}
                    >
                      <View
                        testID="task-sheet-handle"
                        style={[styles.handle, isHandleActive && styles.handleActive]}
                      />
                    </Pressable>
                  </View>
                </View>

                <ScrollView
                  style={styles.contentScroll}
                  contentContainerStyle={styles.content}
                  keyboardShouldPersistTaps="handled"
                  nestedScrollEnabled
                >
                  {/* TÍTULO */}

                  <TextInput
                    editable={!isBusy}
                    accessibilityLabel="Título da tarefa"
                    style={styles.titleInput}
                    value={title}
                    onChangeText={setTitle}
                    placeholder="O que vais fazer?"
                    placeholderTextColor={colors.placeholder}
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={handleSave}
                  />

                  {/* LINHA: mesma leitura que os detalhes, numa só linha */}

                  <View style={styles.scheduleLine}>
                    {lineItem({
                      editor: 'date',
                      icon: 'calendar-outline',
                      label: dateLabel,
                      accessibilityLabel: `Data: ${dateLabel}`,
                      textStyle: styles.dateText,
                    })}
                    {lineItem({
                      editor: 'time',
                      icon: 'time-outline',
                      label: timeLabel,
                      accessibilityLabel: `Hora: ${timeLabel}`,
                    })}
                    {lineItem({
                      editor: 'duration',
                      icon: 'timer-outline',
                      label: formatDuration(duration),
                      accessibilityLabel: `Duração: ${formatDuration(duration)}`,
                    })}
                    {lineItem({
                      editor: 'category',
                      icon: selectedCategory.icon,
                      iconColor: selectedCategory.color,
                      iconSize: 19,
                      accessibilityLabel: `Categoria: ${selectedCategory.label}`,
                    })}
                  </View>

                  {/* EDITOR ATIVO — abre logo abaixo da linha */}

                  {activeEditor === 'date' && (
                    <View style={styles.editorArea}>
                      <InlineDatePicker
                        value={dateValue}
                        disabled={isBusy}
                        onSelect={(date) => {
                          setDateValue(date);
                          setActiveEditor(null);
                        }}
                        onClose={() => setActiveEditor(null)}
                      />
                    </View>
                  )}

                  {activeEditor === 'time' && (
                    <InlineTimePicker
                      value={timeLabel}
                      disabled={isBusy}
                      onChange={(time) => {
                        const [hours, minutes] = time.split(':').map(Number);
                        setStartMinutes(hours * 60 + minutes);
                        setActiveEditor(null);
                      }}
                    />
                  )}

                  {activeEditor === 'duration' && (
                    <View style={styles.editorArea}>
                      <View style={styles.bar}>
                        {DURATION_PRESETS.map((preset) => segment({
                          key: String(preset),
                          label: formatPreset(preset),
                          selected: !customSelected && duration === preset,
                          grow: true,
                          onPress: () => {
                            setDuration(preset);
                            setCustomDurationOpen(false);
                            setActiveEditor(null);
                          },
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
                            onChangeText={(value) => {
                              const digits = value.replace(/\D/g, '').slice(0, 4);
                              setCustomDuration(digits);
                              if (Number(digits) > 0) setDuration(Number(digits));
                            }}
                            onBlur={() => setActiveEditor((editor) => (editor === 'duration' ? null : editor))}
                            onSubmitEditing={() => setActiveEditor(null)}
                            keyboardType="number-pad"
                            returnKeyType="done"
                            maxLength={4}
                            autoFocus={customDurationOpen}
                            placeholder="45"
                            placeholderTextColor={colors.textFaint}
                          />
                          <Text style={styles.customDurationUnit}>min</Text>
                        </View>
                      )}
                    </View>
                  )}

                  {activeEditor === 'category' && (
                    <View>
                      <View style={[styles.bar, styles.editorBar]}>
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
                              setActiveEditor(null);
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
                                  setActiveEditor(null);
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

                  {/* CRIAR — linha própria, alinhado à direita como nos detalhes */}

                  <View style={styles.footer}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityState={{
                        disabled: !isFormValid || isBusy,
                        busy: isSaving,
                      }}
                      accessibilityLabel={isSaving ? 'A guardar tarefa' : 'Criar tarefa'}
                      style={[
                        buttonStyles.floatingButton,
                        styles.sheetActionButton,
                        !isFormValid && styles.submitDisabled,
                      ]}
                      disabled={!isFormValid || isBusy}
                      onPress={handleSave}
                    >
                      <Ionicons
                        name={isSaving ? 'hourglass-outline' : 'arrow-up'}
                        size={22}
                        color={isFormValid ? colors.text : colors.textFaint}
                      />
                    </TouchableOpacity>
                  </View>
                </ScrollView>
              </Animated.View>
            </SafeAreaView>
          </KeyboardAvoidingView>
        )}
      </Modal>

    </>
  );
}

/* -------------------------------------------------------
   STYLES
------------------------------------------------------- */

const createStyles = (colors, isDark) => {
  const sheetStyles = createTaskSheetStyles(colors);
  return StyleSheet.create({
    /* ---------------------------------------------------
       MODAL
    --------------------------------------------------- */

    overlay: { ...sheetStyles.overlay, justifyContent: 'flex-end' },

    backdrop: sheetStyles.backdrop,

    sheet: { ...sheetStyles.surface, maxHeight: '100%' },
    topBar: sheetStyles.topBar,
    dragZone: { ...sheetStyles.dragZone, height: 44 },
    expandHandle: {
      ...StyleSheet.absoluteFillObject,
      alignItems: 'center',
      justifyContent: 'center',
    },
    contentScroll: { flexGrow: 0, flexShrink: 1 },
    content: { ...sheetStyles.content, paddingBottom: 12 },

    handle: sheetStyles.handle,
    handleActive: { width: 54, backgroundColor: colors.selection },

    /* ---------------------------------------------------
       INPUTS
    --------------------------------------------------- */

    ...createSegmentStyles(colors, isDark),

    /* ---------------------------------------------------
       TÍTULO
    --------------------------------------------------- */

    titleInput: {
      minHeight: 48,
      paddingVertical: 6,
      fontSize: 20,
      fontWeight: '700',
      color: colors.text,
    },

    /* ---------------------------------------------------
       LINHA — data, hora, duração, categoria, prioridade
    --------------------------------------------------- */

    scheduleLine: {
      marginTop: 4,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },

    lineItem: {
      minHeight: 44,
      paddingHorizontal: 6,
      borderRadius: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },

    lineIconItem: { minWidth: 44, justifyContent: 'center' },

    lineItemOpen: { backgroundColor: colors.selectionSoft },

    lineText: { fontSize: 15, fontWeight: '600', color: colors.text },

    dateText: { fontWeight: '700', color: colors.selection },

    lineTextOpen: { color: colors.selectionText },

    sheetActionButton: sheetStyles.actionButton,

    submitDisabled: { opacity: 0.6 },

    footer: { flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 4 },

    /* ---------------------------------------------------
       EDITORES
    --------------------------------------------------- */

    editorArea: { paddingVertical: 8, gap: 8 },

    editorBar: { marginVertical: 8 },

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

    customDurationUnit: { fontSize: 14, color: colors.textSecondary },
  });
};
