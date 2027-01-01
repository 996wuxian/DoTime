import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { MiniTodoBar } from "./components/MiniTodoBar";
import { DailyReview } from "./components/DailyReview";
import { DailyPinnedTodos } from "./components/DailyPinnedTodos";
import { GlobalSearch } from "./components/GlobalSearch";
import { PlanOverview, type PlanPeriod } from "./components/PlanOverview";
import { StatisticsCenter } from "./components/StatisticsCenter";
import { DataActions } from "./components/DataActions";
import { useAutomaticBackup } from "./hooks/useAutomaticBackup";
import { RecycleBin } from "./components/RecycleBin";
import { SettingsButton } from "./components/SettingsButton";
import { StickyNoteLauncher } from "./components/StickyNoteLauncher";
import { DockTooltip } from "./components/DockTooltip";
import { useAppUpdates } from "./hooks/useAppUpdates";
import { DateNavigator } from "./components/DateNavigator";
import { CalendarPopover } from "./components/CalendarPopover";
import { TodoEditorForm } from "./components/TodoEditorForm";
import { createDefaultTodoDraft } from "./utils/todoDraft";
import type { TodoDraft } from "./components/TodoEditorForm";
import { TodoForm } from "./components/TodoForm";
import { QuickTodoForm } from "./components/QuickTodoForm";
import { TodoItem } from "./components/TodoItem";
import {
  WindowControls,
  toggleMaximizeFromTitlebar,
} from "./components/WindowControls";
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconBookmark,
  IconCalendarEvent,
  IconChartBar,
  IconCheck,
  IconCircleCheck,
  IconClipboardText,
  IconClock,
  IconClockHour4,
  IconCode,
  IconClose,
  IconDownload,
  IconListCheck,
  IconDockTop,
  IconMinimalEnter,
  IconMinimalExit,
  IconPencil,
  IconPin,
  IconPinOff,
  IconPlus,
  IconRepeat,
  IconThemeMoon,
  IconThemeSun,
  IconTrash,
} from "./components/icons";
import type { StatisticsPeriod } from "./domain/statistics";
import { getTodoTimelineItems } from "./domain/todoOrdering";
import { useTodos } from "./hooks/useTodos";
import type { DailyPinnedDayDropState } from "./hooks/useDailyPinnedDrag";
import { useTaskTemplates } from "./hooks/useTaskTemplates";
import type { Todo, TodoCategoryDivider, TodoSubtask } from "./types";
import { URGENCY_LABELS } from "./types";
import { loadAppData } from "./data/appData";
import { createAppBackup } from "./data/appBackup";
import { restoreAppBackup } from "./data/backupRestore";
import { shiftDateKey } from "./utils/calendar";
import {
  MINI_SUBTASKS_CLOSED_EVENT,
  MINI_SUBTASKS_HOVER_EVENT,
  MINI_SUBTASKS_VISIBILITY_EVENT,
  buildMiniSubtasksGroup,
} from "./utils/miniSubtasks";
import { buildPinnedTodoPayload } from "./utils/pinnedTodo";
import { loadTheme, saveTheme, toggleTheme } from "./utils/theme";
import { APP_DOWNLOAD_URL, APP_REPOSITORY_URL } from "./utils/appUpdates";
import {
  formatClockTime,
  formatDateKey,
  formatDuration,
  formatDurationCompact,
  formatDisplayDate,
} from "./utils/time";
import {
  captureCurrentMinimalWindowBounds,
  collapseMiniWindowMode,
  ensureDefaultWindowMode,
  enterMinimalWindowMode,
  enterMiniWindowMode,
  exitMinimalWindowMode,
  exitMiniWindowMode,
  loadMinimalAlwaysOnTop,
  loadMinimalModePreference,
  revealMiniWindowMode,
  saveMinimalAlwaysOnTop,
  saveMinimalModePreference,
  setMinimalWindowAlwaysOnTop,
  type WindowModeReturnTarget,
} from "./utils/windowMode";
import {
  adjustWindowOpacity,
  loadWindowOpacity,
  saveWindowOpacity,
  setWindowOpacity,
  WINDOW_OPACITY_CHANGE_EVENT,
  WINDOW_OPACITY_STORAGE_KEY,
} from "./utils/windowOpacity";
import "./App.css";
import "./styles/shell-polish.css";

const TODO_HIGHLIGHT_MS = 2000;
const TODO_DRAG_LONG_PRESS_MS = 180;
const TODO_DRAG_CANCEL_DISTANCE = 8;
// 版本号由 vite.config.ts 在构建时从 package.json 注入
const APP_VERSION = __APP_VERSION__;
const APP_DEVELOPMENT_DATE = "2026-07-24";

type ActivePinnedTodo = {
  slot: string;
  todoId: string;
};
const APP_AUTHOR = "996wuxian";

type TodoDragState = {
  pointerId: number;
  draggedId: string;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  active: boolean;
  longPressTimer: number;
};

type TodoDragPreview = {
  x: number;
  y: number;
  width: number;
  height: number;
  html: string;
};

type TodoDropTarget = {
  targetId: string;
  targetType: "todo" | "category";
  position: "before" | "after";
};

type SubtaskEditorTarget = {
  todoId: string;
  parentSubtaskId: string | null;
} & (
  | { mode: "add" }
  | { mode: "edit"; subtaskId: string }
);

type SubtaskDeleteTarget = {
  todoId: string;
  subtaskId: string;
};

type SubtaskSyncTarget = {
  todoId: string;
  subtaskId: string;
};

type BatchConfirmAction = "delete";

type CompletionUndo = {
  todoId: string;
  title: string;
};

type CategoryInsertTarget = {
  beforeTodoId: string;
  afterTodoId: string;
};

function findTodoSubtask(
  subtasks: readonly TodoSubtask[] = [],
  id: string,
): TodoSubtask | null {
  for (const subtask of subtasks) {
    if (subtask.id === id) return subtask;
    const child = findTodoSubtask(subtask.children, id);
    if (child != null) return child;
  }
  return null;
}

function getSubtaskEditorDraft(
  target: SubtaskEditorTarget | null,
  todos: readonly Todo[],
  selectedDate: string,
): TodoDraft {
  if (target == null) return createDefaultTodoDraft(selectedDate);
  const todo = todos.find((item) => item.id === target.todoId);
  if (target?.mode !== "edit") {
    const parent =
      todo == null
        ? null
        : target.parentSubtaskId == null
          ? todo
          : findTodoSubtask(todo.subtasks, target.parentSubtaskId);
    if (parent == null) return createDefaultTodoDraft(selectedDate);

    const draft = createDefaultTodoDraft(selectedDate);
    const countdownEnabled = parent.countdownEnabled;
    return {
      ...draft,
      urgency: parent.urgency,
      plannedSeconds: countdownEnabled
        ? Math.max(
            60,
            parent.plannedSeconds > 0 ? parent.plannedSeconds : draft.plannedSeconds,
          )
        : draft.plannedSeconds,
      countdownEnabled,
      countdownOnlyEnabled: false,
      recordTimeEnabled: countdownEnabled ? true : parent.recordTimeEnabled,
    };
  }

  const subtask =
    todo == null ? null : findTodoSubtask(todo.subtasks, target.subtaskId);
  if (subtask == null) return createDefaultTodoDraft(selectedDate);

  return {
    ...createDefaultTodoDraft(selectedDate),
    title: subtask.title,
    urgency: subtask.urgency,
    plannedSeconds:
      subtask.plannedSeconds > 0 ? subtask.plannedSeconds : 25 * 60,
    countdownEnabled: subtask.countdownEnabled,
    countdownOnlyEnabled: false,
    recordTimeEnabled: subtask.recordTimeEnabled,
    images: [],
  };
}

function FavoriteTodoCard({
  todo,
  liveElapsed,
  onSelect,
  onRemoveFavorite,
}: {
  todo: Todo;
  liveElapsed: number;
  onSelect: () => void;
  onRemoveFavorite: () => void;
}) {
  const timeTrackingEnabled = todo.countdownEnabled || todo.recordTimeEnabled;
  const countdownOnlyEnabled =
    todo.countdownEnabled && Boolean(todo.countdownOnlyEnabled);
  const countdownRemaining = Math.max(0, todo.plannedSeconds - liveElapsed);
  const comment = todo.comment?.trim() ?? "";

  return (
    <div
      className={[
        "favorite-todo-card",
        "todo-item",
        "card",
        todo.countdownEnabled ? "has-countdown" : "",
        todo.completed ? "is-completed" : "",
        todo.isTiming ? "is-timing" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div
        role="button"
        tabIndex={0}
        className="favorite-todo-card__content"
        onClick={onSelect}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onSelect();
        }}
      >
        <div className="todo-item__title-row">
          <div className="favorite-todo-card__title-main">
            <h3 className="todo-item__title">{todo.title}</h3>
            <span className={`badge badge--${todo.urgency}`}>
              {URGENCY_LABELS[todo.urgency]}
            </span>
            {!todo.completed && (
              <span
                className={`status-badge status-badge--${
                  todo.isTiming ? "active" : "idle"
                }`}
              >
                {todo.isTiming ? "进行中" : "待开始"}
              </span>
            )}
          </div>
          <button
            type="button"
            className="favorite-todo-card__remove"
            onClick={(event) => {
              event.stopPropagation();
              onRemoveFavorite();
            }}
            aria-label={`取消收藏 ${todo.title}`}
            title="取消收藏"
          >
            <IconBookmark size={16} />
          </button>
        </div>
        <div className="todo-item__meta">
          <span className="meta-item">
            <IconClock size={13} />
            {formatDisplayDate(todo.date)} {formatClockTime(todo.createdAt)}
          </span>
          {todo.countdownEnabled && (
            <span
              className={`meta-item ${
                countdownOnlyEnabled && !todo.completed
                  ? "meta-countdown-remaining"
                  : ""
              }`}
            >
              <IconClock size={13} />
              {countdownOnlyEnabled && !todo.completed
                ? `剩余 ${formatDuration(countdownRemaining)}`
                : `计划 ${formatDuration(todo.plannedSeconds)}`}
            </span>
          )}
          {timeTrackingEnabled && (liveElapsed > 0 || todo.isTiming) && (
            <span className="meta-item meta-elapsed">
              <IconClockHour4 size={13} />
              已用 {formatDuration(liveElapsed)}
            </span>
          )}
        </div>
        {comment && (
          <div className="favorite-todo-card__comment">{comment}</div>
        )}
      </div>
    </div>
  );
}

function TodoCategoryDividerRow({
  divider,
  dropPosition,
  onRename,
  onRemove,
}: {
  divider: TodoCategoryDivider;
  dropPosition?: "before" | "after" | null;
  onRename: (title: string) => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(divider.title);

  useEffect(() => {
    setDraft(divider.title);
  }, [divider.title]);

  const submit = () => {
    const title = draft.trim();
    if (!title) return;
    onRename(title);
    setEditing(false);
  };

  return (
    <div
      className={[
        "todo-category-row",
        dropPosition ? `is-drop-${dropPosition}` : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-category-id={divider.id}
    >
      <div className="todo-category-row__line" aria-hidden />
      {editing ? (
        <form
          className="todo-category-row__form"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setDraft(divider.title);
                setEditing(false);
              }
            }}
            maxLength={24}
            autoFocus
            aria-label="分类名"
          />
          <button type="submit" aria-label="保存分类名" title="保存">
            <IconCheck size={13} />
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft(divider.title);
              setEditing(false);
            }}
            aria-label="取消编辑分类名"
            title="取消"
          >
            <IconClose size={13} />
          </button>
        </form>
      ) : (
        <div className="todo-category-row__label">
          <button type="button" onClick={() => setEditing(true)}>
            {divider.title}
          </button>
          <button
            type="button"
            className="todo-category-row__delete"
            onClick={onRemove}
            aria-label={`删除分类 ${divider.title}`}
            title="删除分类"
          >
            <IconTrash size={13} />
          </button>
        </div>
      )}
      <div className="todo-category-row__line" aria-hidden />
    </div>
  );
}

function TodoCategoryInsertRow({
  active,
  draft,
  onStart,
  onDraftChange,
  onSubmit,
  onCancel,
}: {
  active: boolean;
  draft: string;
  onStart: () => void;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  if (!active) {
    return (
      <div className="todo-category-insert">
        <button
          type="button"
          className="todo-category-insert__button"
          onClick={onStart}
          aria-label="在这里添加分类"
          title="添加分类"
        >
          <IconPlus size={14} />
        </button>
      </div>
    );
  }

  return (
    <form
      className="todo-category-input"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <input
        value={draft}
        onChange={(event) => onDraftChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
        placeholder="分类名"
        maxLength={24}
        autoFocus
        aria-label="分类名"
      />
      <button type="submit" aria-label="保存分类" title="保存">
        <IconCheck size={13} />
      </button>
      <button type="button" onClick={onCancel} aria-label="取消添加分类" title="取消">
        <IconClose size={13} />
      </button>
    </form>
  );
}

async function showClipboardWindow() {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("show_clipboard_window").catch((error) => {
    console.error("failed to show clipboard window", error);
  });
}

async function showPinnedTodoWindow(todo: Todo) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string>("show_pinned_todo_window", {
    pinnedTodo: JSON.stringify(buildPinnedTodoPayload(todo)),
  });
}

const pendingPinnedSubtasksWindows = new Map<string, Promise<void>>();

function showPinnedSubtasksWindow(slot: string, todo: Todo): Promise<void> {
  const pending = pendingPinnedSubtasksWindows.get(slot);
  if (pending) return pending;
  const group = buildMiniSubtasksGroup(todo);
  if (group == null) return Promise.resolve();

  // The pin action and the pinned-todos event can request the same window.
  // Share that request so a second show cannot reset a frame being animated.
  const request = import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke<void>("show_pinned_subtasks_window", {
      slot,
      subtasksGroup: JSON.stringify(group),
    }))
    .finally(() => pendingPinnedSubtasksWindows.delete(slot));
  pendingPinnedSubtasksWindows.set(slot, request);
  return request;
}

