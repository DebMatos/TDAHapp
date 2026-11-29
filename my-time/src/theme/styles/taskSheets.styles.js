import { StyleSheet } from 'react-native';

export const TASK_DETAILS_HEIGHT_RATIO = 0.78;

// Shared presentation only. Each sheet keeps its own height and gesture logic.
export const createTaskSheetStyles = (colors) => StyleSheet.create({
  overlay: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.taskSheet.backdrop },
  surface: {
    backgroundColor: colors.taskSheet.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
  },
  content: { paddingHorizontal: 18 },
  topBar: { height: 44, position: 'relative', justifyContent: 'center' },
  dragZone: { height: 38, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 42, height: 4, borderRadius: 2, backgroundColor: colors.taskCardMuted },
  button: { height: 44, alignItems: 'center', justifyContent: 'center' },
  pickerPanel: {
    paddingVertical: 8,
  },
  actionButton: {
    position: 'relative',
    right: 0,
    bottom: 0,
    zIndex: 0,
    width: 44,
    height: 44,
    borderRadius: 22,
    elevation: 0,
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    alignItems: 'center',
    justifyContent: 'center',
  },


  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: colors.taskSheet.chipBackground,
    borderColor: colors.taskSheet.chipBorder,
  },
  chipSelected: {
    backgroundColor: colors.selectionSoft || colors.surfaceSoft,
    borderColor: colors.now,            // Anel amarelado/dourado idêntico ao mascote/toggle
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  chipTextSelected: {
    fontWeight: '600',
    color: colors.selectionText || colors.text,
  },

  submitButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
        position: 'absolute', right: 16, bottom: 20, zIndex: 0,

    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  submitButtonDisabled: {
    backgroundColor: colors.surfaceMuted, // Fundo subtil desativado
    borderColor: 'transparent',
    elevation: 0,
  },

});

// One segmented-bar language for choices and actions inside task sheets: a single soft
// surface without per-button outlines, where only the selected/primary segment is lifted.
export const createSegmentStyles = (colors, isDark) => StyleSheet.create({
  bar: {
    minHeight: 48,
    padding: 4,
    gap: 2,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? colors.taskSheet.chipBackground : colors.surfaceMuted,
  },

  segment: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    paddingHorizontal: 6,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },

  segmentGrow: { flex: 2 },

  segmentCompact: { flex: 0, width: 40 },

  segmentSelected: {
    backgroundColor: isDark ? colors.surfaceMuted : colors.taskSheet.surface,
    ...(!isDark && {
      shadowColor: colors.floatingButton.shadow,
      shadowOpacity: 0.08,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    }),
  },

  segmentDisabled: { opacity: 0.5 },

  segmentText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },

  segmentTextSelected: {
    fontWeight: '700',
    color: colors.selectionText,
  },

  // Vertical variant of the bar, for longer choices such as non-favorite categories.
  list: {
    marginTop: 6,
    padding: 4,
    gap: 2,
    borderRadius: 16,
    backgroundColor: isDark ? colors.taskSheet.chipBackground : colors.surfaceMuted,
  },

  listItem: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  listItemText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
});
