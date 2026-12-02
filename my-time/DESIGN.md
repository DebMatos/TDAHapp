# TDAHapp design context

## Overview

Preserve the existing quiet timeline and task sheets. Product copy is Portuguese,
using “tarefa”, “guardar” and “apagar”. Task feedback must preserve offline work
and distinguish a failed local write from a pending remote operation.

## Colors

`src/theme/colors.js` is the canonical runtime source. Use its surface, text,
textSecondary and selectionText roles for task feedback; do not change the palette
for error handling. Errors must be explained in text, not color alone.

Functional colors are independent from category colors: `priority.low/medium/high`
identify priority, `saveAction` identifies unsaved editable work, and
`selectionIndicator` identifies the selected appearance option. Their values distinguish category identity from action and selection. They must not reference category
objects, even when their current hex values coincide. Category colors and surfaces
remain responsible for task identity; `now` remains responsible for current time.

Light text and controls use stronger contrast: action/save use blue-petrol
`#276E7A`; filled selection uses green `#66734F`; selection text/indicators
use `#596642`; muted text and placeholders use `#756B64`. Dark action/save use
`#79BCC8`, with selection indicators using `#B9C69B`. Yellow is reserved for
current time, not selected appearance preferences. Priority has its own
muted red/ochre/green palette. Category accents and surfaces follow each category's
stored palette color (see the category palette below); timeline segments remain unchanged. No new border, shadow or glow is introduced.

The light application canvas uses warm stone `#EAE7E1`, with primary surfaces
at `#F5F2ED`. The active tracking panel uses that warm surface with the existing
`now` gold as its subtle outline and a low, diffuse shadow derived from the bee
floating button; its Android elevation is lower than the bee button. The dark
panel retains its existing surface, neutral border, and shadowless presentation.
The panel stays low and quiet: 7 px vertical padding, a 15 px bold title and a 13 px
meta line. Tracking controls are two 38 px circles with 4 px hit slop (46 px targets):
stop is a 1 px `danger` ring over a 16% `danger` tint with a small `danger` square, and
pause/play is a solid `now` fill with an `onNow` glyph. Geometry and behavior are
identical in both themes.

A 3 px bar along the panel's top edge shows the estimate still left: it starts full and
shrinks as recorded time grows, clipped by the panel's rounded corners. The fill uses
`now` while running and `textMuted` while paused, over a `borderSoft` track. Once the
estimate is used up the bar simply stays empty, with no warning color. Tasks without an
estimate show no bar. It is exposed as a progress bar with its remaining percentage.

The native splash follows the device theme before JavaScript starts: light mode
uses the warm-stone canvas with the bee, while dark mode uses the dark canvas
with the firefly. Both variants retain the same centered scale and geometry.

The active tracking panel shows the title in bold and, below it, a timestamp-derived
`MM:SS` chronometer followed by “• previsto 1h 30m” (or “45 min”, “2h”), keeping total
minutes beyond one hour. It recalculates from stored session boundaries and
the current instant on every tick; pausing therefore freezes at the persisted end
timestamp and resuming adds the new live interval. Historical totals and planned
durations retain their minute-only presentation and rounded calculation.

## Typography

Retain the application’s platform font and existing task-sheet hierarchy.

## Layout

Day periods have one definition (`domain/dayPeriods.js`): Início do dia 07–09, Manhã
09–12, Almoço 12–14, Tarde 14–18, Noite 18–23 and Descanso 23–07, each with an icon and
the color index used by `timelineSegments` (rail bands) and `timeOfDay` (hour dots and
icon). The timeline day still starts at 07:00.