async function getActivePinnedSubtasksGroup(slot: string) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string | null>("get_active_pinned_subtasks_group", { slot });
}

async function removePinnedTodoWindow(slot: string) {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("remove_pinned_todo", { slot });
}

async function getActivePinnedTodos() {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<ActivePinnedTodo[]>("get_active_pinned_todos");
}

async function openExternalUrl(url: string) {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_external_url", { url }).catch((error) => {
    console.error("failed to open external url", error);
  });
}

async function cleanupStoredTodoImages(todos: readonly Todo[]) {
  const { cleanupTodoImages } = await import("./utils/todoImages");
  return cleanupTodoImages(todos);
}

async function showMiniSubtasksWindow(todo: Todo) {
  const { invoke } = await import("@tauri-apps/api/core");
  const group = buildMiniSubtasksGroup(todo);
  if (group == null) return;

  await invoke("show_mini_subtasks_window", {
    subtasksGroup: JSON.stringify(group),
  }).catch((error) => {
    console.error("failed to show mini subtasks window", error);
  });
}

async function closeMiniSubtasksWindow() {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("close_mini_subtasks_window").catch((error) => {
    console.error("failed to close mini subtasks window", error);
  });
}

function App() {
  const updates = useAppUpdates();
  const [selectedDate, setSelectedDate] = useState(() => formatDateKey());
  const [todoFormOpen, setTodoFormOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
  const [subtaskEditorTarget, setSubtaskEditorTarget] =
    useState<SubtaskEditorTarget | null>(null);
  const [theme, setTheme] = useState(() => loadTheme());
  const [minimalMode, setMinimalMode] = useState(() => loadMinimalModePreference());
  const [minimalAlwaysOnTop, setMinimalAlwaysOnTop] = useState(() => loadMinimalAlwaysOnTop());
  const [minimalCompletedExpanded, setMinimalCompletedExpanded] = useState(false);
  const [miniMode, setMiniMode] = useState(false);
  const miniReturnTargetRef = useRef<WindowModeReturnTarget>("normal");
  const minimalModeRef = useRef(minimalMode);
  minimalModeRef.current = minimalMode;
  const minimalAlwaysOnTopRef = useRef(minimalAlwaysOnTop);
  minimalAlwaysOnTopRef.current = minimalAlwaysOnTop;
  const miniModeRef = useRef(miniMode);
  miniModeRef.current = miniMode;
  const [miniIndex, setMiniIndex] = useState(0);
  const [miniAutoHideEnabled, setMiniAutoHideEnabled] = useState(false);
  const [miniAutoHideRevealed, setMiniAutoHideRevealed] = useState(true);
  const [miniSubtasksOpen, setMiniSubtasksOpen] = useState(false);
  const [miniSubtasksHovered, setMiniSubtasksHovered] = useState(false);
  const miniSubtasksHoverLastAtRef = useRef(0);
  const lastShownMiniSubtasksTodoIdRef = useRef<string | null>(null);
  const [pinnedTodoSlots, setPinnedTodoSlots] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [globalToast, setGlobalToast] = useState<{
    message: string;
    kind: "error" | "success";
  } | null>(null);
  const globalToastTimerRef = useRef<number | null>(null);
  const [miniOpacity, setMiniOpacity] = useState(loadWindowOpacity);
  const [mainView, setMainView] = useState<
    "todos" | "plan" | "statistics" | "review"
  >("todos");
  const [planPeriod, setPlanPeriod] = useState<PlanPeriod>("week");
  const [planAllTodosOpen, setPlanAllTodosOpen] = useState(false);
  const [statisticsPeriod, setStatisticsPeriod] =
    useState<StatisticsPeriod>("week");
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [batchMenuOpen, setBatchMenuOpen] = useState(false);
  const [batchMoveCalendarOpen, setBatchMoveCalendarOpen] = useState(false);
  const [batchMoveDate, setBatchMoveDate] = useState(selectedDate);
  const [selectedTodoIds, setSelectedTodoIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingBatchAction, setPendingBatchAction] =
    useState<BatchConfirmAction | null>(null);
  const [completionUndo, setCompletionUndo] = useState<CompletionUndo | null>(
    null,
  );
  const [deletionUndo, setDeletionUndo] = useState<{ batchId: string; label: string } | null>(null);
  const [categoryInsertTarget, setCategoryInsertTarget] =
    useState<CategoryInsertTarget | null>(null);
  const [categoryDraft, setCategoryDraft] = useState("");
  const [highlightedTodoId, setHighlightedTodoId] = useState<string | null>(
    null,
  );
  const [pendingDeleteTodoId, setPendingDeleteTodoId] = useState<string | null>(
    null,
  );
  const [pendingResetTodoId, setPendingResetTodoId] = useState<string | null>(
    null,
  );
  const [pendingClearAll, setPendingClearAll] = useState(false);
  const [pendingDeleteSubtask, setPendingDeleteSubtask] =
    useState<SubtaskDeleteTarget | null>(null);
  const [pendingSyncSubtask, setPendingSyncSubtask] =
    useState<SubtaskSyncTarget | null>(null);
  const [hasBodyOverflow, setHasBodyOverflow] = useState(false);
  const appBodyRef = useRef<HTMLElement | null>(null);
  const appDockRef = useRef<HTMLElement | null>(null);
  const titlebarActionsRef = useRef<HTMLDivElement | null>(null);
  const favoritesMenuRef = useRef<HTMLDivElement | null>(null);
  const confirmDeleteButtonRef = useRef<HTMLButtonElement | null>(null);
  const todoItemRefs = useRef(new Map<string, HTMLElement>());
  const highlightTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<TodoDragState | null>(null);
  const todoDropTargetRef = useRef<TodoDropTarget | null>(null);
  const dailyPinDropTargetRef = useRef(false);
  const [draggingTodoId, setDraggingTodoId] = useState<string | null>(null);
  const [todoDragPreview, setTodoDragPreview] =
    useState<TodoDragPreview | null>(null);
  const [todoDropTarget, setTodoDropTarget] = useState<TodoDropTarget | null>(
    null,
  );
  const [dailyPinDropTarget, setDailyPinDropTarget] = useState(false);
  const [dailyPinnedDayDropTarget, setDailyPinnedDayDropTarget] =
    useState<DailyPinnedDayDropState | null>(null);
  const activeTodoDropTarget = dailyPinnedDayDropTarget?.target ?? todoDropTarget;
  const {
    allTodos,
    trash,
    imageTodos,
    restoreTrashEntries,
    purgeTrashEntries,
    dailyPinnedTodos,
    dailyPinnedAddResult,
    addDailyPinnedToDay,
    dayTodos,
    dayCategoryDividers,
    stats,
    todoDateSummaries,
    addTodoFromDraft,
    removeTodo,
    clearDayTodos,
    reorderTodo,
    addCategoryDividerBetween,
    updateCategoryDivider,
    removeCategoryDivider,
    toggleComplete,
    updateTodo,
    updateComment,
    updateTodoImages,
    toggleFavorite,
    setDailyPinned,
    reorderDailyPinnedTodo,
    clearFavorites,
    completeTodos,
    moveTodos,
    removeSelectedTodos,
    clearSelectedFavorites,
    setSelectedFavorites,
    addSubtask,
    updateSubtask,
    syncSubtaskElapsedFromParent,
    toggleSubtask,
    removeSubtask,
    reorderSubtask,
    startSubtaskTiming,
    pauseSubtaskTiming,
    stopSubtaskTiming,
    startTiming,
    pauseTiming,
    stopTiming,
    resetTiming,
    getLiveElapsed,
    getCountdownRemaining,
    exportTodosData,
    getAppDataDocument,
    exportSelectedDateData,
    storageNotice,
  } = useTodos(selectedDate);
  const {
    templates,
    notice: templateNotice,
    addTemplate,
    renameTemplate,
    removeTemplate,
    moveTemplate,
  } = useTaskTemplates();
  const automaticBackup = useAutomaticBackup(async () => JSON.stringify(await createAppBackup(getAppDataDocument(), templates)));

  const refreshPinnedTodoSlots = () => {
    void getActivePinnedTodos()
      .then((items) => {
        setPinnedTodoSlots(
          new Map(items.map((item) => [item.todoId, item.slot])),
        );
      })
      .catch((error) => {
        console.error("failed to load pinned todos", error);
      });
  };

  const ensurePinnedSubtasksWindows = () => {
    void getActivePinnedTodos()
      .then(async (items) => {
        const result = loadAppData(localStorage);
        for (const item of items) {
          const todo = result.data.todos.find(
            (candidate) => candidate.id === item.todoId,
          );
          if (todo == null) continue;
          const group = buildMiniSubtasksGroup(todo);
          if (group == null) continue;

          try {
            const activeGroup = await getActivePinnedSubtasksGroup(item.slot);
            if (activeGroup != null) continue;
            await showPinnedSubtasksWindow(item.slot, todo);
          } catch (error) {
            console.error("failed to ensure pinned subtasks window", error);
          }
        }
      })
      .catch((error) => {
        console.error("failed to load pinned todos for subtasks ensure", error);
      });
  };

  const openPinnedTodoWindow = async (todo: Todo) => {
    const slot = pinnedTodoSlots.get(todo.id);
    if (slot != null) return slot;

    const nextSlot = await showPinnedTodoWindow(todo);
    setPinnedTodoSlots((current) => {
      const next = new Map(current);
      next.set(todo.id, nextSlot);
      return next;
    });
    await showPinnedSubtasksWindow(nextSlot, todo).catch((error) => {
      console.error("failed to show pinned subtasks window", error);
    });
    return nextSlot;
  };

  const closePinnedTodoWindow = async (todoId: string) => {
    const slot = pinnedTodoSlots.get(todoId);
    if (slot == null) return false;

    await removePinnedTodoWindow(slot);
    setPinnedTodoSlots((current) => {
      const next = new Map(current);
      next.delete(todoId);
      return next;
    });
    return true;
  };

  const togglePinnedTodoWindow = async (todo: Todo) => {
    const slot = pinnedTodoSlots.get(todo.id);

    try {
      if (slot != null) {
        await closePinnedTodoWindow(todo.id);
      } else {
        await openPinnedTodoWindow(todo);
      }
      refreshPinnedTodoSlots();
    } catch (error) {
      console.error("failed to toggle pinned todo window", error);
      showGlobalToast(`固定待办窗口操作失败：${String(error)}`, "error");
      refreshPinnedTodoSlots();
    }
  };

  const showGlobalToast = (
    message: string,
    kind: "error" | "success" = "error",
  ) => {
    if (globalToastTimerRef.current != null) {
      window.clearTimeout(globalToastTimerRef.current);
    }
    setGlobalToast({ message, kind });
    globalToastTimerRef.current = window.setTimeout(() => {
      setGlobalToast(null);
      globalToastTimerRef.current = null;
    }, 3200);
  };

  const clearAllPinnedTodos = () => {
    const slots = [...pinnedTodoSlots.values()];
    if (slots.length === 0) return;

    void (async () => {
      const results = await Promise.allSettled(
        slots.map((slot) => removePinnedTodoWindow(slot)),
      );
      const failed = results.filter((result) => result.status === "rejected");
      refreshPinnedTodoSlots();
      if (failed.length > 0) {
        showGlobalToast(`取消固定失败：${failed.length} 个窗口未能关闭`, "error");
      } else {
        showGlobalToast(`已取消全部固定（${slots.length} 个）`, "success");
      }
    })();
  };

  useEffect(() => {
    refreshPinnedTodoSlots();
  }, []);

  useEffect(() => {
    return () => {
      if (globalToastTimerRef.current != null) {
        window.clearTimeout(globalToastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!favoritesOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (favoritesMenuRef.current?.contains(target)) return;
      setFavoritesOpen(false);
    };

    window.addEventListener("pointerdown", handlePointerDown, true);
    return () =>
      window.removeEventListener("pointerdown", handlePointerDown, true);
  }, [favoritesOpen]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void (async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const appWindow = getCurrentWindow();

        unlisten = await appWindow.onCloseRequested(async (event) => {
          event.preventDefault();
          await invoke("hide_main_window");
        });

        if (cancelled && unlisten) unlisten();
      } catch {
        /* browser */
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (minimalModeRef.current) {
      void enterMinimalWindowMode({
        alwaysOnTop: minimalAlwaysOnTopRef.current,
        captureNormalBounds: false,
      });
    } else {
      void ensureDefaultWindowMode();
    }
  }, []);

  useEffect(() => {
    document.body.classList.toggle("is-minimal-mode", minimalMode && !miniMode);
    return () => document.body.classList.remove("is-minimal-mode");
  }, [minimalMode, miniMode]);

  useEffect(() => {
    if (!minimalMode || miniMode) return;
    let disposed = false;
    let saveTimer: number | null = null;
    let cleanups: Array<() => void> = [];

    const scheduleCapture = () => {
      if (saveTimer != null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        if (minimalModeRef.current && !miniModeRef.current) {
          void captureCurrentMinimalWindowBounds();
        }
      }, 240);
    };

    void import("@tauri-apps/api/window")
      .then(async ({ getCurrentWindow }) => {
        const appWindow = getCurrentWindow();
        const [unlistenResized, unlistenMoved] = await Promise.all([
          appWindow.onResized(scheduleCapture),
          appWindow.onMoved(scheduleCapture),
        ]);
        if (disposed) {
          unlistenResized();
          unlistenMoved();
          return;
        }
        cleanups = [unlistenResized, unlistenMoved];
      })
      .catch(() => {
        cleanups = [];
      });

    return () => {
      disposed = true;
      if (saveTimer != null) window.clearTimeout(saveTimer);
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [minimalMode, miniMode]);

  useEffect(() => {
    if (!miniMode) {
      setMiniSubtasksOpen(false);
      setMiniSubtasksHovered(false);
      void closeMiniSubtasksWindow();
    }
  }, [miniMode]);

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;

    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen(MINI_SUBTASKS_CLOSED_EVENT, () => {
          if (!disposed) {
            setMiniSubtasksOpen(false);
            setMiniSubtasksHovered(false);
          }
        }),
      )
      .then((unlisten) => {
        if (disposed) {
          unlisten();
          return;
        }
        cleanup = unlisten;
      })
      .catch(() => {
        cleanup = undefined;
      });

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle("is-mini-mode", miniMode);
    return () => document.body.classList.remove("is-mini-mode");
  }, [miniMode]);

  useEffect(() => {
    let disposed = false;
    let cleanups: Array<() => void> = [];

    void import("@tauri-apps/api/event")
      .then(async ({ listen }) => {
        const refresh = () => {
          if (disposed) return;
          refreshPinnedTodoSlots();
          ensurePinnedSubtasksWindows();
        };
        const unlistenAppData = await listen("dotime-app-data-updated", refresh);
        const unlistenPinnedTodos = await listen(
          "dotime-pinned-todos-updated",
          refresh,
        );
        if (disposed) {
          unlistenAppData();
          unlistenPinnedTodos();
          return;
        }
        cleanups = [unlistenAppData, unlistenPinnedTodos];
      })
      .catch(() => {
        cleanups = [];
      });

    return () => {
      disposed = true;
      cleanups.forEach((cleanup) => cleanup());
    };
  }, []);

  useEffect(() => {
    if (!aboutOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAboutOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [aboutOpen]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === WINDOW_OPACITY_STORAGE_KEY || event.key == null) {
        setMiniOpacity(loadWindowOpacity());
      }
    };
    const handleOpacityChange = (event: Event) => {
      const nextOpacity = (event as CustomEvent<number>).detail;
      if (typeof nextOpacity === "number" && Number.isFinite(nextOpacity)) {
        setMiniOpacity(nextOpacity);
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener(WINDOW_OPACITY_CHANGE_EVENT, handleOpacityChange);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(WINDOW_OPACITY_CHANGE_EVENT, handleOpacityChange);
    };
  }, []);

  useEffect(() => {
    if (miniMode) void setWindowOpacity(miniOpacity);
  }, [miniMode, miniOpacity]);

  const editingTodo = editingTodoId
    ? dayTodos.find((todo) => todo.id === editingTodoId) ?? null
    : null;
  const showingEditor =
    todoFormOpen || editingTodo != null || subtaskEditorTarget != null;
  const unfinishedTodos = dayTodos.filter((todo) => !todo.completed);
  const canEnterMiniMode = unfinishedTodos.length > 0;
  const activeMiniIndex =
    unfinishedTodos.length === 0
      ? 0
      : Math.min(miniIndex, unfinishedTodos.length - 1);
  const miniTodo = unfinishedTodos[activeMiniIndex] ?? null;
  const favoriteTodos = allTodos
    .filter((todo) => todo.favorite)
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        a.sortOrder - b.sortOrder ||
        b.createdAt - a.createdAt,
    );
  const selectedCount = selectedTodoIds.size;
  const selectedFavoriteCount = dayTodos.filter(
    (todo) => selectedTodoIds.has(todo.id) && todo.favorite,
  ).length;
  const selectedPinnedCount = dayTodos.filter(
    (todo) => selectedTodoIds.has(todo.id) && pinnedTodoSlots.has(todo.id),
  ).length;
  const selectedAllFavorite = selectedCount > 0 && selectedFavoriteCount === selectedCount;
  const selectedAllPinned = selectedCount > 0 && selectedPinnedCount === selectedCount;
  const selectedUnfavoriteCount = selectedCount - selectedFavoriteCount;
  const pendingDeleteTodo = pendingDeleteTodoId
    ? dayTodos.find((todo) => todo.id === pendingDeleteTodoId) ?? null
    : null;
  const pendingResetTodo = pendingResetTodoId
    ? dayTodos.find((todo) => todo.id === pendingResetTodoId) ?? null
    : null;
  const pendingDeleteSubtaskTodo = pendingDeleteSubtask
    ? dayTodos.find((todo) => todo.id === pendingDeleteSubtask.todoId) ?? null
    : null;
  const pendingDeleteSubtaskItem =
    pendingDeleteSubtaskTodo == null || pendingDeleteSubtask == null
      ? null
      : findTodoSubtask(
          pendingDeleteSubtaskTodo.subtasks,
          pendingDeleteSubtask.subtaskId,
        );
  const pendingDeleteTitle =
    pendingDeleteSubtask != null ? "删除这个子待办？" : "删除这个待办？";
  const pendingDeleteDescription =
    pendingDeleteSubtask != null
      ? pendingDeleteSubtaskItem
        ? `「${pendingDeleteSubtaskItem.title}」及下级子待办将移入回收站，保留 30 天。`
        : "这个子待办将移入回收站，保留 30 天。"
      : pendingDeleteTodo
        ? `「${pendingDeleteTodo.title}」将移入回收站，图片、子待办和计时记录保留 30 天。`
        : "这个待办将移入回收站，保留 30 天。";
  const pendingSyncSubtaskTodo = pendingSyncSubtask
    ? dayTodos.find((todo) => todo.id === pendingSyncSubtask.todoId) ?? null
    : null;
  const pendingSyncSubtaskItem =
    pendingSyncSubtaskTodo == null || pendingSyncSubtask == null
      ? null
      : findTodoSubtask(
          pendingSyncSubtaskTodo.subtasks,
          pendingSyncSubtask.subtaskId,
        );
  const pendingSyncDescription =
    pendingSyncSubtaskTodo != null && pendingSyncSubtaskItem != null
      ? `「${pendingSyncSubtaskItem.title}」的已用时间将同步为父待办「${pendingSyncSubtaskTodo.title}」当前的已用时间。`
      : "这个子待办的已用时间将同步为父待办当前的已用时间。";
  const pendingResetDescription = pendingResetTodo
    ? `将清空「${pendingResetTodo.title}」当前的倒计时和已用时间，并停止正在进行的计时。`
    : "将清空这个待办当前的倒计时和已用时间，并停止正在进行的计时。";
  const batchDeleteDescription =
    selectedCount > 0
      ? `将已选择的 ${selectedCount} 个待办移入回收站，子待办、图片和计时记录保留 30 天，可随时恢复。`
      : "请先选择要删除的待办。";
  const dayTimelineItems = useMemo(
    () => getTodoTimelineItems(dayTodos, dayCategoryDividers),
    [dayCategoryDividers, dayTodos],
  );
  const minimalTimeline = useMemo(() => {
    const activeItems: typeof dayTimelineItems = [];
    const completedTodos: Todo[] = [];
    let pendingCategory: (typeof dayTimelineItems)[number] | null = null;

    for (const item of dayTimelineItems) {
      if (item.type === "category") {
        pendingCategory = item;
        continue;
      }
      if (item.todo.completed) {
        completedTodos.push(item.todo);
        continue;
      }
      if (pendingCategory != null) {
        activeItems.push(pendingCategory);
        pendingCategory = null;
      }
      activeItems.push(item);
    }

    return { activeItems, completedTodos };
  }, [dayTimelineItems]);

  useEffect(() => {
    if (miniIndex !== activeMiniIndex) setMiniIndex(activeMiniIndex);
  }, [activeMiniIndex, miniIndex]);

  useEffect(() => {
    if (!miniMode || !miniSubtasksOpen || miniTodo == null) return;
    if ((miniTodo.subtasks ?? []).length === 0) {
      setMiniSubtasksOpen(false);
      void closeMiniSubtasksWindow();
      return;
    }
    // 只在新待办切换时重新展示，避免每次渲染/计时刷新都重新 show 窗口，
    // 否则退出迷你模式时可能和关闭操作竞态，留下残留窗口。
    if (lastShownMiniSubtasksTodoIdRef.current === miniTodo.id) return;
    lastShownMiniSubtasksTodoIdRef.current = miniTodo.id;
    void showMiniSubtasksWindow(miniTodo);
  }, [miniMode, miniSubtasksOpen, miniTodo]);

  useEffect(() => {
    if (!miniMode || !miniSubtasksOpen) return;
    const visible = !miniAutoHideEnabled || miniAutoHideRevealed;
    let cancelled = false;

    void (async () => {
      const { emit } = await import("@tauri-apps/api/event");
      if (cancelled) return;
      await emit(MINI_SUBTASKS_VISIBILITY_EVENT, { visible });
    })();

    return () => {
      cancelled = true;
    };
  }, [miniMode, miniSubtasksOpen, miniAutoHideEnabled, miniAutoHideRevealed]);

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;

    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<{ hovered: boolean }>(MINI_SUBTASKS_HOVER_EVENT, (event) => {
          if (disposed) return;
          const nextHovered = Boolean(event.payload?.hovered);
          miniSubtasksHoverLastAtRef.current = nextHovered ? Date.now() : 0;
          setMiniSubtasksHovered(nextHovered);
        }),
      )
      .then((unlisten) => {
        if (disposed) {
          unlisten();
          return;
        }
        cleanup = unlisten;
      })
      .catch(() => {
        cleanup = undefined;
      });

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);

  useEffect(() => {
    if (!miniMode || !miniSubtasksOpen || !miniSubtasksHovered) return;
    const id = window.setInterval(() => {
      const lastHoveredAt = miniSubtasksHoverLastAtRef.current;
      if (lastHoveredAt === 0) return;
      if (Date.now() - lastHoveredAt > 900) {
        miniSubtasksHoverLastAtRef.current = 0;
        setMiniSubtasksHovered(false);
      }
    }, 300);

    return () => window.clearInterval(id);
  }, [miniMode, miniSubtasksOpen, miniSubtasksHovered]);

  useEffect(() => {
    if (miniMode && !canEnterMiniMode) void handleExitMiniMode();
  }, [canEnterMiniMode, miniMode]);

  useEffect(() => {
    if (
      !pendingDeleteTodoId &&
      !pendingResetTodoId &&
      !pendingClearAll &&
      pendingDeleteSubtask == null &&
      pendingSyncSubtask == null &&
      pendingBatchAction == null
    ) {
      return;
    }
    window.requestAnimationFrame(() => confirmDeleteButtonRef.current?.focus());
  }, [
    pendingClearAll,
    pendingDeleteSubtask,
    pendingDeleteTodoId,
    pendingResetTodoId,
    pendingSyncSubtask,
    pendingBatchAction,
  ]);

  useEffect(() => {
    if (
      !pendingDeleteTodoId &&
      !pendingResetTodoId &&
      !pendingClearAll &&
      pendingDeleteSubtask == null &&
      pendingSyncSubtask == null &&
      pendingBatchAction == null
    ) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPendingDeleteTodoId(null);
        setPendingResetTodoId(null);
        setPendingClearAll(false);
        setPendingDeleteSubtask(null);
        setPendingSyncSubtask(null);
        setPendingBatchAction(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    pendingClearAll,
    pendingDeleteSubtask,
    pendingDeleteTodoId,
    pendingResetTodoId,
    pendingSyncSubtask,
    pendingBatchAction,
  ]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current != null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      if (dragStateRef.current != null) {
        window.clearTimeout(dragStateRef.current.longPressTimer);
      }
    },
    [],
  );

  useEffect(() => {
    document.body.classList.toggle("is-todo-dragging", draggingTodoId != null);
    return () => document.body.classList.remove("is-todo-dragging");
  }, [draggingTodoId]);

  useEffect(() => {
    if (completionUndo == null) return;
    const timeoutId = window.setTimeout(() => setCompletionUndo(null), 5000);
    return () => window.clearTimeout(timeoutId);
  }, [completionUndo]);
  useEffect(() => {
    if (!deletionUndo) return;
    const timer = window.setTimeout(() => setDeletionUndo(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [deletionUndo]);

  useEffect(() => {
    const dayTodoIds = new Set(dayTodos.map((todo) => todo.id));
    setSelectedTodoIds((current) => {
      const next = new Set([...current].filter((id) => dayTodoIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [dayTodos]);

  useEffect(() => {
    setBatchMoveDate(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    const appBody = appBodyRef.current;
    if (!appBody) return;

    const updateBodyOverflow = () => {
      setHasBodyOverflow(appBody.scrollHeight > appBody.clientHeight + 1);
    };

    updateBodyOverflow();

    const resizeObserver = new ResizeObserver(updateBodyOverflow);
    resizeObserver.observe(appBody);
    if (appBody.firstElementChild) {
      resizeObserver.observe(appBody.firstElementChild);
    }

    window.addEventListener("resize", updateBodyOverflow);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updateBodyOverflow);
    };
  }, [dayTodos.length, mainView, minimalCompletedExpanded, minimalMode, planAllTodosOpen, showingEditor]);

  const handleOpenNewTodo = (open: boolean) => {
    setTodoFormOpen(open);
    if (open) {
      setEditingTodoId(null);
      setSubtaskEditorTarget(null);
      setMainView("todos");
    }
  };

  const handleAddTodoDraft = (draft: TodoDraft) => {
    addTodoFromDraft(draft);
    if (draft.date !== selectedDate) setSelectedDate(draft.date);
  };

  const handleStartEdit = (id: string) => {
    setMainView("todos");
    setEditingTodoId(id);
    setTodoFormOpen(false);
    setSubtaskEditorTarget(null);
  };

  const handleStartAddSubtask = (
    todoId: string,
    parentSubtaskId: string | null,
  ) => {
    setMainView("todos");
    setEditingTodoId(null);
    setTodoFormOpen(false);
    setSubtaskEditorTarget({ mode: "add", todoId, parentSubtaskId });
  };

  const handleStartEditSubtask = (todoId: string, subtaskId: string) => {
    setMainView("todos");
    setEditingTodoId(null);
    setTodoFormOpen(false);
    setSubtaskEditorTarget({
      mode: "edit",
      todoId,
      parentSubtaskId: null,
      subtaskId,
    });
  };

  const handleEnterMinimalMode = async () => {
    if (minimalModeRef.current || miniModeRef.current) return;

    setFavoritesOpen(false);
    setAboutOpen(false);
    setBatchMode(false);
    setBatchMenuOpen(false);
    setBatchMoveCalendarOpen(false);
    setPendingBatchAction(null);
    setSelectedTodoIds(new Set());
    setMainView("todos");
    setCategoryInsertTarget(null);
    saveMinimalModePreference(true);
    await enterMinimalWindowMode({
      alwaysOnTop: minimalAlwaysOnTopRef.current,
      captureNormalBounds: true,
    });
    setMinimalMode(true);
  };

  const handleExitMinimalMode = async () => {
    if (!minimalModeRef.current) return;

    saveMinimalModePreference(false);
    setMinimalMode(false);
    await exitMinimalWindowMode();
  };

  const handleToggleMinimalAlwaysOnTop = async () => {
    const nextAlwaysOnTop = !minimalAlwaysOnTopRef.current;
    setMinimalAlwaysOnTop(nextAlwaysOnTop);
    saveMinimalAlwaysOnTop(nextAlwaysOnTop);
    await setMinimalWindowAlwaysOnTop(nextAlwaysOnTop);
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || miniModeRef.current) return;
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        if (minimalModeRef.current) {
          void handleExitMinimalMode();
        } else {
          void handleEnterMinimalMode();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleEnterMiniMode = async () => {
    if (!canEnterMiniMode) return;

    miniReturnTargetRef.current = minimalModeRef.current ? "minimal" : "normal";
    if (minimalModeRef.current) {
      await captureCurrentMinimalWindowBounds();
    }
    setEditingTodoId(null);
    setTodoFormOpen(false);
    setSubtaskEditorTarget(null);
    setMiniIndex(0);
    setMiniAutoHideEnabled(false);
    setMiniAutoHideRevealed(true);
    await enterMiniWindowMode();
    setMiniOpacity(loadWindowOpacity());
    setMiniMode(true);
  };

  const handleExitMiniMode = async () => {
    setMiniMode(false);
    setMiniAutoHideEnabled(false);
    setMiniAutoHideRevealed(true);
    await exitMiniWindowMode(miniReturnTargetRef.current, {
      minimalAlwaysOnTop: minimalAlwaysOnTopRef.current,
    });
    // 最后再关一次子待办窗口，兜底处理退出瞬间仍在途的 show 请求，
    // 避免迷你子待办窗口残留在桌面上。
    await closeMiniSubtasksWindow();
  };

  const handleToggleMiniAutoHide = async () => {
    if (miniAutoHideEnabled) {
      setMiniAutoHideEnabled(false);
      setMiniAutoHideRevealed(true);
      await revealMiniWindowMode();
      return;
    }

    setMiniAutoHideEnabled(true);
    setMiniAutoHideRevealed(false);
    await collapseMiniWindowMode();
  };

  const handleRevealMiniMode = async () => {
    if (!miniAutoHideEnabled || miniAutoHideRevealed) return;
    setMiniAutoHideRevealed(true);
    await revealMiniWindowMode();
  };

  const handleHideMiniMode = async () => {
    if (!miniAutoHideEnabled || !miniAutoHideRevealed) return;
    setMiniAutoHideRevealed(false);
    await collapseMiniWindowMode();
  };

  const handleToggleMiniSubtasks = () => {
    if (miniTodo == null || (miniTodo.subtasks ?? []).length === 0) return;
    void (async () => {
      let isOpen = miniSubtasksOpen;
      try {
        const { getAllWindows } = await import("@tauri-apps/api/window");
        const windows = await getAllWindows();
        const target = windows.find((w) => w.label === "mini-subtasks");
        isOpen = target != null ? await target.isVisible() : false;
      } catch {
        // 窗口尚未创建过，视为关闭状态
        isOpen = false;
      }

      if (isOpen) {
        lastShownMiniSubtasksTodoIdRef.current = null;
        setMiniSubtasksOpen(false);
        await closeMiniSubtasksWindow();
      } else {
        lastShownMiniSubtasksTodoIdRef.current = miniTodo.id;
        setMiniSubtasksOpen(true);
        await showMiniSubtasksWindow(miniTodo);
      }
    })();
  };

  const handleRemoveTodo = (id: string) => {
    if (miniMode) {
      void handleExitMiniMode().then(() => setPendingDeleteTodoId(id));
      return;
    }

    setPendingDeleteTodoId(id);
  };

  const handleOpenClearAll = () => {
    if (dayTodos.length === 0) return;
    setPendingClearAll(true);
  };

  const handleCancelClearAll = () => {
    setPendingClearAll(false);
  };

  const handleConfirmClearAll = () => {
    const batchId = clearDayTodos();
    setCompletionUndo(null);
    setDeletionUndo({ batchId, label: `已将当天 ${dayTodos.length} 个待办移入回收站` });
    setPendingClearAll(false);
  };

  const handleCancelDeleteTodo = () => {
    setPendingDeleteTodoId(null);
    setPendingDeleteSubtask(null);
  };

  const handleCancelResetTodo = () => {
    setPendingResetTodoId(null);
  };

  const handleConfirmDeleteTodo = () => {
    if (pendingDeleteSubtask != null) {
      const batchId = removeSubtask(pendingDeleteSubtask.todoId, pendingDeleteSubtask.subtaskId);
      setCompletionUndo(null);
      setDeletionUndo({ batchId, label: "已将子待办移入回收站" });
      setPendingDeleteSubtask(null);
      return;
    }

    if (pendingDeleteTodoId) {
      const batchId = removeTodo(pendingDeleteTodoId);
      setCompletionUndo(null);
      setDeletionUndo({ batchId, label: "已将待办移入回收站" });
    }
    setPendingDeleteTodoId(null);
  };

  const handleConfirmResetTodo = () => {
    if (pendingResetTodoId == null) return;
    resetTiming(pendingResetTodoId);
    setPendingResetTodoId(null);
  };

  const handleCancelSyncSubtask = () => {
    setPendingSyncSubtask(null);
  };

  const handleConfirmSyncSubtask = () => {
    if (pendingSyncSubtask == null) return;
    syncSubtaskElapsedFromParent(
      pendingSyncSubtask.todoId,
      pendingSyncSubtask.subtaskId,
    );
    setPendingSyncSubtask(null);
  };

  const finishTodoDrag = () => {
    const dragState = dragStateRef.current;
    if (dragState) window.clearTimeout(dragState.longPressTimer);
    window.removeEventListener("pointermove", handleTodoDragMove);
    window.removeEventListener("pointerup", handleTodoDragEnd);
    window.removeEventListener("pointercancel", handleTodoDragEnd);
    dragStateRef.current = null;
    todoDropTargetRef.current = null;
    dailyPinDropTargetRef.current = false;
    setDraggingTodoId(null);
    setTodoDragPreview(null);
    setTodoDropTarget(null);
    setDailyPinDropTarget(false);
  };

  const handleTodoDragMove = (event: globalThis.PointerEvent) => {
    const dragState = dragStateRef.current;
    if (!dragState || event.pointerId !== dragState.pointerId) return;

    const movedDistance = Math.hypot(
      event.clientX - dragState.startX,
      event.clientY - dragState.startY,
    );

    if (!dragState.active) {
      if (movedDistance > TODO_DRAG_CANCEL_DISTANCE) finishTodoDrag();
      return;
    }

    event.preventDefault();
    setTodoDragPreview((current) =>
      current == null
        ? current
        : {
            ...current,
            x: event.clientX - dragState.offsetX,
            y: event.clientY - dragState.offsetY,
          },
    );

    const target = document.elementFromPoint(event.clientX, event.clientY);
    const overDailyPinZone = target?.closest("[data-daily-pin-zone]") != null;
    dailyPinDropTargetRef.current = overDailyPinZone;
    setDailyPinDropTarget(overDailyPinZone);
    if (overDailyPinZone) {
      todoDropTargetRef.current = null;
      setTodoDropTarget(null);
      return;
    }
    const targetItem = target?.closest<HTMLElement>(
      "[data-todo-id], [data-category-id]",
    );
    if (targetItem == null) {
      todoDropTargetRef.current = null;
      setTodoDropTarget(null);
      return;
    }

    const targetId =
      targetItem?.dataset.todoId ?? targetItem?.dataset.categoryId;
    const targetType: TodoDropTarget["targetType"] = targetItem?.dataset.todoId
      ? "todo"
      : "category";
    if (!targetId || targetId === dragState.draggedId) {
      todoDropTargetRef.current = null;
      setTodoDropTarget(null);
      return;
    }

    const targetRect = targetItem.getBoundingClientRect();
    const relativeY = (event.clientY - targetRect.top) / targetRect.height;
    const nextDropTarget: TodoDropTarget = {
      targetId,
      targetType,
      position: relativeY >= 0.5 ? "after" : "before",
    };
    todoDropTargetRef.current = nextDropTarget;
    setTodoDropTarget(nextDropTarget);
  };

  const handleTodoDragEnd = (event: globalThis.PointerEvent) => {
    const dragState = dragStateRef.current;
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    const dropTarget = todoDropTargetRef.current;
    if (dragState.active && dailyPinDropTargetRef.current) {
      setDailyPinned(dragState.draggedId, true);
    } else if (dragState.active && dropTarget != null) {
      reorderTodo(
        dragState.draggedId,
        dropTarget.targetId,
        dropTarget.position,
        dropTarget.targetType,
      );
    }
    finishTodoDrag();
  };

  const handleTodoDragHandlePointerDown =
    (id: string) => (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (batchMode) return;
      if (event.button !== 0) return;

      event.preventDefault();
      event.stopPropagation();

      finishTodoDrag();

      const node = todoItemRefs.current.get(id);
      const rect = node?.getBoundingClientRect();
      const dragState: TodoDragState = {
        pointerId: event.pointerId,
        draggedId: id,
        startX: event.clientX,
        startY: event.clientY,
        offsetX: rect == null ? 0 : event.clientX - rect.left,
        offsetY: rect == null ? 0 : event.clientY - rect.top,
        active: false,
        longPressTimer: window.setTimeout(() => {
          const current = dragStateRef.current;
          if (!current || current.pointerId !== event.pointerId) return;
          current.active = true;
          const previewNode = todoItemRefs.current.get(id);
          const previewRect = previewNode?.getBoundingClientRect();
          setDraggingTodoId(id);
          setTodoDragPreview({
            x: event.clientX - current.offsetX,
            y: event.clientY - current.offsetY,
            width: previewRect?.width ?? rect?.width ?? 360,
            height: previewRect?.height ?? rect?.height ?? 80,
            html: previewNode?.outerHTML ?? "",
          });
        }, TODO_DRAG_LONG_PRESS_MS),
      };

      dragStateRef.current = dragState;
      window.addEventListener("pointermove", handleTodoDragMove, {
        passive: false,
      });
      window.addEventListener("pointerup", handleTodoDragEnd);
      window.addEventListener("pointercancel", handleTodoDragEnd);
    };

  const setTodoItemRef = (id: string) => (node: HTMLElement | null) => {
    if (node) {
      todoItemRefs.current.set(id, node);
      return;
    }
    todoItemRefs.current.delete(id);
  };

  const scrollTodoIntoView = (id: string) => {
    window.requestAnimationFrame(() => {
      const node = todoItemRefs.current.get(id);
      node?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  const flashTodo = (id: string) => {
    if (highlightTimerRef.current != null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedTodoId(null);
    window.requestAnimationFrame(() => setHighlightedTodoId(id));
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightedTodoId(null);
    }, TODO_HIGHLIGHT_MS);
  };

  useEffect(() => {
    if (!dailyPinnedAddResult) return;
    if (dailyPinnedAddResult.status === "missing") {
      showGlobalToast("该固定待办已不存在", "error");
      return;
    }
    setSelectedDate(dailyPinnedAddResult.date);
    showGlobalToast(
      dailyPinnedAddResult.status === "duplicate" ? "已有重复项" : "已添加到待办列表",
      dailyPinnedAddResult.status === "duplicate" ? "error" : "success",
    );
    flashTodo(dailyPinnedAddResult.todoId);
    scrollTodoIntoView(dailyPinnedAddResult.todoId);
  }, [dailyPinnedAddResult]);

  const handleScrollToTop = () => {
    appBodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleToggleBatchMenu = () => {
    setBatchMenuOpen((open) => !open);
    setBatchMoveCalendarOpen(false);
    setBatchMode(true);
    setMainView("todos");
    setTodoFormOpen(false);
    setEditingTodoId(null);
    setSubtaskEditorTarget(null);
  };

  const handleExitBatchMode = () => {
    setBatchMode(false);
    setBatchMenuOpen(false);
    setBatchMoveCalendarOpen(false);
    setPendingBatchAction(null);
    setSelectedTodoIds(new Set());
  };

  const handleToggleBatchSelect = (id: string) => {
    setSelectedTodoIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAllDayTodos = () => {
    setSelectedTodoIds(new Set(dayTodos.map((todo) => todo.id)));
  };

  const handleClearBatchSelection = () => {
    setSelectedTodoIds(new Set());
  };

  const copyTodoText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showGlobalToast(successMessage, "success");
      return true;
    } catch {
      showGlobalToast("复制待办失败，请重试", "error");
      return false;
    }
  };

  const handleBatchCopy = () => {
    const lines: string[] = [];
    for (const item of dayTimelineItems) {
      if (item.type === "todo" && selectedTodoIds.has(item.todo.id)) {
        const title = item.todo.title.replace(/[\r\n]+/g, " ");
        lines.push(`${lines.length + 1}. ${title}`);
      }
    }
    if (lines.length === 0) return;

    void copyTodoText(lines.join("\n"), `已复制 ${lines.length} 个待办`);
  };

  const handleBatchComplete = () => {
    if (selectedCount === 0) return;
    completeTodos(selectedTodoIds);
    handleExitBatchMode();
  };

  const handleBatchMove = () => {
    if (selectedCount === 0 || !batchMoveDate) return;
    moveTodos(selectedTodoIds, batchMoveDate);
    setSelectedDate(batchMoveDate);
    handleExitBatchMode();
  };

  const handleBatchMoveQuick = (days: number) => {
    if (selectedCount === 0) return;
    const targetDate = shiftDateKey(selectedDate, days);
    moveTodos(selectedTodoIds, targetDate);
    setSelectedDate(targetDate);
    handleExitBatchMode();
  };

  const handleBatchFavorite = () => {
    if (selectedCount === 0) return;
    if (selectedAllFavorite) {
      clearSelectedFavorites(selectedTodoIds);
      showGlobalToast(`已批量取消收藏 ${selectedFavoriteCount} 个待办`, "success");
      return;
    }

    setSelectedFavorites(selectedTodoIds);
    showGlobalToast(`已批量收藏 ${selectedUnfavoriteCount} 个待办`, "success");
  };

  const handleBatchPin = () => {
    if (selectedCount === 0) return;

    if (selectedAllPinned) {
      void (async () => {
        const targets = dayTodos.filter(
          (todo) => selectedTodoIds.has(todo.id) && pinnedTodoSlots.has(todo.id),
        );
        if (targets.length === 0) return;

        const results = await Promise.allSettled(
          targets.map((todo) => closePinnedTodoWindow(todo.id)),
        );
        const failed = results.filter((result) => result.status === "rejected");
        refreshPinnedTodoSlots();
        if (failed.length > 0) {
          showGlobalToast(
            `批量取消固定完成：${targets.length - failed.length} 个成功，${failed.length} 个失败`,
            "error",
          );
        } else {
          showGlobalToast(`已批量取消固定 ${targets.length} 个待办`, "success");
        }
      })();
      return;
    }

    void (async () => {
      const targets = dayTodos.filter(
        (todo) => selectedTodoIds.has(todo.id) && !pinnedTodoSlots.has(todo.id),
      );
      if (targets.length === 0) return;

      const results = await Promise.allSettled(
        targets.map((todo) => openPinnedTodoWindow(todo)),
      );
      const failed = results.filter((result) => result.status === "rejected");
      refreshPinnedTodoSlots();
      if (failed.length > 0) {
        showGlobalToast(
          `批量固定完成：${targets.length - failed.length} 个成功，${failed.length} 个失败`,
          "error",
        );
      } else {
        showGlobalToast(`已批量固定 ${targets.length} 个待办`, "success");
      }
    })();
  };

  const handleConfirmBatchDelete = () => {
    if (selectedCount === 0) {
      setPendingBatchAction(null);
      return;
    }
    const batchId = removeSelectedTodos(selectedTodoIds);
    setCompletionUndo(null);
    setDeletionUndo({ batchId, label: `已将 ${selectedCount} 个待办移入回收站` });
    handleExitBatchMode();
  };

  const handleSelectFavoriteTodo = (todo: Todo) => {
    setFavoritesOpen(false);
    setSelectedDate(todo.date);
    setMainView("todos");
    setTodoFormOpen(false);
    setEditingTodoId(null);
    setSubtaskEditorTarget(null);
    scrollTodoIntoView(todo.id);
    flashTodo(todo.id);
  };

  const moveMiniTodo = (direction: -1 | 1) => {
    setMiniIndex((index) =>
      unfinishedTodos.length <= 1
        ? index
        : (index + direction + unfinishedTodos.length) %
          unfinishedTodos.length,
    );
  };

  const changeMiniOpacity = (direction: -1 | 1) => {
    saveWindowOpacity(adjustWindowOpacity(loadWindowOpacity(), direction));
  };

  const handleSubmitEdit = (draft: TodoDraft) => {
    if (!editingTodo) return;
    updateTodo(editingTodo.id, draft);
    setEditingTodoId(null);
    setSelectedDate(draft.date);
  };

  const handleToggleTodoCompletion = (todo: Todo) => {
    setDeletionUndo(null);
    toggleComplete(todo.id);
    setCompletionUndo(
      !todo.completed && todo.recurrence == null
        ? { todoId: todo.id, title: todo.title }
        : null,
    );
  };

  const handleSubmitCategoryInsert = () => {
    if (categoryInsertTarget == null) return;
    const title = categoryDraft.trim();
    if (!title) return;
    addCategoryDividerBetween(
      selectedDate,
      title,
      categoryInsertTarget.beforeTodoId,
      categoryInsertTarget.afterTodoId,
    );
    setCategoryDraft("");
    setCategoryInsertTarget(null);
  };

  const handleCancelCategoryInsert = () => {
    setCategoryDraft("");
    setCategoryInsertTarget(null);
  };

  const handleUndoCompletion = () => {
    if (completionUndo == null) return;
    toggleComplete(completionUndo.todoId);
    setCompletionUndo(null);
  };

  const handleSubmitSubtask = (draft: TodoDraft) => {
    if (subtaskEditorTarget == null) return;
    const details = {
      title: draft.title,
      urgency: draft.urgency,
      plannedSeconds: draft.plannedSeconds,
      countdownEnabled: draft.countdownEnabled,
      recordTimeEnabled: draft.recordTimeEnabled,
    };
    if (subtaskEditorTarget.mode === "edit") {
      updateSubtask(
        subtaskEditorTarget.todoId,
        subtaskEditorTarget.subtaskId,
        details,
      );
    } else {
      addSubtask(
        subtaskEditorTarget.todoId,
        subtaskEditorTarget.parentSubtaskId,
        details,
      );
    }
    setSubtaskEditorTarget(null);
  };

  const deleteConfirmDialog =
    pendingDeleteTodoId || pendingDeleteSubtask != null ? (
    <div
      className="confirm-overlay"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) handleCancelDeleteTodo();
      }}
    >
      <section
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-confirm-title"
        aria-describedby="delete-confirm-desc"
      >
        <div className="confirm-dialog__icon" aria-hidden>
          <IconTrash size={20} />
        </div>
        <div className="confirm-dialog__content">
          <div className="confirm-dialog__header">
            <h2 id="delete-confirm-title">{pendingDeleteTitle}</h2>
            <button
              type="button"
              className="btn btn-ghost btn-icon-only confirm-dialog__close"
              onClick={handleCancelDeleteTodo}
              aria-label="取消删除"
              title="取消删除"
            >
              <IconClose size={16} />
            </button>
          </div>
          <p id="delete-confirm-desc">{pendingDeleteDescription}</p>
          <div className="confirm-dialog__actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCancelDeleteTodo}
            >
              取消
            </button>
            <button
              ref={confirmDeleteButtonRef}
              type="button"
              className="btn btn-danger btn-sm"
              onClick={handleConfirmDeleteTodo}
            >
              <IconTrash size={14} />
              删除
            </button>
          </div>
        </div>
      </section>
    </div>
  ) : null;

  const batchDeleteConfirmDialog = pendingBatchAction === "delete" ? (
    <div
      className="confirm-overlay"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) setPendingBatchAction(null);
      }}
    >
      <section
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="batch-delete-confirm-title"
        aria-describedby="batch-delete-confirm-desc"
      >
        <div className="confirm-dialog__icon" aria-hidden>
          <IconTrash size={20} />
        </div>
        <div className="confirm-dialog__content">
          <div className="confirm-dialog__header">
            <h2 id="batch-delete-confirm-title">删除选中的待办？</h2>
            <button
              type="button"
              className="btn btn-ghost btn-icon-only confirm-dialog__close"
              onClick={() => setPendingBatchAction(null)}
              aria-label="取消批量删除"
              title="取消批量删除"
            >
              <IconClose size={16} />
            </button>
          </div>
          <p id="batch-delete-confirm-desc">{batchDeleteDescription}</p>
          <div className="confirm-dialog__actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPendingBatchAction(null)}
            >
              取消
            </button>
            <button
              ref={confirmDeleteButtonRef}
              type="button"
              className="btn btn-danger btn-sm"
              onClick={handleConfirmBatchDelete}
              disabled={selectedCount === 0}
            >
              <IconTrash size={14} />
              删除
            </button>
          </div>
        </div>
      </section>
    </div>
  ) : null;

  const resetConfirmDialog = pendingResetTodoId != null ? (
    <div
      className="confirm-overlay"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) handleCancelResetTodo();
      }}
    >
      <section
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="reset-confirm-title"
        aria-describedby="reset-confirm-desc"
      >
        <div className="confirm-dialog__icon" aria-hidden>
          <IconRepeat size={20} />
        </div>
        <div className="confirm-dialog__content">
          <div className="confirm-dialog__header">
            <h2 id="reset-confirm-title">重置倒计时和计时？</h2>
            <button
              type="button"
              className="btn btn-ghost btn-icon-only confirm-dialog__close"
              onClick={handleCancelResetTodo}
              aria-label="取消重置"
              title="取消重置"
            >
              <IconClose size={16} />
            </button>
          </div>
          <p id="reset-confirm-desc">{pendingResetDescription}</p>
          <div className="confirm-dialog__actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCancelResetTodo}
            >
              取消
            </button>
            <button
              ref={confirmDeleteButtonRef}
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleConfirmResetTodo}
            >
              <IconRepeat size={14} />
              重置
            </button>
          </div>
        </div>
      </section>
    </div>
  ) : null;

  const clearAllConfirmDialog = pendingClearAll ? (
    <div
      className="confirm-overlay"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) handleCancelClearAll();
      }}
    >
      <section
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="clear-all-confirm-title"
        aria-describedby="clear-all-confirm-desc"
      >
        <div className="confirm-dialog__icon" aria-hidden>
          <IconTrash size={20} />
        </div>
        <div className="confirm-dialog__content">
          <div className="confirm-dialog__header">
            <h2 id="clear-all-confirm-title">删除当日的全部待办？</h2>
            <button
              type="button"
              className="btn btn-ghost btn-icon-only confirm-dialog__close"
              onClick={handleCancelClearAll}
              aria-label="取消删除当日全部待办"
              title="取消删除当日全部待办"
            >
              <IconClose size={16} />
            </button>
          </div>
          <p id="clear-all-confirm-desc">
            将 {formatDisplayDate(selectedDate)} 当天的全部 {dayTodos.length}{" "}
            个待办移入回收站，子待办、图片、分类和计时记录保留 30 天，可恢复。
          </p>
          <div className="confirm-dialog__actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCancelClearAll}
            >
              取消
            </button>
            <button
              ref={confirmDeleteButtonRef}
              type="button"
              className="btn btn-danger btn-sm"
              onClick={handleConfirmClearAll}
            >
              <IconTrash size={14} />
              全部删除
            </button>
          </div>
        </div>
      </section>
    </div>
  ) : null;

  const syncConfirmDialog = pendingSyncSubtask != null ? (
    <div
      className="confirm-overlay"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) handleCancelSyncSubtask();
      }}
    >
      <section
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="sync-confirm-title"
        aria-describedby="sync-confirm-desc"
      >
        <div className="confirm-dialog__icon" aria-hidden>
          <IconRepeat size={20} />
        </div>
        <div className="confirm-dialog__content">
          <div className="confirm-dialog__header">
            <h2 id="sync-confirm-title">同步父待办已用时间？</h2>
            <button
              type="button"
              className="btn btn-ghost btn-icon-only confirm-dialog__close"
              onClick={handleCancelSyncSubtask}
              aria-label="取消同步"
              title="取消同步"
            >
              <IconClose size={16} />
            </button>
          </div>
          <p id="sync-confirm-desc">{pendingSyncDescription}</p>
          <div className="confirm-dialog__actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCancelSyncSubtask}
            >
              取消
            </button>
            <button
              ref={confirmDeleteButtonRef}
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleConfirmSyncSubtask}
            >
              <IconRepeat size={14} />
              同步
            </button>
          </div>
        </div>
      </section>
    </div>
  ) : null;

  const aboutDialog = aboutOpen ? (
    <div
      className="confirm-overlay"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) setAboutOpen(false);
      }}
    >
      <section
        className="confirm-dialog about-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-dialog-title"
      >
        <div className="confirm-dialog__icon about-dialog__icon" aria-hidden>
          <img src="/logo.png" alt="" draggable={false} />
        </div>
        <div className="confirm-dialog__content">
          <div className="confirm-dialog__header">
            <div>
              <h2 id="about-dialog-title">doTime</h2>
              <p className="about-dialog__summary">
                本地优先的待办、倒计时与耗时追踪工具
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon-only confirm-dialog__close"
              onClick={() => setAboutOpen(false)}
              aria-label="关闭关于 doTime"
              title="关闭"
            >
              <IconClose size={16} />
            </button>
          </div>

          <dl className="about-dialog__list">
            <div>
              <dt>版本号</dt>
              <dd>v{APP_VERSION}</dd>
            </div>
            <div>
              <dt>开发日期</dt>
              <dd>{APP_DEVELOPMENT_DATE}</dd>
            </div>
            <div>
              <dt>作者</dt>
              <dd>{APP_AUTHOR}</dd>
            </div>
            <div>
              <dt>仓库地址</dt>
              <dd>
                <button
                  type="button"
                  className="about-dialog__link"
                  onClick={() => void openExternalUrl(APP_REPOSITORY_URL)}
                >
                  {APP_REPOSITORY_URL}
                </button>
              </dd>
            </div>
            <div>
              <dt>下载地址</dt>
              <dd>
                <button
                  type="button"
                  className="about-dialog__link"
                  onClick={() => void openExternalUrl(APP_DOWNLOAD_URL)}
                >
                  {APP_DOWNLOAD_URL}
                </button>
              </dd>
            </div>
          </dl>

          <div className="confirm-dialog__actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void openExternalUrl(APP_REPOSITORY_URL)}
            >
              <IconCode size={14} />
              仓库
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void openExternalUrl(APP_DOWNLOAD_URL)}
            >
              <IconDownload size={14} />
              下载
            </button>
          </div>
        </div>
      </section>
    </div>
  ) : null;

  const deletionUndoToast = deletionUndo && trash.some(entry => entry.batchId === deletionUndo.batchId) ? (
    <div className="completion-undo deletion-undo" role="status" aria-live="polite">
      <span>{deletionUndo.label}</span>
      <button type="button" onClick={() => {
        const ids = trash.filter(entry => entry.batchId === deletionUndo.batchId).map(entry => entry.id);
        const restored = restoreTrashEntries(ids);
        setDeletionUndo(null);
        showGlobalToast(restored === ids.length ? "已撤销删除，计时保持暂停" : "部分记录需在回收站中先恢复所属待办", restored === ids.length ? "success" : "error");
      }}>撤销删除</button>
      <button type="button" aria-label="关闭删除提示" onClick={() => setDeletionUndo(null)}>关闭</button>
    </div>
  ) : null;

  if (miniMode) {
    return (
      <div className="app app--mini">
        <MiniTodoBar
          todo={miniTodo}
          index={activeMiniIndex}
          total={unfinishedTodos.length}
          liveElapsed={miniTodo ? getLiveElapsed(miniTodo) : 0}
          remaining={miniTodo ? getCountdownRemaining(miniTodo) : 0}
          onWheelNavigate={moveMiniTodo}
          onOpacityChange={changeMiniOpacity}
          autoHideEnabled={miniAutoHideEnabled}
          autoHideRevealed={miniAutoHideRevealed}
          subtasksOpen={miniSubtasksOpen}
          subtasksHovered={miniSubtasksHovered}
          onToggleAutoHide={() => void handleToggleMiniAutoHide()}
          onReveal={() => void handleRevealMiniMode()}
          onHide={() => void handleHideMiniMode()}
          onToggleSubtasks={() => void handleToggleMiniSubtasks()}
          onStart={() => {
            if (miniTodo) startTiming(miniTodo.id);
          }}
          onPause={() => {
            if (miniTodo) pauseTiming(miniTodo.id);
          }}
          onToggle={() => {
            if (miniTodo) handleToggleTodoCompletion(miniTodo);
          }}
          onRemove={() => {
            if (miniTodo) handleRemoveTodo(miniTodo.id);
          }}
          onRestore={() => void handleExitMiniMode()}
        />
        {deleteConfirmDialog}
        {deletionUndoToast}
        {batchDeleteConfirmDialog}
        {resetConfirmDialog}
        {clearAllConfirmDialog}
        {syncConfirmDialog}
        {aboutDialog}
      </div>
    );
  }

  const completionRate =
    stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;

  const renderTodoCard = (todo: Todo) => (
    <TodoItem
      itemRef={setTodoItemRef(todo.id)}
      todo={todo}
      liveElapsed={getLiveElapsed(todo)}
      remaining={getCountdownRemaining(todo)}
      isHighlighted={highlightedTodoId === todo.id}
      isDragging={draggingTodoId === todo.id}
      dropPosition={
        activeTodoDropTarget?.targetType === "todo" &&
        activeTodoDropTarget.targetId === todo.id
          ? activeTodoDropTarget.position
          : null
      }
      batchMode={!minimalMode && batchMode}
      isBatchSelected={selectedTodoIds.has(todo.id)}
      isPinned={pinnedTodoSlots.has(todo.id)}
      minimal={minimalMode}
      onStart={() => startTiming(todo.id)}
      onPause={() => pauseTiming(todo.id)}
      onStop={() => stopTiming(todo.id)}
      onToggle={() => handleToggleTodoCompletion(todo)}
      onRemove={() => handleRemoveTodo(todo.id)}
      onEdit={() => handleStartEdit(todo.id)}
      onReset={() => {
        setPendingDeleteTodoId(null);
        setPendingDeleteSubtask(null);
        setPendingResetTodoId(todo.id);
      }}
      onUpdateComment={(comment) => updateComment(todo.id, comment)}
      onUpdateImages={(images) => updateTodoImages(todo.id, images)}
      onToggleFavorite={() => toggleFavorite(todo.id)}
      onCopy={() => void copyTodoText(todo.title, "已复制待办标题")}
      onPin={() => void togglePinnedTodoWindow(todo)}
      onToggleBatchSelect={() => handleToggleBatchSelect(todo.id)}
      onAddSubtask={(parentSubtaskId) =>
        handleStartAddSubtask(todo.id, parentSubtaskId)
      }
      onEditSubtask={(subtaskId) => handleStartEditSubtask(todo.id, subtaskId)}
      onSyncSubtask={(subtaskId) => {
        setPendingDeleteTodoId(null);
        setPendingDeleteSubtask(null);
        setPendingSyncSubtask({
          todoId: todo.id,
          subtaskId,
        });
      }}
      onToggleSubtask={(subtaskId) => toggleSubtask(todo.id, subtaskId)}
      onRemoveSubtask={(subtaskId) =>
        setPendingDeleteSubtask({
          todoId: todo.id,
          subtaskId,
        })
      }
      onReorderSubtask={(draggedSubtaskId, targetSubtaskId) =>
        reorderSubtask(todo.id, draggedSubtaskId, targetSubtaskId)
      }
      onStartSubtask={(subtaskId) => startSubtaskTiming(todo.id, subtaskId)}
      onPauseSubtask={(subtaskId) => pauseSubtaskTiming(todo.id, subtaskId)}
      onStopSubtask={(subtaskId) => stopSubtaskTiming(todo.id, subtaskId)}
      onDragHandlePointerDown={handleTodoDragHandlePointerDown(todo.id)}
    />
  );

  return (
    <div className={`app app-shell ${minimalMode ? "is-minimal" : ""}`}>
      {minimalMode ? (
        <header
          className="titlebar titlebar--minimal"
          data-tauri-drag-region
          onDoubleClick={(event) => {
            if (event.target === event.currentTarget) {
              void toggleMaximizeFromTitlebar();
            }
          }}
        >
          <div className="minimal-titlebar__left">
            <DateNavigator
              value={selectedDate}
              todoSummaries={todoDateSummaries}
              onChange={setSelectedDate}
              compact
            />
            <span
              className={`minimal-progress-pill ${
                stats.timing > 0 ? "is-timing" : ""
              } ${
                stats.total > 0 && completionRate === 100 ? "is-complete" : ""
              }`}
              title={`完成进度 ${completionRate}%（${stats.done}/${stats.total}）${
                stats.totalActual > 0
                  ? ` · 今日总耗时 ${formatDurationCompact(stats.totalActual)}`
                  : ""
              }`}
            >
              <i className="minimal-progress-pill__dot" aria-hidden />
              <span>
                {stats.done}/{stats.total}
              </span>
            </span>
          </div>

          <div
            className="minimal-titlebar__drag"
            data-tauri-drag-region
            onDoubleClick={() => void toggleMaximizeFromTitlebar()}
          />

          <div ref={titlebarActionsRef} className="titlebar-actions minimal-titlebar__actions">
            {canEnterMiniMode && (
              <button
                type="button"
                className="btn btn-ghost btn-icon-only dock-toggle"
                onClick={() => void handleEnterMiniMode()}
                aria-label="进入顶部迷你模式"
                data-dock-tooltip="顶部迷你条"
              >
                <IconDockTop size={15} />
              </button>
            )}
            <button
              type="button"
              className={`btn btn-ghost btn-icon-only minimal-pin-toggle ${
                minimalAlwaysOnTop ? "is-active" : ""
              }`}
              onClick={() => void handleToggleMinimalAlwaysOnTop()}
              aria-pressed={minimalAlwaysOnTop}
              aria-label={minimalAlwaysOnTop ? "取消窗口置顶" : "窗口置顶"}
              data-dock-tooltip={minimalAlwaysOnTop ? "取消置顶" : "窗口置顶"}
            >
              {minimalAlwaysOnTop ? <IconPin size={15} /> : <IconPinOff size={15} />}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon-only minimal-mode-toggle"
              onClick={() => void handleExitMinimalMode()}
              aria-label="退出极简模式"
              data-dock-tooltip="完整模式 (Ctrl+Shift+M)"
            >
              <IconMinimalExit size={16} />
            </button>
            <DockTooltip containerRef={titlebarActionsRef} placement="bottom" />
          </div>
          <WindowControls />
        </header>
      ) : (
      <header className="titlebar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <button
            type="button"
            className="brand__title-button"
            onClick={() => setAboutOpen(true)}
            aria-label={updates.info?.hasUpdate
              ? "查看 doTime 关于信息，发现新版本"
              : "查看 doTime 关于信息"}
            title="关于 doTime"
          >
            <span className="brand__title-group">
              <img
                src="/brand/dotime-wordmark.png"
                alt="doTime"
                className="brand__wordmark"
                draggable={false}
              />
              {updates.info?.hasUpdate && (
                <span className="brand__update-badge" title={`发现新版本 v${updates.info.latestVersion}`}>
                  new
                </span>
              )}
            </span>
          </button>
        </div>

        <nav className="titlebar-nav" aria-label="主视图切换">
          <div className="view-tabs" role="tablist" aria-label="页面导航">
            <button
              type="button"
              role="tab"
              aria-selected={mainView === "todos"}
              className={`view-tab ${mainView === "todos" ? "is-active" : ""}`}
              onClick={() => {
                setMainView("todos");
                setTodoFormOpen(false);
                setEditingTodoId(null);
                setSubtaskEditorTarget(null);
              }}
              aria-label="待办列表"
              title="待办"
            >
              <IconListCheck size={15} />
              <span>待办</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainView === "statistics"}
              className={`view-tab statistics-toggle ${
                mainView === "statistics" ? "is-active" : ""
              }`}
              onClick={() => {
                setMainView((view) =>
                  view === "statistics" ? "todos" : "statistics",
                );
                setTodoFormOpen(false);
                setEditingTodoId(null);
              }}
              aria-label={mainView === "statistics" ? "返回待办" : "查看耗时统计"}
              title={mainView === "statistics" ? "返回待办" : "耗时统计"}
            >
              <IconChartBar size={15} />
              <span>统计</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainView === "plan"}
              className={`view-tab plan-toggle ${
                mainView === "plan" ? "is-active" : ""
              }`}
              onClick={() => {
                setMainView((view) => (view === "plan" ? "todos" : "plan"));
                setPlanAllTodosOpen(false);
                setTodoFormOpen(false);
                setEditingTodoId(null);
                setSubtaskEditorTarget(null);
              }}
              aria-label={mainView === "plan" ? "返回待办" : "查看计划视图"}
              title={mainView === "plan" ? "返回待办" : "计划视图"}
            >
              <IconCalendarEvent size={15} />
              <span>计划</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainView === "review"}
              className={`view-tab review-toggle ${
                mainView === "review" ? "is-active" : ""
              }`}
              onClick={() => {
                setMainView((view) => (view === "review" ? "todos" : "review"));
                setTodoFormOpen(false);
                setEditingTodoId(null);
                setSubtaskEditorTarget(null);
              }}
              aria-label={mainView === "review" ? "返回待办" : "查看日复盘"}
              title={mainView === "review" ? "返回待办" : "日复盘"}
            >
              <IconClipboardText size={15} />
              <span>复盘</span>
            </button>
          </div>
        </nav>

        <div
          ref={titlebarActionsRef}
          className="titlebar-actions"
          data-tauri-drag-region
          onDoubleClick={(event) => {
            if (event.target === event.currentTarget) {
              void toggleMaximizeFromTitlebar();
            }
          }}
        >
          <DateNavigator
            value={selectedDate}
            todoSummaries={todoDateSummaries}
            onChange={setSelectedDate}
          />
          <GlobalSearch
            todos={allTodos}
            anchorDate={selectedDate}
            todoDateSummaries={todoDateSummaries}
            onCopyText={copyTodoText}
            onSelectTodo={(todo) => {
              setSelectedDate(todo.date);
              setMainView("todos");
              setTodoFormOpen(false);
              setEditingTodoId(null);
              scrollTodoIntoView(todo.id);
              flashTodo(todo.id);
            }}
          />
          <button
            type="button"
            className="btn btn-ghost btn-icon-only minimal-mode-toggle"
            onClick={() => void handleEnterMinimalMode()}
            aria-label="进入极简模式"
            data-dock-tooltip="极简模式 (Ctrl+Shift+M)"
          >
            <IconMinimalEnter size={17} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon-only dock-toggle"
            onClick={() => void handleEnterMiniMode()}
            disabled={!canEnterMiniMode}
            aria-label={
              canEnterMiniMode
                ? "进入顶部迷你模式"
                : "暂无未完成待办，无法进入顶部迷你模式"
            }
            data-dock-tooltip={canEnterMiniMode ? "进入顶部迷你模式" : undefined}
            title={!canEnterMiniMode ? "暂无未完成待办" : undefined}
          >
            <IconDockTop size={17} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon-only theme-toggle"
            onClick={() =>
              setTheme((currentTheme) => {
                const nextTheme = toggleTheme(currentTheme);
                saveTheme(nextTheme);
                return nextTheme;
              })
            }
            aria-label={theme === "dark" ? "切换亮色" : "切换暗色"}
            data-dock-tooltip={theme === "dark" ? "切换亮色" : "切换暗色"}
          >
            {theme === "dark" ? (
              <IconThemeSun size={17} />
            ) : (
              <IconThemeMoon size={17} />
            )}
          </button>
          <DockTooltip containerRef={titlebarActionsRef} placement="bottom" />
        </div>
        <WindowControls />
      </header>
      )}

      {!minimalMode && (
      <aside ref={appDockRef} className="app-dock" aria-label="快捷工具栏">
        <div className="app-dock__group">
          <button
            type="button"
            className="app-dock__primary titlebar-add-todo"
            onClick={() => handleOpenNewTodo(true)}
            aria-label="新建待办"
            data-dock-tooltip="新建待办"
          >
            <IconPlus size={19} />
          </button>
          <span className="app-dock__divider" aria-hidden />
          <StickyNoteLauncher />
          <button
            type="button"
            className="btn btn-ghost btn-icon-only clipboard-window-toggle"
            onClick={() => void showClipboardWindow()}
            aria-label="打开剪贴板窗口"
            data-dock-tooltip="剪贴板"
          >
            <IconClipboardText size={18} />
          </button>
          <div className="favorites-menu" ref={favoritesMenuRef}>
            <button
              type="button"
              className={`btn btn-ghost btn-icon-only favorites-menu__toggle ${
                favoritesOpen ? "is-active" : ""
              }`}
              onClick={() => setFavoritesOpen((open) => !open)}
              aria-label="查看收藏待办"
              aria-expanded={favoritesOpen}
              data-dock-tooltip="收藏待办"
            >
              <IconBookmark size={18} />
            </button>
            {favoritesOpen && (
              <section className="favorites-menu__panel" aria-label="收藏待办">
                <div className="favorites-menu__header">
                  <div>
                    <strong>收藏待办</strong>
                    <span>{favoriteTodos.length} 个</span>
                  </div>
                  <button
                    type="button"
                    className="favorites-menu__clear"
                    onClick={clearFavorites}
                    disabled={favoriteTodos.length === 0}
                  >
                    取消全部收藏
                  </button>
                </div>
                <div className="favorites-menu__list">
                  {favoriteTodos.length === 0 ? (
                    <div className="favorites-menu__empty">
                      暂无收藏待办
                    </div>
                  ) : (
                    favoriteTodos.map((todo) => (
                      <FavoriteTodoCard
                        key={todo.id}
                        todo={todo}
                        liveElapsed={getLiveElapsed(todo)}
                        onSelect={() => handleSelectFavoriteTodo(todo)}
                        onRemoveFavorite={() => toggleFavorite(todo.id)}
                      />
                    ))
                  )}
                </div>
              </section>
            )}
          </div>
        </div>

        <div className="app-dock__bottom">
          <DataActions
            automaticBackup={automaticBackup}
            notice={storageNotice}
            selectedDate={selectedDate}
            selectedTodoCount={dayTodos.length}
            onExportAll={exportTodosData}
            onExportSelectedDate={exportSelectedDateData}
            onExportBackup={async () => JSON.stringify(await createAppBackup(getAppDataDocument(), templates), null, 2)}
            onRestoreBackup={(backup) => restoreAppBackup(backup, getAppDataDocument(), templates)}
            onCleanupImages={() => cleanupStoredTodoImages(imageTodos)}
          />
          <RecycleBin entries={trash} todos={allTodos} onRestore={restoreTrashEntries} onPurge={purgeTrashEntries} />
          <button
            type="button"
            className="btn btn-ghost btn-icon-only btn-delete titlebar-clear-all"
            onClick={handleOpenClearAll}
            disabled={dayTodos.length === 0}
            aria-label={
              dayTodos.length > 0 ? "删除当日全部待办" : "当日暂无待办，无法删除"
            }
            data-dock-tooltip={
              dayTodos.length > 0 ? "删除当日全部待办" : undefined
            }
            title={
              dayTodos.length === 0 ? "当日暂无待办，无法删除" : undefined
            }
          >
            <IconTrash size={17} />
          </button>
          <SettingsButton updates={updates} />
        </div>
        <DockTooltip containerRef={appDockRef} />
      </aside>
      )}

      <div className="app-workspace">
      <main
        ref={appBodyRef}
        className={`app-body ${
          mainView === "todos" && !showingEditor && !minimalMode
            ? "is-daily-todos-view"
            : ""
        } ${
          minimalMode ? "is-minimal-body" : ""
        } ${
          mainView === "plan" && planAllTodosOpen
            ? "is-plan-all-todos-view"
            : ""
        }`}
      >
        {!minimalMode && mainView === "todos" && !showingEditor && (
          <DailyPinnedTodos
            todos={dailyPinnedTodos}
            isDropTarget={dailyPinDropTarget}
            onOpen={(todo) => {
              setSelectedDate(todo.date);
              flashTodo(todo.id);
              window.setTimeout(() => scrollTodoIntoView(todo.id), 0);
            }}
            onUnpin={(id) => setDailyPinned(id, false)}
            onReorder={reorderDailyPinnedTodo}
            onDayDropTargetChange={setDailyPinnedDayDropTarget}
            onDropToDay={(id, target) => {
              void addDailyPinnedToDay(id, target).catch((error: unknown) => {
                showGlobalToast(`添加待办失败：${String(error)}`, "error");
              });
            }}
          />
        )}
        <div
          className={`app-content ${
            mainView === "statistics"
              ? "is-statistics-view"
              : mainView === "plan"
                ? "is-plan-view"
                : mainView === "review"
                  ? "is-review-view"
                  : ""
          } ${
            mainView === "plan" && planAllTodosOpen
              ? "is-plan-all-todos-view"
              : ""
          }`}
        >
          {!minimalMode && mainView === "todos" && !showingEditor && (
            <section
              className="today-overview"
              aria-label="当日概览"
            >
              <div
                className={`today-hero ${stats.timing > 0 ? "is-timing" : ""} ${
                  stats.total > 0 && completionRate === 100 ? "is-complete" : ""
                }`}
              >
                <div className="today-hero__meta">
                  <span className="today-hero__dot" aria-hidden />
                  <span className="today-hero__label">
                    {selectedDate === formatDateKey()
                      ? "今日进度"
                      : formatDisplayDate(selectedDate)}
                  </span>
                  <span className="today-hero__ratio">
                    {stats.done}/{stats.total}
                  </span>
                </div>
                <div className="today-hero__value">
                  <strong>{completionRate}</strong>
                  <span>%</span>
                </div>
                <div className="today-hero__track" aria-hidden>
                  <i style={{ width: `${completionRate}%` }} />
                </div>
              </div>

              <article className="today-metric" title="待办总数">
                <span className="today-metric__label">
                  <i className="today-metric__dot is-neutral" aria-hidden />
                  待办
                </span>
                <strong>{stats.total}</strong>
              </article>

              <article className="today-metric" title="已完成">
                <span className="today-metric__label">
                  <i className="today-metric__dot is-success" aria-hidden />
                  已完成
                </span>
                <strong>{stats.done}</strong>
              </article>

              <article
                className={`today-metric ${stats.timing > 0 ? "is-timing" : ""}`}
                title="计时中"
              >
                <span className="today-metric__label">
                  <i className="today-metric__dot is-primary" aria-hidden />
                  {stats.timing > 0 ? "计时中" : "总耗时"}
                </span>
                <strong className={stats.timing > 0 ? "" : "is-compact"}>
                  {stats.timing > 0
                    ? stats.timing
                    : stats.totalActual > 0
                      ? formatDurationCompact(stats.totalActual)
                      : "—"}
                </strong>
              </article>
            </section>
          )}
          {mainView === "statistics" ? (
            <StatisticsCenter
              todos={allTodos}
              anchorDate={selectedDate}
              period={statisticsPeriod}
              onPeriodChange={setStatisticsPeriod}
              onAnchorDateChange={setSelectedDate}
              onSelectDate={(date) => {
                setSelectedDate(date);
                setMainView("todos");
                appBodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          ) : mainView === "plan" ? (
            <PlanOverview
              todos={allTodos}
              todoDateSummaries={todoDateSummaries}
              anchorDate={selectedDate}
              period={planPeriod}
              onPeriodChange={setPlanPeriod}
              onAnchorDateChange={setSelectedDate}
              onCopyText={copyTodoText}
              onAllTodosOpenChange={setPlanAllTodosOpen}
              onSelectTodo={(todo) => {
                setPlanAllTodosOpen(false);
                setSelectedDate(todo.date);
                setMainView("todos");
                setTodoFormOpen(false);
                setEditingTodoId(null);
                setSubtaskEditorTarget(null);
                scrollTodoIntoView(todo.id);
                flashTodo(todo.id);
              }}
              onSelectDate={(date) => {
                setSelectedDate(date);
                setMainView("todos");
                appBodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          ) : mainView === "review" ? (
            <DailyReview
              todos={allTodos}
              date={selectedDate}
              getLiveElapsed={getLiveElapsed}
              onSelectTodo={(todo) => {
                setSelectedDate(todo.date);
                setMainView("todos");
                setTodoFormOpen(false);
                setEditingTodoId(null);
                setSubtaskEditorTarget(null);
                scrollTodoIntoView(todo.id);
                flashTodo(todo.id);
              }}
            />
          ) : subtaskEditorTarget ? (
            <TodoEditorForm
              draftKey={`subtask:${subtaskEditorTarget.todoId}:${subtaskEditorTarget.mode === "edit" ? `edit:${subtaskEditorTarget.subtaskId}` : `add:${subtaskEditorTarget.parentSubtaskId ?? "root"}`}`}
              key={`${subtaskEditorTarget.todoId}-${
                subtaskEditorTarget.mode === "edit"
                  ? subtaskEditorTarget.subtaskId
                  : subtaskEditorTarget.parentSubtaskId ?? "root"
              }`}
              initialDraft={getSubtaskEditorDraft(
                subtaskEditorTarget,
                dayTodos,
                selectedDate,
              )}
              title={subtaskEditorTarget.mode === "edit" ? "编辑子待办" : "新增子待办"}
              titleIcon={
                subtaskEditorTarget.mode === "edit" ? (
                  <IconPencil size={18} />
                ) : (
                  <IconPlus size={18} />
                )
              }
              submitLabel={
                subtaskEditorTarget.mode === "edit" ? "保存修改" : "添加子待办"
              }
              className="todo-form card"
              showImages={false}
              autoFocus
              onSubmit={handleSubmitSubtask}
              onCancel={() => setSubtaskEditorTarget(null)}
              todoDateSummaries={todoDateSummaries}
            />
          ) : editingTodo ? (
            <TodoEditorForm
              key={editingTodo.id}
              draftKey={`edit:${editingTodo.id}`}
              initialDraft={{
                title: editingTodo.title,
                date: editingTodo.date,
                taskTime: formatClockTime(editingTodo.createdAt),
                comment: editingTodo.comment ?? "",
                subtaskTitles: "",
                images: editingTodo.images ?? [],
                urgency: editingTodo.urgency,
                plannedSeconds:
                  editingTodo.plannedSeconds > 0
                    ? editingTodo.plannedSeconds
                    : 25 * 60,
                countdownEnabled: editingTodo.countdownEnabled,
                countdownOnlyEnabled: Boolean(editingTodo.countdownOnlyEnabled),
                reminderEnabled: editingTodo.reminderEnabled,
                reminderTime: editingTodo.reminderTime,
                recordTimeEnabled: editingTodo.recordTimeEnabled,
                recurrence: editingTodo.recurrence,
                recurrenceEditScope: "series",
              }}
              title="编辑待办"
              titleIcon={<IconPencil size={18} />}
              submitLabel="保存修改"
              className="todo-form card"
              todoId={editingTodo.id}
              autoFocus
              onSubmit={handleSubmitEdit}
              onCancel={() => setEditingTodoId(null)}
              todoDateSummaries={todoDateSummaries}
            />
          ) : (
            <TodoForm
              onAdd={handleAddTodoDraft}
              open={todoFormOpen}
              selectedDate={selectedDate}
              todoDateSummaries={todoDateSummaries}
              onOpenChange={handleOpenNewTodo}
              templates={templates}
              templateNotice={templateNotice}
              onAddTemplate={addTemplate}
              onRenameTemplate={renameTemplate}
              onRemoveTemplate={removeTemplate}
              onMoveTemplate={moveTemplate}
            />
          )}

          {mainView === "todos" && !showingEditor && (
            <>
              <QuickTodoForm
                key={selectedDate}
                date={selectedDate}
                onAdd={handleAddTodoDraft}
                minimal={minimalMode}
                onOpenFullForm={
                  minimalMode ? () => handleOpenNewTodo(true) : undefined
                }
              />
              <section
                className={`todo-list ${
                  minimalMode ? "is-minimal" : ""
                } ${
                  draggingTodoId != null ? "is-dragging" : ""
                } ${dailyPinnedDayDropTarget ? "is-pinned-drop-target" : ""}`}
                data-daily-todo-list
                aria-label="当前日期待办列表"
              >
                {dayTodos.length === 0 ? (
                  <div className={`empty-state card ${minimalMode ? "is-minimal" : ""}`}>
                    {!minimalMode && (
                      <img
                        src="/logo.png"
                        alt=""
                        className="empty-state__logo"
                        draggable={false}
                      />
                    )}
                    <h2>这一天还没有待办</h2>
                    <p>
                      {dailyPinnedDayDropTarget
                        ? "松手即可添加固定待办"
                        : minimalMode
                          ? "在上方输入任务按 Enter 添加，或点右侧 + 设置倒计时与提醒。"
                          : "在上方输入任务，按 Enter 添加；需要提醒或倒计时，可点击左侧 + 新建待办。"}
                    </p>
                  </div>
                ) : minimalMode ? (
                  <>
                    {minimalTimeline.activeItems.length === 0 ? (
                      <div className="minimal-all-done" role="status">
                        <IconCircleCheck size={16} />
                        <span>
                          今日待办已全部完成（{stats.done}/{stats.total}）
                        </span>
                      </div>
                    ) : (
                      minimalTimeline.activeItems.map((item) => {
                        if (item.type === "category") {
                          return (
                            <TodoCategoryDividerRow
                              key={item.divider.id}
                              divider={item.divider}
                              dropPosition={
                                activeTodoDropTarget?.targetType === "category" &&
                                activeTodoDropTarget.targetId === item.divider.id
                                  ? activeTodoDropTarget.position
                                  : null
                              }
                              onRename={(title) =>
                                updateCategoryDivider(item.divider.id, title)
                              }
                              onRemove={() => removeCategoryDivider(item.divider.id)}
                            />
                          );
                        }

                        return (
                          <div key={item.todo.id} className="todo-timeline-group">
                            {renderTodoCard(item.todo)}
                          </div>
                        );
                      })
                    )}

                    {minimalTimeline.completedTodos.length > 0 && (
                      <section
                        className="minimal-completed"
                        aria-label="已完成待办"
                      >
                        <button
                          type="button"
                          className="minimal-completed__toggle"
                          onClick={() =>
                            setMinimalCompletedExpanded((expanded) => !expanded)
                          }
                          aria-expanded={minimalCompletedExpanded}
                        >
                          {minimalCompletedExpanded ? (
                            <IconChevronDown size={14} />
                          ) : (
                            <IconChevronRight size={14} />
                          )}
                          <span>已完成</span>
                          <em>{minimalTimeline.completedTodos.length}</em>
                        </button>
                        {minimalCompletedExpanded && (
                          <div className="minimal-completed__list">
                            {minimalTimeline.completedTodos.map((todo) => (
                              <div key={todo.id} className="todo-timeline-group">
                                {renderTodoCard(todo)}
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    )}
                  </>
                ) : (
                  dayTimelineItems.map((item, index) => {
                    const nextItem = dayTimelineItems[index + 1];
                    if (item.type === "category") {
                      return (
                        <TodoCategoryDividerRow
                          key={item.divider.id}
                          divider={item.divider}
                          dropPosition={
                            activeTodoDropTarget?.targetType === "category" &&
                            activeTodoDropTarget.targetId === item.divider.id
                              ? activeTodoDropTarget.position
                              : null
                          }
                          onRename={(title) =>
                            updateCategoryDivider(item.divider.id, title)
                          }
                          onRemove={() => removeCategoryDivider(item.divider.id)}
                        />
                      );
                    }

                    const todo = item.todo;
                    const insertTarget =
                      nextItem?.type === "todo"
                        ? {
                            beforeTodoId: todo.id,
                            afterTodoId: nextItem.todo.id,
                          }
                        : null;
                    const insertActive =
                      insertTarget != null &&
                      categoryInsertTarget?.beforeTodoId ===
                        insertTarget.beforeTodoId &&
                      categoryInsertTarget.afterTodoId ===
                        insertTarget.afterTodoId;

                    return (
                      <div key={todo.id} className="todo-timeline-group">
                        {renderTodoCard(todo)}
                        {insertTarget && (
                          <TodoCategoryInsertRow
                            active={insertActive}
                            draft={categoryDraft}
                            onStart={() => {
                              setCategoryDraft("");
                              setCategoryInsertTarget(insertTarget);
                            }}
                            onDraftChange={setCategoryDraft}
                            onSubmit={handleSubmitCategoryInsert}
                            onCancel={handleCancelCategoryInsert}
                          />
                        )}
                      </div>
                    );
                  })
                )}
              </section>
            </>
          )}
        </div>
        {mainView === "todos" &&
          !showingEditor &&
          dayTodos.length > 0 &&
          hasBodyOverflow && (
          <button
            type="button"
            className="btn btn-ghost btn-icon-only todo-scroll-top"
            onClick={handleScrollToTop}
            aria-label="回到顶部"
            title="回到顶部"
          >
            <IconChevronUp size={18} />
          </button>
        )}
        {!minimalMode && mainView === "todos" && !showingEditor && dayTodos.length > 0 && (
          <div
            className={`batch-actions ${batchMenuOpen ? "is-open" : ""} ${
              batchMode ? "is-active" : ""
            }`}
          >
            {batchMenuOpen && (
              <section className="batch-actions__panel" aria-label="批量操作">
                <div className="batch-actions__header">
                  <div>
                    <strong>批量操作</strong>
                    <span>
                      已选择 {selectedCount} / {dayTodos.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon-only batch-actions__close"
                    onClick={handleExitBatchMode}
                    aria-label="退出批量操作"
                    title="退出批量操作"
                  >
                    <IconClose size={15} />
                  </button>
                </div>

                <div className="batch-actions__select-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleSelectAllDayTodos}
                    disabled={selectedCount === dayTodos.length}
                  >
                    全选
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleClearBatchSelection}
                    disabled={selectedCount === 0}
                  >
                    清空选择
                  </button>
                </div>

                <div className="batch-actions__date">
                  <span className="batch-actions__date-label">
                    <IconCalendarEvent size={14} />
                    移动到日期
                  </span>
                  <div className="batch-actions__date-nav">
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon-only"
                      onClick={() =>
                        setBatchMoveDate((date) => shiftDateKey(date, -1))
                      }
                      aria-label="移动到前一天"
                      title="前一天"
                    >
                      <IconChevronLeft size={17} />
                    </button>
                    <button
                      type="button"
                      className="batch-actions__date-current"
                      onClick={() => setBatchMoveCalendarOpen((open) => !open)}
                      aria-label="选择移动日期"
                      aria-expanded={batchMoveCalendarOpen}
                      aria-haspopup="dialog"
                      title="选择移动日期"
                    >
                      <IconCalendarEvent size={14} />
                      <span>{formatDisplayDate(batchMoveDate)}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon-only"
                      onClick={() =>
                        setBatchMoveDate((date) => shiftDateKey(date, 1))
                      }
                      aria-label="移动到后一天"
                      title="后一天"
                    >
                      <IconChevronRight size={17} />
                    </button>
                    {batchMoveCalendarOpen && (
                      <CalendarPopover
                        value={batchMoveDate}
                        todoSummaries={todoDateSummaries}
                        onSelect={(date) => {
                          setBatchMoveDate(date);
                          setBatchMoveCalendarOpen(false);
                        }}
                      />
                    )}
                  </div>
                </div>

                <div className="batch-actions__commands">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleBatchMoveQuick(1)}
                    disabled={selectedCount === 0}
                  >
                    <IconCalendarEvent size={14} />
                    明天
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleBatchMoveQuick(7)}
                    disabled={selectedCount === 0}
                  >
                    <IconCalendarEvent size={14} />
                    下周
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleBatchComplete}
                    disabled={selectedCount === 0}
                  >
                    <IconCircleCheck size={14} />
                    批量完成
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleBatchMove}
                    disabled={selectedCount === 0 || !batchMoveDate}
                  >
                    <IconCalendarEvent size={14} />
                    移动日期
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleBatchFavorite}
                    disabled={selectedCount === 0}
                  >
                    <IconBookmark size={14} />
                    {selectedAllFavorite ? "批量取消收藏" : "批量收藏"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleBatchPin}
                    disabled={selectedCount === 0}
                  >
                    {selectedAllPinned ? <IconPinOff size={14} /> : <IconDockTop size={14} />}
                    {selectedAllPinned ? "批量取消固定" : "批量固定"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleBatchCopy}
                    disabled={selectedCount === 0}
                  >
                    <IconClipboardText size={14} />
                    批量复制
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setPendingBatchAction("delete")}
                    disabled={selectedCount === 0}
                  >
                    <IconTrash size={14} />
                    批量删除
                  </button>
                </div>
              </section>
            )}
            <button
              type="button"
              className="batch-actions__toggle"
              onClick={handleToggleBatchMenu}
              aria-expanded={batchMenuOpen}
              aria-label="打开批量操作"
              title="批量操作"
            >
              <IconListCheck size={18} />
              <span>{batchMode ? selectedCount : "批量"}</span>
            </button>
          </div>
        )}
        {!minimalMode && mainView === "todos" && !showingEditor && pinnedTodoSlots.size > 0 && (
          <div className="pinned-clear-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm pinned-clear-actions__button"
              onClick={clearAllPinnedTodos}
              aria-label={`取消全部固定（${pinnedTodoSlots.size} 个）`}
              title={`取消全部固定（${pinnedTodoSlots.size} 个）`}
            >
              <IconPinOff size={15} />
              <span>取消全部固定</span>
              <em>{pinnedTodoSlots.size}</em>
            </button>
          </div>
        )}
      </main>
      </div>
      {globalToast && (
        <div
          className={`global-toast ${
            globalToast.kind === "error" ? "is-error" : "is-success"
          }`}
          role="status"
          aria-live="polite"
        >
          {globalToast.message}
        </div>
      )}
      {deleteConfirmDialog}
      {todoDragPreview && (
        <div
          className="todo-drag-preview"
          style={{
            left: todoDragPreview.x,
            top: todoDragPreview.y,
            width: todoDragPreview.width,
            height: todoDragPreview.height,
          }}
          aria-hidden
          dangerouslySetInnerHTML={{ __html: todoDragPreview.html }}
        />
      )}
      {deletionUndoToast}
      {completionUndo && (
        <div className="completion-undo" role="status" aria-live="polite">
          <span>已完成「{completionUndo.title}」</span>
          <button type="button" onClick={handleUndoCompletion}>
            撤销
          </button>
        </div>
      )}
      {batchDeleteConfirmDialog}
      {resetConfirmDialog}
      {clearAllConfirmDialog}
      {syncConfirmDialog}
      {aboutDialog}
    </div>
  );
}

export default App;