“Períodos do dia” (drawer, under DEFINIÇÕES after Categorias) edits them. There are always
six periods; icon and color belong to the position. Each row is borderless: the icon in
its `timeOfDay` color, the name as a borderless 15 px field (max 20 characters, empty
restores the default name, saved on end of editing) and the “HH:MM–HH:MM” range at its
end. The first period always starts at 07:00 and its range is muted and not pressable.
Tapping another range expands the shared inline time picker below the row (“Começa às”),
like session editing but without the mascot “hora atual” shortcut, since the current
time means nothing for a period boundary; a valid start saves immediately and moves the previous period's
end with it. Starts must follow the day order and keep each period at least 30 minutes;
otherwise one short `danger` line explains why and nothing is saved. A quiet “Repor
predefinição” appears only when something differs from the default. Periods are stored
only on this device (like the theme) and invalid stored data falls back to the default. The header no longer counts tasks — a
count shows what is missing. On today it shows a countdown of the current period only,
between the month and sync: the period icon in its `timeOfDay` color, “Tarde · restam
2h15” (name 13 px `textSecondary`, remaining time `textMuted` in tabular figures) and a
3 px bar under the text filled in the period's band color by the share of the period
already passed. It updates every minute; at night it counts down “Descanso” to 07:00.
On a past day it is replaced by a quiet “Resumo” shortcut; on a future day it is
absent. Its accessible label reads “Tarde, até às 18:00. Restam 2h15”. Remaining time is always “Restam …”, never
“Faltam …”: it is the difference from the plan, not something missing.

`TaskSyncStatus` owns one fixed-size synchronization icon between “Agora” and
its header menu, plus a simple contextual overlay with a summary and navigation
to the dedicated synchronization screen. It reserves no region
below the header and never moves the timeline when status changes. The panel
closes through its close action, outside press or platform back/Escape. Header
text may truncate on narrow screens, while actions retain fixed hit regions.

`SyncStatusScreen` owns the detailed synchronization view. A centered cloud state
summarizes whether everything is confirmed; one stable card separates connection,
local queue, server upload and remote verification. Text and icons carry every
state, with theme tokens providing supporting color. Retry lives only on this
screen, remains disabled offline or while busy, and keeps its dimensions stable.
The screen is reachable from both the summary overlay and the navigation drawer.

The navigation drawer separates where people go from what they configure, without a
submenu. The main destinations besides the timeline come first — Agenda, Planear amanhã
and O meu tempo (22 px icon in `text`, 16 px bold label). A muted “DEFINIÇÕES” caption groups Categorias,
Notificações and the Tema row with its switch (20 px `textMuted` icons, 15 px medium
labels). Sync is a status, not a destination: the footer shows one quiet line with the
current sync icon and label (“Tudo sincronizado”, “2 alterações por enviar”, “Sem
Internet”…) in `textMuted` that opens the sync screen, turning `danger` and bold only
in the error state, above “Terminar sessão”.

In development builds, the synchronization screen shows an expandable diagnostic
history below the retry action. It keeps up to 40 entries in memory and retains
in-progress attempts as newer events arrive. Details show operation identifiers,
field names, timings, protocol results and state transitions. Task content and
session credentials are excluded.

Offline takes priority over activity, then errors, then confirmed synchronization.
Checking and queued work use neutral, non-rotating icons. Active synchronization
uses one two-second turn and respects reduced-motion preferences. Remote errors
remain available in the icon and the synchronization screen, including offline.
Colors come from `src/theme/colors.js`.

## Components

User category colors come from one muted, earthy palette in `config/categories.js`:
Terracota, Coral, Rosa velho, Ameixa, Caramelo, Mostarda, Pedra, Oliva, Verde, Musgo,
Petróleo, Azul, Índigo and Lavanda. New tones stay in the same family (moderate
saturation, mid lightness) and every tone reaches at least 3:1 against the light
`surface`. Categories store the light value; the dark theme always draws its lighter
partner from the same table. The stored color is the only source of a category's
appearance — system categories included, whose defaults are palette tones — so changing
it updates the glyph in the category list, the task forms and the timeline cards at
once. Card surfaces are derived from that color as an opaque mix, never alpha, so the timeline grid never shows through (10% over white in light, 16% over the surface in dark); the
`colors.categories` tokens remain only as the inbox fallback.

Category management uses one scrollable screen on the `background` canvas, under the
same centered 18 px header as Notificações (`surface`, 1 px `borderSoft` edge), with a
44 px “+” at its end to create. Sections are “Favoritas” with an n/5 counter and a
one-line hint (“Aparecem primeiro ao criar tarefas. As outras ficam em “…”.”), then
“Outras”, then a closed “Arquivadas (n)” disclosure. Rows are borderless 52 px `surface`
rows: a star toggle, the category glyph in its color with its name, and — for favorites —
a reorder handle. The star saves immediately; it is filled in `selectionIndicator` for
favorites and outlined in `textMuted` otherwise, never yellow. With five favorites the
empty stars are disabled and the hint says to remove one first. Favorites reorder by
dragging the handle (native drag list); screen readers get move-up/move-down
accessibility actions on the handle instead of visible buttons. Archived rows are muted
and end with a direct “Restaurar” text action. Success has no message — the list itself
changes; only failures show an inline `danger` line.

Tapping a row (or “+”) opens `CategorySheet`, which uses the task-sheet language: shared
surface, handle (drag down to close), a plain 20 px bold name field preceded by the
chosen glyph in the chosen color, a palette of fourteen 32 px swatches in 44 px rings —
two even rows of seven, warm tones then cool tones (the selected ring in `text`; each
color has a spoken name, never a hex value), and the 24
glyphs in one soft grid where the selected glyph is lifted and drawn in the chosen
color. There is no icon search. The footer holds a neutral “Arquivar” (or “Restaurar”)
text action on the left — archiving is reversible, so it never uses `danger` — and the
shared 44 px ↑ submit on the right, disabled without a name. The same geometry and
hierarchy are retained across themes.

Agenda is the compact, gap-free companion to the 24-hour timeline. It shares the
timeline's `surface` canvas and the centered 18 px header with a 1 px `borderSoft`
bottom edge; the Próximas | Por data tabs use the shared segmented bar
(`createSegmentStyles`), with only the selected tab lifted. It opens on
“Próximas”, groups pending current/future work by the same 07:00–07:00 timeline day,
and uses one minute clock for every contextual indicator. “Por data” reuses the
authored inline calendar, includes completed and abandoned tasks, and offers a quiet
route back to the selected timeline day. Cards are about 60 px, without shadows,
borders or icon bubbles: the bare category icon, then two lines — the title and
“09:00–10:00 · 1h” — over the category surface; the category is not repeated as text.
Completed and abandoned states retain the timeline's neutral presentation. The
distance indicator sits at the end of the schedule line and follows the timeline:
the task in progress shows a small `now` dot, the hourglass and “Restam …” in
selectionText; the nearest future task shows “Daqui a …” in selectionText; others
stay muted. There are no side bars or filled pills. Quiet indicators appear only in
today's section, because later sections already name their day; the current and the
next task always keep theirs. Empty
states use the theme mascot with neutral copy and never imply inactivity or failure.

The Notificações screen (drawer item “Notificações”) asks one question at a time to
keep cognitive load low. It shares the timeline's `surface` canvas, with a centered
18 px title between fixed 44 px header actions and a 1 px `borderSoft` bottom edge; back
returns to the previous screen. It has no cards, icon bubbles or section labels. An
operating-system authorization problem applies to every reminder, so it sits first as
one short line with a neutral alert icon and its own inline recovery action.

Two parallel blocks follow, separated by a 1 px `borderSoft` hairline, each a switch row
whose question appears only while it is on:
“Avisar antes das tarefas” → “Quanto tempo antes?” and “Avisar para planear amanhã” →
“A que horas?”. Questions are muted 13 px captions and every choice uses the shared
segmented bar (`createSegmentStyles`, selected option lifted), never radio lists: 5 min
| 15 min | 30 min | 1 h | Outro (spoken in full, “15 minutos”) and 20:00 | 21:00 | 22:00
| 23:00. A choice saves on a single tap. “Outro” saves nothing by itself and reveals a
72 px numeric field on the soft surface beside a Minutos | Horas | Dias bar; a saved
non-preset lead opens it directly and a valid custom edit saves on completion. The
evening block ends with one muted line, “Só avisa quando há sugestões.”, because the
reminder is skipped on days without suggestions. Switches use `selection` on the active
thumb and `selectionSoft` on the track.

Authentication uses one quiet, centered surface in both themes. The current theme's
mascot sits beside the My Time wordmark and the line “O teu dia, ao teu ritmo.” above
the form. Login, account creation, recovery request and new-password states reuse the
same 22 px surface, visible field labels, 12 px inputs and 14 px primary action. The
surface uses the existing canvas, surface, border, text and action tokens without
shadow, glow or authentication-only colors. Functional feedback remains inline and
uses text as well as semantic color.

`TaskBanner` owns floating local task feedback without taking layout space. The
host passes through touches outside the banner. Local errors appear immediately
and remain until dismissed or a new local attempt starts.

Keep the task form open on local failure; close only after successful persistence.
Do not display raw server errors or task identifiers to users.

`src/data/taskSyncStatus.js` owns transient synchronization feedback. A failed send
must retain pending operations; a failed pull must retain local tasks. Retry must
not create another task. An empty status message makes no claim that all devices
or remote versions are reconciled.

Failed queue operations retain safe error categories, recognised protocol codes,
failed-attempt counts and timestamps. Unknown errors stay pending. Known data
rejections are labelled blocked but remain in FIFO order; retries are still
allowed and never silently discard or skip work. Correcting the displayed task
alone does not replace an earlier rejected operation. No queue-resolution UI is
provided yet.

Task synchronization starts only after both network reachability and an authenticated
session are confirmed. Pending work resumes on reconnection, on return to the
foreground, or after receipt of a valid access token. Authentication events track
account identity. The sync transport resolves the SDK token once per remote query,
with 8 seconds per refresh HTTP attempt, 45 seconds to obtain a token, and a
separate 15-second data deadline. Send and read failures retry independently at 5,
15, 30, then 60 seconds (remaining at 60 seconds), with the delay reset after a
successful operation. Duplicate online events respect the current delay. Validation
and conflict errors keep the first operation for the affected task available for review.
Unsent changes for the same task are compacted on local save and become eligible
after ten seconds of inactivity, capped at 30 seconds from the first edit. Other
tasks retain their own deadlines. A started request retains its payload. Failed
or cancelled attempts preserve pending operations and local task edits.
Local task and execution-session state is namespaced by authenticated user ID.
Changing accounts remounts navigation and invalidates queued work from the old
account. Ownerless legacy storage is deleted instead of being claimed by a user.

Task forms use the same pressed opacity (0.7), accessible labels for icon actions
and fields, and explicit disabled/busy semantics. Small form controls use at least
44-pixel action regions where their layout owns the target. Editing controls are
disabled while saving or deleting so later edits cannot be silently discarded.
The existing modal dismissal and drag gestures are unchanged. Failed writes leave
the draft open; error banners remain owned by the parent. Delete has its own busy
state and cannot run alongside save. Delete is confirmed once inside the header
menu (“Apagar esta tarefa?” with Cancelar/Apagar); no other confirmation or
navigation is added.

Task cards keep their category accent in every status and zoom variant. Completed
and abandoned cards retain neutral surfaces and their existing text/status marks.
Card dimensions and gesture thresholds remain unchanged; tiny cards do not receive
overlapping enlarged hit regions. Screen-reader labels include category, status,
time and duration even when visual text is hidden. Android status-bar icons follow
the resolved app theme through the existing `expo-status-bar` dependency; no native
navigation-bar styling or system-theme configuration is changed in this step.

Only today's current pending task and closest future pending task show contextual
countdowns, and both may appear simultaneously. The current task uses its planned
end, reads “X min” or “Xh Y min”, and includes a static 14 px `hourglass-outline`
icon. The next task always uses its planned start and reads “daqui a X min” or
“daqui a Xh Y min”, without an icon. Both indicators use the shared
`selectionText` theme color, matching typography, and no background,
border or pill geometry. They remain right-aligned immediately before the checkbox;
the task title truncates instead of overlapping either element. Cards too short to
render legible text retain the countdown in their accessible name. All other cards
use the same card structure. A compact card omits secondary metadata. The current
time line has an opaque base behind the cards and a 12% tint above them, with
the mascot and dot on the upper layer at full opacity.
Values update on minute boundaries and never depend on recorded
execution time or change task/tracking state.
Dragging a task keeps minute-level precision. A horizontal target line and a compact
`HH:MM` label preview the exact saved start time, with the label centered on the
1 px guide just left of the time rail. The guide uses selection at 40% and the
label uses selectionSoft with selectionText. Full and
half hours attract within a fixed visual distance at every zoom level; a wider
release distance prevents oscillation. Task Details remains the
non-drag path for precise time changes.

Task sheets share presentation through `theme/styles/taskSheets.styles.js`:
surface, backdrop, top corners (22 px), handle (42 × 4), content inset (18 px), and
44-pixel buttons.
Their scoped `colors.taskSheet` tokens keep the dark backdrop black at 48%,
sheet surface `#302E2B`, and chip surfaces `#252421` with a 1 px `#34322F` outline
for floating menus. Picker surfaces and backdrops use the same sheet tokens. Text fields have no borders. The circular Quick
Create action retains its existing ring and geometry, uses an upward arrow,
and has no elevation or shadow. The Home bee button keeps its existing style.
Both sheets use the shared `actionButton` presentation with a yellow ring in
light and dark themes. Details places its save action outside the form scroll,
in a fixed right-aligned footer with 24 px horizontal padding. It uses the same
44-pixel button and upward arrow as Quick Create, respects the bottom safe area
when the keyboard is closed, adds 24 px of bottom spacing, and retains its validation and busy states.
A KeyboardAvoidingView owns keyboard avoidance in standalone and embedded Details;
the sheet does not add a second keyboard offset. Its fixed title starts editing
with focus in create mode; edit mode starts with the readable title. The existing
title focus effect is the sole owner of programmatic focus, including embedded
create details.
Quick Create has no bee image or ellipsis action. Its handle
alone captures touch immediately: the active handle widens and uses selection
text color. Up grows the sheet with the finger, then animates to Details height;
down closes, and short/cancelled drags spring back. The responder remains stable
across draft and active-state renders. Tapping the labelled handle provides an
accessible expansion alternative. Quick Create's submit is a fixed 44-pixel upward
arrow on its own right-aligned row below the line and any open editor, like the
Details footer. It is always visible and keeps its accessible create label; without a
title it stays in place, disabled at 60% opacity with a `textFaint` glyph. Expansion reuses the Quick Create native modal
with embedded Details instead of cross-fading two windows. Direct task editing
keeps its existing standalone modal and gestures. Embedded create details does
not automatically reopen the keyboard after the drag. Fields and line items
do not own the sheet gesture. Details keeps its existing expansion/close behavior.

Quick Create is a capture-first mini Details: a plain 20 px title field without a box,
and no description field (notes live in Details). Below it, the same plain schedule
line as Details — date in `selection`, start time, duration, then the category glyph as
a 44 px icon item — fits on one line without wrapping or scrolling. Priority is not part
of Quick Create (new tasks start without one) and is set in Details. An open item gets a `selectionSoft` background and `selectionText`. Tapping an
item opens its editor directly below the line, one at a time, inside the sheet and
without stacked picker modals: the inline calendar, the inline time picker, and the
shared segmented bars for duration (15 min, 30 min, 45 min, 1 h, 2 h and “…” for the
minute field) and category. In Quick Create and Details the category bar shows the
favorites as glyphs plus a final “…” segment (hidden when there are no other active
categories); it reveals the remaining categories as a vertical list in the same soft
surface. A chosen non-favorite replaces “…” with its own lifted glyph and name. Choices dismiss the keyboard; the time picker
keeps its own inputs. Editors update the same draft later transferred to Details.
In Details, a task without priority shows an outline flag in `textMuted`; set
priorities use a filled flag in their priority color. A touch on the timeline rounds only the
initial start time to the nearest 30 minutes; the picker retains minute precision.
The initial civil date comes from the selected timeline slot, including slots after
midnight. Save and expand carry the chosen civil date and time explicitly. Expansion
preserves the raw title and never persists a task. Shared date-input helpers
interpret stored dates without UTC conversion.

Task Details keeps its title fixed and its date/time/duration in a compact
horizontal line. Only one inline editor is open at a time. Text editors close on
blur or switching fields; selectors close on selection. Notes keep multiline input.
The sheet save action owns persistence of field edits. Read rows have no added
surfaces or borders, and category and priority colors retain their semantic roles.

Every choice and action inside Task Details uses one segmented-bar language: a
48 px bar with 4 px padding and 16 px radius on `surfaceMuted` (light) or
`taskSheet.chipBackground` (dark), without per-button outlines, holding 40 px segments
with 13 px labels in `textSecondary`. Only one segment is lifted: the selected or primary
one uses `taskSheet.surface` with a very low shadow in light and `surfaceMuted` in dark,
with bold `selectionText`. Category and priority bars keep their own colors on the lifted
segment and show only icons elsewhere. Disabled segments use 50% opacity.

Edit details put the frequent decisions directly under the schedule line and its inline
editors, to keep cognitive load low. A pending task's bar reads Iniciar/Continuar — or Pausar while
its session runs — (lifted, when tracking is available), Concluir and Adiar. Pausar
closes the active session without changing the task; Concluir also finishes tracking. Concluir and each
postponement save the whole current draft in one tap; the parent closes the sheet on
success and a failure keeps the draft open. Adiar swaps the same bar in place for a back
chevron (fixed 40 px) and four equal options — +15 min, +30 min, +1 h and Amanhã — relative to the last committed
schedule (the opened task or a manual date/time edit), so nothing below moves. Quick
actions are disabled while the draft cannot be saved. There is no status selector:
completed and abandoned tasks have no action bar. Their state is a plain read row (muted
icon and `textSecondary` label, no surface) with a quiet, borderless “Reabrir” text action
in `selectionText` at its end that saves the task as pending. Create details show no quick actions or menu.

Start, end and duration all remain editable, because sometimes the end time is known and
sometimes the duration is. Duration opens a bar of presets — 15 min, 30 min, 45 min, 1 h,
2 h — and “…”, which alone reveals the minute field; a non-preset duration opens with that
field shown. Presets close the editor; the field closes on blur or submit.

Rare and destructive actions live behind a borderless 44 px `ellipsis-horizontal`
header button in edit details. Its compact menu sits below the title, aligned right,
on the Quick Create chip surface with the restrained light-theme shadow (flat in dark),
and closes on selection or outside touch. It holds Copiar tarefa, Abandonar tarefa
(pending tasks only) and Apagar tarefa in `danger`. After copying, the header glyph
briefly swaps to a checkmark.
Copying never opens a banner or toast. A long press on an empty timeline slot with
a copied task opens a compact, non-modal contextual bar aligned with the task-card
column at that slot. Cancel, Paste and New task share the existing timeline surface;
Paste alone uses a clipboard glyph and selection-colored text without a separate
background. The light theme adds the same restrained shadow language used by floating
surfaces; dark remains flat. The bar clamps to the timeline viewport and closes on
selection or outside touch without dimming or hiding the timeline.

Details date editing uses `InlineDatePicker` inside the form scroll, immediately
after the date/time/duration line and before the quick actions and category, without a second modal or native dialog. It has a Monday-first calendar,
Portuguese month/year heading, month navigation, and no past/future date limit.
Selection uses `selectionSoft`/`selectionText`, never yellow. The calendar has no
separate surface, border, height cap or internal scroll. Opening expands the sheet
to the screen's usable height; title, handle and save stay fixed, while the calendar
and other fields share the form scroll. Closing the calendar leaves the sheet expanded.
The form respects the Android bottom safe-area inset. Opening dismisses the keyboard;
the panel mounts only once the keyboard height is zero. Its entry animates only
translation, independent of the existing JS-driven sheet geometry. Form scrolling
keeps the calendar open; tapping the date again, closing, selecting a day, or opening
another editor closes it. Remounting starts at the selected month. The existing
date updater owns the postponement base and storage conversion remains unchanged.

Details start/end times use the same `InlineTimePicker`, inline after the schedule
line. It presents its existing paired numeric HH:MM inputs directly, with no scroll
wheels, alternate selection path or entry animation. Hours and minutes remain separate
inputs inside one compact, left-aligned continuous rounded `surfaceSoft` panel, without internal gaps,
outlines or dividers. Focus does not alter the panel background; only the selected
field's digits change from `text` to `selection`. Tapping an input selects
its digits for replacement; automatic focus transfer keeps the cursor after any
transferred minute prefix. A valid time closes the picker immediately. No numeric
input is placed in the header. Its compact “Agora” shortcut uses the floating mascot
language, copies the device's current hours and minutes into the shared draft, and
closes the picker through the normal valid-time path without saving the task. Quick
Create marks its time item with the open line-item treatment while this picker is open.
Formatting and validation live in `utils/time.js` and are shared with Details.
Incomplete/invalid typing stays local to the picker. Completing a valid HH:MM
automatically updates the task draft and both wheels, ends numeric editing and
dismisses the keyboard; no apply button is needed. Wheel changes use the same value and handlers.
Only one date/time/editor is active; switching start/end remounts the picker and
discards unconfirmed text. Date and time pickers enter from above (negative Y to
zero), occupy real space, and push the following fields down. Start/end/duration,
postponement and save calculations remain owned by Details.

The “Planear amanhã” screen (“Planear o dia” when the target is not tomorrow) uses the
surface canvas with the shared centered 18 px header. The date is the one large line
(“Terça-feira, 2 de dezembro”, never repeating “Amanhã”), followed by one muted status
line. Both sources are shown together so they can be combined, each as a muted 13 px
caption without hints: “Como na semana passada” (checked by default), “Como hoje” /
“Como ontem” for the previous day (unchecked by default), “Ficou por fazer hoje”
(unchecked; these tasks move, they are never also offered as copies) and “Outras no
dia” for planned tasks no suggestion matches. A section with more than one open row
shows a quiet “Marcar todas / Desmarcar todas” text action at its end. Rows are
borderless and follow the Agenda language: a checkbox in `selectionIndicator`, the bare
category glyph, the title and “HH:MM–HH:MM · dur”, adding “· tempo real” when recorded
time replaces the planned duration; unchecked rows fade the glyph and title. A title
offered by more than one list reads “Também está noutra lista.” An overlap is a neutral
`textSecondary` line (“Ao mesmo tempo que “…””), never danger red.

A copy whose category has a noteworthy tendency in the last 28 days (at least three
completed tasks with recorded time, ±20% from planned) adds one muted line, “Costuma
demorar mais (1,5×)” or “Costuma demorar menos (70%)”, unless its duration already comes
from recorded time. It is advice, never a correction: the duration is not changed.

Suggestions already in the day (matched by title) never disappear: they stay in their
section with a muted check instead of a checkbox, read “No dia · HH:MM–HH:MM · dur” and
add “Sugerido HH:MM · dur” when the day differs from the suggestion. Once every
last-week suggestion is in the day, the status line becomes “Plano aplicado. Está tudo
no dia.” (or “… Ainda podes juntar o que faltar.”) in `selectionText` with a check, not
the empty state; the mascot empty state is only for days with no suggestions and no
tasks. The footer shows the selected total (“3 selecionadas”) on the left and the ↑
save button on the right, and is hidden when nothing is left to choose; there is no
filled primary pill.

“O meu tempo” shows only what was done, never what is missing, on the surface canvas
with the shared centered 18 px header and the shared segmented bar “Dia | Semana” (the
two views are different data and stay separate). Each view has one quiet navigator
(chevrons around a muted label: “Hoje”, “Ontem”, the date, “Esta semana”, “Semana
passada”). A done task belongs to its planned timeline day, so closing it late does not
move it; only tasks without a date fall back to the day they were completed. Time is an
extra: recorded time when it exists, otherwise the planned duration marked with “~”,
because tracking is optional. In the day view a task's time counts only that day's
sessions, so time worked on other days is never counted twice; it appears on those
days as progress. The day list is grouped by category (most tasks done first, then most
time): a header row with the category glyph in its color, the name in 14 px
`textSecondary` and a muted “2 tarefas · 1h 20” total, then its tasks as title-only rows
indented under the name with the time right-aligned. Progress on a task not done that
day stays in its category, after the done ones, with “avançaste · 30 min”. The summary is a 22 px bold line (“Fizeste 5 tarefas”) with the
muted time below; the mascot appears only when nothing was done. Week category rows follow
the Agenda language — bare category glyph, title, time right-aligned in tabular figures
— and section captions are muted 13 px. The week view adds a seven-day strip under the
summary (count above a `selection` bar scaled to the best day, a 4 px `surfaceMuted`
stub on empty days, short weekday below, today in `selectionText`, future days faint
and disabled); tapping a day opens it in the day view. Below it shows one positive
highlight — the strongest of “more than last week”, “tasks on N days”, “best day” — and
the category bars; there is no negative comparison. A load failure offers “Tentar
novamente”. Besides the drawer, the timeline header's period countdown (today) or “Resumo”
(past days) is a shortcut that opens “O meu tempo” in the day view on that day.

## Do's and Don'ts

- Publish state only after persistence succeeds.
- Use accessible, labelled controls and polite status announcements.
- Never roll back local work because remote synchronization failed.
- Never clear storage or pending operations to recover from an error.

Compact time entry reads hours from the first digit: 0–2 can accept a second hour
digit; 3–9 complete a one-digit hour, padded with zero. If a second hour digit
would exceed 23, it becomes the first minute digit: 241 → 02:41. Completed hours
automatically focus minutes. Backspace in empty minutes returns to the hour prefix. Examples: 99 → 09:09, 086 → 08:06, 236 → 23:06.
Minutes must stay within 00–59. A single minute digit 0–5 waits for a second
minute digit; 6–9 applies immediately as 06–09 because no valid two-digit minute
can start with it. Two minute digits apply immediately. There is no typing timer;
keyboard submit can explicitly complete a short valid input.

Task execution uses one borderless section after the task properties, separated by
a hairline. Every edited task shows a clock row with the dynamically summed recorded
time and a chevron to the session history. Starting or continuing lives in
the quick actions row: “Iniciar” without sessions, “Continuar” with history, or
“Pausar” while active. Completed tasks omit execution actions and show only a
neutral natural-language comparison below the recorded total. The section never
repeats planned duration and uses no status color, card background or outline.

The session-history screen (“Sessões”) uses the surface canvas with the shared
centered 18 px header. The task title sits small and secondary; the recorded total is
the one large number, followed on the same line by “registado • previsto …” in muted
text, and completed tasks add the neutral comparison below. Sessions are grouped by
local civil date, labelled “Hoje”, “Ontem” or the date in a muted caption, and each
renders as a borderless 44 px row: start → end on the left, duration right-aligned,
tabular figures, no bullets, cards, per-row dividers or repeated footer total.
Session start and end timestamps
are rounded independently to the nearest minute in the shared session model; the
individual duration is their difference and the task total is the direct sum of
those durations. The same rounded endpoints drive the visible times, TaskDetails,
the active tracker, and history totals while persisted timestamps remain unchanged.
Open sessions use the current instant as their end and show “→ ● agora” with the
`now` dot; they cannot be edited and show no edit affordance. Tapping a closed session
expands it in place without a background tint or color change (its times turn bold): a
segmented Início | Fim bar picks which endpoint the single inline time picker edits,
an end before the start is announced as the next day, and the footer holds a quiet
“Apagar” text action on the left and the ↑ save button on the right. Apagar swaps the
footer for an inline “Apagar esta sessão?” confirmation with Cancelar and a danger
Apagar; tapping the row again closes without saving. Loading, empty and safe
local-read failure states stay neutral in light and dark themes.

Experimental: above the session list, a compact horizontal mini timeline shows the same
records on a shared scale — no new metrics, percentages or colors that judge the
difference. “Previsto” is the plan at the start of tracking as a 2 px dashed outline in the
category color over the faint category surface; “Registado” draws each session as its own block in one flat color, the
category color, with 6 px corners and no surface tint or accent bar. Gaps between sessions stay empty and are never labelled. The scale fits
the plan and the sessions, rounded to the hour with at least 2 h, with discreet hour
marks (every 1, 2 or 3 h) and `border` hairlines; there is one strip per day when the
plan and the sessions fall on different days. A running session ends at now with the
`now` dot and is not selectable; tapping a closed block opens that session in the list
(selected block outlined in `text`). It updates with every edit or delete and is absent
without sessions. “Previsto” is `plannedAtStart` on the task ({date, startTime,
durationMinutes}): the plan the task had when its first session started, so moving
or resizing it before tracking never counts. It is recorded once, right after that first
start (from the details action or the start notification), and later edits never change
it. Tasks whose tracking began before this field have none, so the “Previsto” row reads
“Sem registo do plano original” in faint italics instead of inventing one. It syncs
through the `planned_at_start` jsonb column (`supabase/tasks_planned_at_start.sql`);
until that column exists, sync omits it and the plan stays on the device.
