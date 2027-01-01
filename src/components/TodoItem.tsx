import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { createPortal } from "react-dom";
import type { Todo, TodoImage, TodoSubtask } from "../types";
import { RECURRENCE_LABELS, URGENCY_LABELS } from "../types";
import {
  formatClockTime,
  formatDateKey,
  formatDisplayDate,
  formatDuration,
  formatDurationHuman,
} from "../utils/time";
import { getReminderDueAt } from "../utils/reminders";
import {
  IconBell,
  IconBookmark,
  IconCheck,
  IconClipboardText,
  IconClock,
  IconClockHour4,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconFlame,
  IconGripVertical,
  IconMessageCircle,
  IconPencil,
  IconPin,
  IconPhoto,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRepeat,
  IconTrash,
} from "./icons";
import { useTodoImageSrc } from "../hooks/useTodoImageSrc";
import { MAX_TODO_IMAGES } from "../utils/todoImages";
import { TaskActionMenu } from "./TaskActionMenu";
import { TodoTitleButton } from "./TodoTitleButton";

interface TodoItemProps {
  todo: Todo;
  liveElapsed: number;
  remaining: number;
  isHighlighted?: boolean;
  isDragging?: boolean;
  dropPosition?: "before" | "after" | null;
  batchMode?: boolean;
  isBatchSelected?: boolean;
  isPinned?: boolean;
  minimal?: boolean;
  itemRef?: (node: HTMLElement | null) => void;
  onStart: () => void;
  onPause: () => void;
  onStop: () => void;
  onToggle: () => void;
  onRemove: () => void;
  onEdit: () => void;
  onReset: () => void;
  onUpdateComment: (comment: string) => void;
  onUpdateImages: (images: TodoImage[]) => void;
  onToggleFavorite: () => void;
  onCopy: () => void;
  onPin: () => void;
  onToggleBatchSelect?: () => void;
  onAddSubtask: (parentSubtaskId: string | null) => void;
  onEditSubtask: (subtaskId: string) => void;
  onSyncSubtask: (subtaskId: string) => void;
  onToggleSubtask: (subtaskId: string) => void;
  onRemoveSubtask: (subtaskId: string) => void;
  onReorderSubtask: (draggedSubtaskId: string, targetSubtaskId: string) => void;
  onStartSubtask: (subtaskId: string) => void;
  onPauseSubtask: (subtaskId: string) => void;
  onStopSubtask: (subtaskId: string) => void;
  onDragHandlePointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
}

function formatReminderMeta(dateKey: string, time: string) {
  const today = formatDateKey();
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = formatDateKey(tomorrowDate);

  if (dateKey === today) return time;
  if (dateKey === tomorrow) return `明天 ${time}`;
  return `${formatDisplayDate(dateKey)} ${time}`;
}

function TodoImageLightbox({
  todoId,
  images,
  activeIndex,
  onNavigate,
  onRemoveCurrent,
  onClose,
}: {
  todoId: string;
  images: readonly TodoImage[];
  activeIndex: number;
  onNavigate: (direction: -1 | 1) => void;
  onRemoveCurrent: () => void;
  onClose: () => void;
}) {
  const image = images[activeIndex];
  const src = useTodoImageSrc(todoId, image);
  const [imageFailed, setImageFailed] = useState(false);
  const hasMultipleImages = images.length > 1;

  useEffect(() => {
    setImageFailed(false);
  }, [src]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (!hasMultipleImages) return;
      if (event.key === "ArrowLeft") onNavigate(-1);
      if (event.key === "ArrowRight") onNavigate(1);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hasMultipleImages, onClose, onNavigate]);

  return (
    <div
      className="todo-image-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={image.name}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        className="todo-image-lightbox__close"
        onClick={onClose}
        aria-label="关闭图片预览"
      >
        <IconClose size={14} />
      </button>
      <button
        type="button"
        className="todo-image-lightbox__delete"
        onClick={onRemoveCurrent}
        aria-label="删除当前图片"
        title="删除当前图片"
      >
        <IconTrash size={14} />
      </button>
      {hasMultipleImages && (
        <>
          <button
            type="button"
            className="todo-image-lightbox__nav todo-image-lightbox__nav--prev"
            onClick={() => onNavigate(-1)}
            aria-label="查看上一张图片"
            title="上一张"
          >
            <IconChevronLeft size={22} />
          </button>
          <button
            type="button"
            className="todo-image-lightbox__nav todo-image-lightbox__nav--next"
            onClick={() => onNavigate(1)}
            aria-label="查看下一张图片"
            title="下一张"
          >
            <IconChevronRight size={22} />
          </button>
        </>
      )}
      {src && !imageFailed ? (
        <img
          src={src}
          alt={image.name}
          className="todo-image-lightbox__image"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="todo-image-lightbox__fallback" role="img" aria-label="图片加载失败">
          <IconPhoto size={36} />
        </div>
      )}
      <div className="todo-image-lightbox__caption">
        {hasMultipleImages ? `${activeIndex + 1}/${images.length} · ` : ""}
        {image.name}
      </div>
    </div>
  );
}

function TodoImageThumb({
  todoId,
  image,
  onClick,
  decorative = false,
}: {
  todoId: string;
  image: TodoImage;
  onClick?: () => void;
  decorative?: boolean;
}) {
  const src = useTodoImageSrc(todoId, image);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [src]);

  const content = src && !imageFailed ? (
    <img
      src={src}
      alt=""
      className="todo-item__image"
      draggable={false}
      onError={() => setImageFailed(true)}
    />
  ) : (
    <span className="todo-item__image-fallback" aria-hidden>
      <IconPhoto size={18} />
    </span>
  );

  if (decorative) {
    return (
      <span className="todo-item__image-btn" aria-hidden>
        {content}
      </span>
    );
  }

  return (
    <button
      type="button"
      className="todo-item__image-btn"
      onClick={onClick}
      aria-label={`查看图片 ${image.name}`}
      title="点击放大查看"
    >
      {content}
    </button>
  );
}

function getSubtaskStats(subtasks: readonly TodoSubtask[] = []) {
  let total = 0;
  let done = 0;
  for (const subtask of subtasks) {
    total += 1;
    if (subtask.completed) done += 1;
    for (const child of subtask.children) {
      total += 1;
      if (child.completed) done += 1;
    }
  }
  return { total, done };
}

function getDirectSubtaskStats(subtasks: readonly TodoSubtask[] = []) {
  return {
    total: subtasks.length,
    done: subtasks.filter((subtask) => subtask.completed).length,
  };
}

function getSubtaskLiveElapsed(subtask: TodoSubtask): number {
  if (subtask.isTiming && subtask.timingStartedAt != null) {
    return (
      subtask.elapsedSeconds +
      Math.floor((Date.now() - subtask.timingStartedAt) / 1000)
    );
  }
  return subtask.elapsedSeconds;
}

type SubtaskDragState = {
  pointerId: number;
  draggedId: string;
  lastTargetId: string | null;
};

function SubtaskRow({
  subtask,
  depth,
  countdownSyncEnabled,
  collapsedIds,
  onStartAdd,
  onStartEdit,
  onSync,
  draggingSubtaskId,
  onToggleCollapse,
  onToggle,
  onRemove,
  onDragHandlePointerDown,
  onStart,
  onPause,
  onStop,
}: {
  subtask: TodoSubtask;
  depth: 1 | 2;
  countdownSyncEnabled: boolean;
  collapsedIds: ReadonlySet<string>;
  onStartAdd: (parentId: string | null) => void;
  onStartEdit: (id: string) => void;
  onSync: (id: string) => void;
  draggingSubtaskId: string | null;
  onToggleCollapse: (id: string) => void;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  onDragHandlePointerDown: (
    id: string,
  ) => (event: PointerEvent<HTMLButtonElement>) => void;
  onStart: (id: string) => void;
  onPause: (id: string) => void;
  onStop: (id: string) => void;
}) {
  const childStats = getDirectSubtaskStats(subtask.children);
  const childrenCollapsed = collapsedIds.has(subtask.id);
  const liveElapsed = getSubtaskLiveElapsed(subtask);
  const countdownEnabled = subtask.countdownEnabled && subtask.plannedSeconds > 0;
  const subtaskOvertime = countdownEnabled && liveElapsed > subtask.plannedSeconds;
  const subtaskProgress = countdownEnabled
    ? Math.min(100, (liveElapsed / subtask.plannedSeconds) * 100)
    : 0;
  const statusLabel = subtask.completed
    ? "已完成"
    : subtaskOvertime
      ? "已超时"
      : subtask.isTiming
        ? "进行中"
        : "待开始";
  const showRecordElapsed = liveElapsed > 0 || subtask.isTiming;

  return (
    <li
      className={`todo-subtask todo-subtask--level-${depth} ${
        draggingSubtaskId === subtask.id ? "is-dragging" : ""
      }`}
      data-subtask-id={subtask.id}
    >
      <div className="todo-subtask__row">
        <span className="todo-subtask__branch" aria-hidden />
        <button
          type="button"
          className={`check-btn todo-subtask__check ${
            subtask.completed ? "is-checked" : ""
          }`}
          onClick={() => onToggle(subtask.id)}
          aria-label={subtask.completed ? "标记子待办未完成" : "标记子待办完成"}
          title={subtask.completed ? "标记未完成" : "标记完成"}
        >
          {subtask.completed ? <IconCheck size={11} /> : null}
        </button>

        <>
          <div className="todo-subtask__main">
            <TodoTitleButton
              title={subtask.title}
              className={`todo-subtask__title urgency-title--${subtask.urgency} ${
                subtask.completed ? "is-completed" : ""
              }`}
              onClick={() => onToggle(subtask.id)}
            />
            <span
              className={`urgency-icon urgency-icon--${subtask.urgency} todo-subtask__urgency-icon`}
              title={`紧急程度：${URGENCY_LABELS[subtask.urgency]}`}
              aria-label={`紧急程度：${URGENCY_LABELS[subtask.urgency]}`}
            >
              <IconFlame size={13} />
            </span>
            {!subtask.completed && (subtask.isTiming || subtaskOvertime) && (
              <span
                className={`status-badge status-badge--${
                  subtaskOvertime
                    ? "overtime"
                    : subtask.isTiming
                      ? "active"
                      : "idle"
                } todo-subtask__status`}
              >
                {statusLabel}
              </span>
            )}
            {depth === 1 && childStats.total > 0 && (
              <button
                type="button"
                className="todo-subtask__child-progress"
                onClick={() => onToggleCollapse(subtask.id)}
                aria-expanded={!childrenCollapsed}
                title={childrenCollapsed ? "展开子待办" : "折叠子待办"}
              >
                {childrenCollapsed ? (
                  <IconChevronRight size={12} />
                ) : (
                  <IconChevronDown size={12} />
                )}
                <span className="todo-progress-count">{`${childStats.done}/${childStats.total}`}</span>
              </button>
            )}
          </div>
          <span className="todo-subtask__elapsed">
            {countdownEnabled ? (
              <>
                <span className="todo-subtask__time-item">
                  <IconClock size={12} />
                  <span className="todo-subtask__time-label">计划</span>
                  {formatDuration(subtask.plannedSeconds)}
                </span>
                <span className="todo-subtask__time-item">
                  <IconClockHour4 size={12} />
                  <span className="todo-subtask__time-label">已用</span>
                  {formatDuration(liveElapsed)}
                </span>
              </>
            ) : (
              showRecordElapsed && (
                <>
                  <IconClockHour4 size={12} />
                  {formatDuration(liveElapsed)}
                </>
              )
            )}
          </span>
          <div className="todo-subtask__actions">
            <button
              type="button"
              className="todo-subtask__sort"
              onPointerDown={onDragHandlePointerDown(subtask.id)}
              aria-label="拖拽排序子待办"
              title="长按拖拽排序"
            >
              <IconGripVertical size={14} />
            </button>
            <button
              type="button"
              onClick={() => onStartEdit(subtask.id)}
              aria-label="编辑子待办"
              title="编辑"
            >
              <IconPencil size={14} />
            </button>
            {subtask.recordTimeEnabled && !subtask.completed && !subtask.isTiming && (
              <button
                type="button"
                className="todo-subtask__timer-action"
                onClick={() => onStart(subtask.id)}
                aria-label="开始子待办计时"
                title="开始计时"
              >
                <IconPlayerPlay size={14} />
              </button>
            )}
            {subtask.isTiming && (
              <button
                type="button"
                className="todo-subtask__timer-action"
                onClick={() => onPause(subtask.id)}
                aria-label="暂停子待办计时"
                title="暂停计时"
              >
                <IconPlayerPause size={14} />
              </button>
            )}
            <TaskActionMenu
              label="子待办更多操作"
              actions={[
                ...(depth === 1 ? [{ label: "添加下级子待办", icon: <IconPlus size={16} />, onSelect: () => onStartAdd(subtask.id) }] : []),
                ...(countdownSyncEnabled && !subtask.completed ? [{ label: "同步父待办已用时间", icon: <IconRepeat size={16} />, onSelect: () => onSync(subtask.id) }] : []),
                ...(subtask.isTiming ? [{ label: "结束子待办计时", icon: <IconPlayerStop size={16} />, onSelect: () => onStop(subtask.id) }] : []),
                { label: "删除子待办", icon: <IconTrash size={16} />, onSelect: () => onRemove(subtask.id), danger: true, separator: true },
              ]}
            />
          </div>
        </>
      </div>

      {countdownEnabled && liveElapsed > 0 && (
        <div className="progress-bar todo-subtask__progress" aria-hidden>
          <div
            className="progress-bar__fill"
            style={{ width: `${subtaskProgress}%` }}
          />
        </div>
      )}

      {depth === 1 && subtask.children.length > 0 && !childrenCollapsed && (
        <ol className="todo-subtasks__children">
          {subtask.children.map((child) => (
            <SubtaskRow
              key={child.id}
              subtask={child}
              depth={2}
              countdownSyncEnabled={countdownSyncEnabled}
              collapsedIds={collapsedIds}
              onStartAdd={onStartAdd}
              onStartEdit={onStartEdit}
              onSync={onSync}
              draggingSubtaskId={draggingSubtaskId}
              onToggleCollapse={onToggleCollapse}
              onToggle={onToggle}
              onRemove={onRemove}
              onDragHandlePointerDown={onDragHandlePointerDown}
              onStart={onStart}
              onPause={onPause}
              onStop={onStop}
            />
          ))}
        </ol>
      )}
    </li>
  );
}

export function TodoItem({
  todo,
  liveElapsed,
  remaining,
  isHighlighted = false,
  isDragging = false,
  dropPosition = null,
  batchMode = false,
  isBatchSelected = false,
  isPinned = false,
  minimal = false,
  itemRef,
  onStart,
  onPause,
  onStop,
  onToggle,
  onRemove,
  onEdit,
  onReset,
  onUpdateComment,
  onUpdateImages,
  onToggleFavorite,
  onCopy,
  onPin,
  onToggleBatchSelect,
  onAddSubtask,
  onEditSubtask,
  onSyncSubtask,
  onToggleSubtask,
  onRemoveSubtask,
  onReorderSubtask,
  onStartSubtask,
  onPauseSubtask,
  onStopSubtask,
  onDragHandlePointerDown,
}: TodoItemProps) {
  const [detailsExpanded, setDetailsExpanded] = useState(isHighlighted);
  const [subtasksCollapsed, setSubtasksCollapsed] = useState(
    () => minimal && !isHighlighted,
  );
  const [minimalCommentOpen, setMinimalCommentOpen] = useState(false);
  const [collapsedSubtaskIds, setCollapsedSubtaskIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [commentEditorOpen, setCommentEditorOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState(todo.comment ?? "");
  const countdownEnabled = todo.countdownEnabled;
  const countdownOnlyEnabled = Boolean(
    countdownEnabled && todo.countdownOnlyEnabled,
  );
  const timeTrackingEnabled = countdownEnabled || todo.recordTimeEnabled;
  const countdownSyncEnabled = countdownEnabled && todo.plannedSeconds > 0;
  const reminderEnabled = todo.reminderEnabled && Boolean(todo.reminderTime);
  const subtasks = todo.subtasks ?? [];
  const subtaskDragStateRef = useRef<SubtaskDragState | null>(null);
  const [draggingSubtaskId, setDraggingSubtaskId] = useState<string | null>(null);
  const subtaskStats = useMemo(() => getSubtaskStats(subtasks), [subtasks]);
  const showSubtasks = subtasks.length > 0;
  const statusLabel = todo.completed
    ? "已完成"
    : todo.isTiming
    ? "进行中"
    : "待开始";

  const progress =
    countdownEnabled && todo.plannedSeconds > 0
      ? Math.min(100, (liveElapsed / todo.plannedSeconds) * 100)
      : 0;

  const overtime =
    countdownEnabled && liveElapsed > todo.plannedSeconds && todo.isTiming;
  const createdTime = formatClockTime(todo.createdAt);
  const completedAt = todo.completedAt;
  const completedTime = todo.completedAt != null ? formatClockTime(todo.completedAt) : null;
  const todoImages = todo.images ?? [];
  const imageListRef = useRef<HTMLDivElement | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState<number | null>(null);
  const [imagesExpanded, setImagesExpanded] = useState(false);
  const [imagesPinned, setImagesPinned] = useState(false);
  const imagesRootRef = useRef<HTMLDivElement | null>(null);
  const visibleImages = todoImages.slice(0, MAX_TODO_IMAGES);
  const hasMultipleImages = visibleImages.length > 1;
  const stackedPreviewImages = visibleImages.slice(0, 4);
  const showExpandedImages = hasMultipleImages && (imagesExpanded || imagesPinned);
  const reminderDueAt = getReminderDueAt(todo);
  const reminderFired =
    reminderDueAt != null &&
    todo.reminderLastFiredAt != null &&
    todo.reminderLastFiredAt >= reminderDueAt;
  const todoComment = todo.comment?.trim() ?? "";
  const detailsCollapsed = todo.completed && !detailsExpanded && !commentEditorOpen;
  const hasDetails = showSubtasks || todoImages.length > 0 || Boolean(todoComment) || countdownEnabled || reminderEnabled || Boolean(todo.recurrence);
  const subtasksVisible = showSubtasks && !subtasksCollapsed && !detailsCollapsed;

  useEffect(() => {
    setDetailsExpanded(false);
  }, [todo.completed]);

  useEffect(() => {
    setSubtasksCollapsed(minimal);
    if (!minimal) setMinimalCommentOpen(false);
  }, [minimal]);

  useEffect(() => {
    if (isHighlighted) {
      setDetailsExpanded(true);
      setSubtasksCollapsed(false);
    }
  }, [isHighlighted]);

  const handleOpenCommentEditor = () => {
    setCommentDraft(todo.comment ?? "");
    setCommentEditorOpen(true);
  };

  const handleCancelComment = () => {
    setCommentDraft(todo.comment ?? "");
    setCommentEditorOpen(false);
  };

  const handleSaveComment = () => {
    onUpdateComment(commentDraft);
    setCommentEditorOpen(false);
  };

  useEffect(() => {
    if (!imagesPinned) return;
    const handlePointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && imagesRootRef.current?.contains(target)) return;
      setImagesPinned(false);
      setImagesExpanded(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setImagesPinned(false);
      setImagesExpanded(false);
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [imagesPinned]);

  useEffect(() => {
    if (detailsCollapsed || !hasMultipleImages) {
      setImagesPinned(false);
      setImagesExpanded(false);
    }
  }, [detailsCollapsed, hasMultipleImages]);

  useEffect(() => {
    const container = imageListRef.current;
    if (container == null) return;

    const handleImageWheel = (event: globalThis.WheelEvent) => {
      // 使用非 passive 原生监听，确保首页主滚动容器不会接收到这个滚轮事件。
      event.preventDefault();
      event.stopPropagation();

      const maxScrollLeft = container.scrollWidth - container.clientWidth;
      if (maxScrollLeft <= 0) return;

      const delta =
        Math.abs(event.deltaY) >= Math.abs(event.deltaX)
          ? event.deltaY
          : event.deltaX;
      if (delta === 0) return;

      container.scrollLeft = Math.max(
        0,
        Math.min(maxScrollLeft, container.scrollLeft + delta),
      );
    };

    container.addEventListener("wheel", handleImageWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleImageWheel);
  }, [visibleImages.length, detailsCollapsed, showExpandedImages]);

  const activeImage =
    activeImageIndex == null ? null : todoImages[activeImageIndex] ?? null;

  const navigateActiveImage = (direction: -1 | 1) => {
    if (todoImages.length <= 1) return;
    setActiveImageIndex((current) => {
      const index = current ?? 0;
      return (index + direction + todoImages.length) % todoImages.length;
    });
  };

  const removeActiveImage = () => {
    if (activeImageIndex == null) return;
    const visibleImages = todoImages.slice(0, MAX_TODO_IMAGES);
    const nextImages = visibleImages.filter((_, index) => index !== activeImageIndex);
    onUpdateImages(nextImages);
    if (nextImages.length === 0) {
      setActiveImageIndex(null);
      return;
    }
    setActiveImageIndex(Math.min(activeImageIndex, nextImages.length - 1));
  };

  const finishSubtaskDrag = () => {
    window.removeEventListener("pointermove", handleSubtaskDragMove);
    window.removeEventListener("pointerup", handleSubtaskDragEnd);
    window.removeEventListener("pointercancel", handleSubtaskDragEnd);
    subtaskDragStateRef.current = null;
    setDraggingSubtaskId(null);
  };

  const handleSubtaskDragMove = (event: globalThis.PointerEvent) => {
    const dragState = subtaskDragStateRef.current;
    if (!dragState || event.pointerId !== dragState.pointerId) return;

    event.preventDefault();
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const targetItem = target?.closest<HTMLElement>("[data-subtask-id]");
    const targetId = targetItem?.dataset.subtaskId;
    if (
      !targetId ||
      targetId === dragState.draggedId ||
      targetId === dragState.lastTargetId
    ) {
      return;
    }

    onReorderSubtask(dragState.draggedId, targetId);
    dragState.lastTargetId = targetId;
  };

  const handleSubtaskDragEnd = (event: globalThis.PointerEvent) => {
    const dragState = subtaskDragStateRef.current;
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    finishSubtaskDrag();
  };

  const handleSubtaskDragHandlePointerDown =
    (id: string) => (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;

      event.preventDefault();
      event.stopPropagation();

      finishSubtaskDrag();
      subtaskDragStateRef.current = {
        pointerId: event.pointerId,
        draggedId: id,
        lastTargetId: null,
      };
      setDraggingSubtaskId(id);
      window.addEventListener("pointermove", handleSubtaskDragMove, {
        passive: false,
      });
      window.addEventListener("pointerup", handleSubtaskDragEnd);
      window.addEventListener("pointercancel", handleSubtaskDragEnd);
    };

  return (
    <div
      ref={itemRef}
      data-todo-id={todo.id}
      className={[
        "todo-item-shell",
        minimal ? "is-minimal" : "",
        subtasksVisible ? "has-open-subtasks" : "",
        batchMode ? "is-batch-mode" : "",
        dropPosition ? `is-drop-${dropPosition}` : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
    {batchMode && (
      <button
        type="button"
        className={`todo-item__batch-select ${
          isBatchSelected ? "is-selected" : ""
        }`}
        onClick={onToggleBatchSelect}
        aria-pressed={isBatchSelected}
        aria-label={isBatchSelected ? "取消选择待办" : "选择待办"}
        title={isBatchSelected ? "取消选择" : "选择"}
      >
        {isBatchSelected ? <IconCheck size={13} /> : null}
      </button>
    )}
    <article
      className={[
        "todo-item",
        "card",
        minimal ? "is-minimal" : "",
        countdownEnabled ? "has-countdown" : "",
        countdownEnabled && liveElapsed > 0 ? "has-countdown-elapsed" : "",
        reminderEnabled ? "has-reminder" : "",
        !countdownEnabled && timeTrackingEnabled && (liveElapsed > 0 || todo.isTiming)
          ? "has-record-elapsed"
          : "",
        todo.completed ? "is-completed" : "",
        detailsCollapsed ? "is-details-collapsed" : "",
        todoImages.length > 0 ? "has-images" : "",
        todo.isTiming ? "is-timing" : "",
        overtime ? "is-overtime" : "",
        isHighlighted ? "is-highlighted" : "",
        isDragging ? "is-dragging" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {!minimal && (
        <div
          className={`todo-item__time-stack ${
            todo.completed && completedTime ? "is-dual" : ""
          }`}
        >
          <time
            className="todo-item__created-time"
            dateTime={new Date(todo.createdAt).toISOString()}
            aria-label={`添加时间 ${createdTime}`}
          >
            {createdTime}
          </time>
          {todo.completed && completedAt != null && completedTime && (
            <time
              className="todo-item__completed-time"
              dateTime={new Date(completedAt).toISOString()}
              aria-label={`完成时间 ${completedTime}`}
            >
              {completedTime}
            </time>
          )}
        </div>
      )}
      <div className="todo-item__top">
        <button
          type="button"
          className={`check-btn ${todo.completed ? "is-checked" : ""}`}
          onClick={onToggle}
          aria-label={todo.completed ? "标记未完成" : "标记完成"}
          title={todo.completed ? "标记未完成" : "标记完成"}
        >
          {todo.completed ? <IconCheck size={14} /> : null}
        </button>

        <div className="todo-item__main">
          <div className="todo-item__title-row">
            <h3 className="todo-item__title">
              <TodoTitleButton
                title={todo.title}
                className={`todo-item__title-btn urgency-title--${todo.urgency}`}
                onClick={onToggle}
                actionLabel={todo.completed ? "标记未完成" : "标记完成"}
              />
            </h3>
            {todo.favorite && (
              <span className="todo-item__state-icon" role="img" aria-label="已收藏" title="已收藏">
                <IconBookmark size={13} />
              </span>
            )}
            {isPinned && (
              <span className="todo-item__state-icon" role="img" aria-label="已固定到窗口" title="已固定到窗口">
                <IconPin size={13} />
              </span>
            )}
            {(!minimal || todo.urgency === "high" || todo.urgency === "critical") && (
              <span
                className={`urgency-icon urgency-icon--${todo.urgency}`}
                title={`紧急程度：${URGENCY_LABELS[todo.urgency]}`}
                aria-label={`紧急程度：${URGENCY_LABELS[todo.urgency]}`}
              >
                <IconFlame size={13} />
              </span>
            )}
            {!todo.completed && todo.isTiming && !minimal && (
              <span
                className={`status-badge status-badge--${
                  todo.isTiming ? "active" : "idle"
                }`}
              >
                {statusLabel}
              </span>
            )}
            {subtaskStats.total > 0 && (
              <button
                type="button"
                className="todo-item__subtask-progress"
                onClick={() => {
                  if (detailsCollapsed) {
                    setDetailsExpanded(true);
                    setSubtasksCollapsed(false);
                  } else {
                    setSubtasksCollapsed((collapsed) => !collapsed);
                  }
                }}
                aria-expanded={subtasksVisible}
                aria-label={subtasksVisible ? "折叠子待办" : "展开子待办"}
                title={subtasksVisible ? "折叠子待办" : "展开子待办"}
              >
                {!subtasksVisible ? (
                  <IconChevronRight size={13} />
                ) : (
                  <IconChevronDown size={13} />
                )}
                <span className="todo-progress-count">{`${subtaskStats.done}/${subtaskStats.total}`}</span>
              </button>
            )}
          </div>

          <div className="todo-item__meta">
            {countdownEnabled && !detailsCollapsed && (
              <span
                className={`meta-item ${
                  (countdownOnlyEnabled || (minimal && todo.isTiming)) && !todo.completed
                    ? "meta-countdown-remaining"
                    : ""
                } ${minimal && overtime ? "meta-countdown-overtime" : ""}`}
              >
                <IconClock size={13} />
                {minimal && overtime
                  ? `超时 +${formatDuration(liveElapsed - todo.plannedSeconds)}`
                  : (countdownOnlyEnabled || (minimal && todo.isTiming)) && !todo.completed
                    ? `剩余 ${formatDuration(remaining)}`
                    : `计划 ${formatDuration(todo.plannedSeconds)}`}
              </span>
            )}
            {todo.reminderEnabled && todo.reminderTime && !detailsCollapsed && (
              <span
                className={`meta-item meta-reminder ${
                  reminderFired ? "meta-reminder--fired" : ""
                }`}
                title={`${reminderFired ? "已提醒" : "提醒"} ${formatDisplayDate(
                  todo.date,
                )} ${todo.reminderTime}`}
              >
                <IconBell size={13} />
                {minimal
                  ? formatReminderMeta(todo.date, todo.reminderTime)
                  : `${reminderFired ? "已提醒" : "提醒"} ${formatReminderMeta(todo.date, todo.reminderTime)}`}
              </span>
            )}
            {todo.recurrence && !detailsCollapsed && (
              <span className="meta-item meta-recurrence">
                <IconRepeat size={13} />
                {RECURRENCE_LABELS[todo.recurrence.frequency]}
              </span>
            )}
            {timeTrackingEnabled && (liveElapsed > 0 || todo.isTiming) && (todo.actualDurationSeconds == null || todo.isTiming) && !(minimal && countdownEnabled && todo.isTiming) && (
              <span className="meta-item meta-elapsed">
                <IconClockHour4 size={13} />
                已用 {formatDuration(liveElapsed)}
              </span>
            )}
            {timeTrackingEnabled && todo.actualDurationSeconds != null && !todo.isTiming && (
              <span className="meta-item meta-done">
                <IconCheck size={13} />
                完成耗时 {formatDurationHuman(todo.actualDurationSeconds)}
              </span>
            )}
            {minimal && visibleImages.length > 0 && !detailsCollapsed && (
              <button
                type="button"
                className="meta-item meta-chip-btn"
                onClick={() => setActiveImageIndex(0)}
                aria-label={`查看 ${visibleImages.length} 张图片`}
                title={`查看 ${visibleImages.length} 张图片`}
              >
                <IconPhoto size={12} />
                {visibleImages.length}
              </button>
            )}
            {minimal && todoComment && !detailsCollapsed && !commentEditorOpen && (
              <button
                type="button"
                className={`meta-item meta-chip-btn ${minimalCommentOpen ? "is-active" : ""}`}
                onClick={() => setMinimalCommentOpen((open) => !open)}
                aria-expanded={minimalCommentOpen}
                aria-label={minimalCommentOpen ? "收起备注" : "查看备注"}
                title={minimalCommentOpen ? "收起备注" : "查看备注"}
              >
                <IconMessageCircle size={12} />
                备注
              </button>
            )}
          </div>

        </div>

        <div className="todo-item__top-actions">
          <button
            type="button"
            className="btn btn-ghost btn-icon-only btn-drag-handle"
            onPointerDown={onDragHandlePointerDown}
            aria-label="拖拽排序"
            title="长按拖拽排序"
          >
            <IconGripVertical size={16} />
          </button>
          {!minimal && visibleImages.length > 0 && !detailsCollapsed && (
            <div
              ref={imagesRootRef}
              className={[
                "todo-item__images",
                hasMultipleImages ? "is-multi" : "is-single",
                showExpandedImages ? "is-expanded" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-label="待办图片"
              role="region"
              onMouseEnter={() => {
                if (hasMultipleImages) setImagesExpanded(true);
              }}
              onMouseLeave={() => {
                if (hasMultipleImages) setImagesExpanded(false);
              }}
            >
              {hasMultipleImages ? (
                <>
                  <button
                    type="button"
                    className="todo-item__image-stack"
                    onClick={() => setImagesPinned((pinned) => !pinned)}
                    aria-expanded={showExpandedImages}
                    aria-label={
                      showExpandedImages
                        ? `收起 ${visibleImages.length} 张待办图片`
                        : `展开 ${visibleImages.length} 张待办图片`
                    }
                    title={`共 ${visibleImages.length} 张图片，悬停或点击展开`}
                  >
                    {stackedPreviewImages.map((image, index) => (
                      <span
                        key={image.id}
                        className={`todo-item__stack-card todo-item__stack-card--${index}`}
                        aria-hidden
                      >
                        <TodoImageThumb
                          todoId={todo.id}
                          image={image}
                          decorative
                        />
                      </span>
                    ))}
                    <span className="todo-item__image-count" aria-hidden>
                      {visibleImages.length}
                    </span>
                  </button>
                  <div
                    ref={imageListRef}
                    className="todo-item__image-fan"
                    aria-hidden={!showExpandedImages}
                  >
                    {visibleImages.map((image, index) => (
                      <span
                        key={image.id}
                        className="todo-item__fan-card"
                        style={{ transitionDelay: showExpandedImages ? `${Math.min(index, 5) * 28}ms` : "0ms" }}
                      >
                        <TodoImageThumb
                          todoId={todo.id}
                          image={image}
                          onClick={() => {
                            setImagesPinned(false);
                            setImagesExpanded(false);
                            setActiveImageIndex(index);
                          }}
                        />
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <div className="todo-item__image-stack is-single">
                  <TodoImageThumb
                    todoId={todo.id}
                    image={visibleImages[0]}
                    onClick={() => setActiveImageIndex(0)}
                  />
                </div>
              )}
            </div>
          )}
          {!minimal && (
            <button
              type="button"
              className="btn btn-ghost btn-icon-only btn-edit"
              onClick={onEdit}
              aria-label="编辑待办"
              title="编辑待办"
            >
              <IconPencil size={16} />
            </button>
          )}
          {todo.recordTimeEnabled &&
            !todo.completed &&
            !todo.isTiming &&
            !countdownOnlyEnabled && (
            <button
              type="button"
              className="todo-item__timer-action"
              onClick={onStart}
              aria-label="开始待办计时"
              title="开始计时"
            >
              <IconPlayerPlay size={14} />
            </button>
          )}
          {todo.isTiming && (
            <button
              type="button"
              className="todo-item__timer-action"
              onClick={onPause}
              aria-label="暂停待办计时"
              title="暂停计时"
            >
              <IconPlayerPause size={14} />
            </button>
          )}
          <TaskActionMenu
            label="待办更多操作"
            actions={[
              ...(minimal ? [{ label: "编辑待办", icon: <IconPencil size={16} />, onSelect: onEdit }] : []),
              { label: "添加子待办", icon: <IconPlus size={16} />, onSelect: () => {
                setDetailsExpanded(true);
                setSubtasksCollapsed(false);
                onAddSubtask(null);
              } },
              { label: todoComment ? "编辑评论" : "添加评论", icon: <IconMessageCircle size={16} />, onSelect: handleOpenCommentEditor },
              { label: todo.favorite ? "取消收藏待办" : "收藏待办", icon: <IconBookmark size={16} />, onSelect: onToggleFavorite },
              { label: "复制待办", icon: <IconClipboardText size={16} />, onSelect: onCopy },
              { label: isPinned ? "取消固定待办窗口" : "固定待办到新窗口", icon: <IconPin size={16} />, onSelect: onPin },
              ...(todo.isTiming ? [{ label: "结束待办计时", icon: <IconPlayerStop size={16} />, onSelect: onStop }] : []),
              ...(timeTrackingEnabled ? [{ label: "重置倒计时和计时", icon: <IconRepeat size={16} />, onSelect: onReset }] : []),
              { label: "删除待办", icon: <IconTrash size={16} />, onSelect: onRemove, danger: true, separator: true },
            ]}
          />
        </div>

        {countdownEnabled && liveElapsed > 0 && !detailsCollapsed && (
            <div className="progress-bar todo-item__progress" aria-hidden>
              <div
                className="progress-bar__fill"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
      </div>

      {subtasksVisible && (
        <div className="todo-subtasks">
          {subtasks.length > 0 && (
            <ol className="todo-subtasks__list" aria-label="子待办">
              {subtasks.map((subtask) => (
                <SubtaskRow
                  key={subtask.id}
                  subtask={subtask}
                  depth={1}
                  countdownSyncEnabled={countdownSyncEnabled}
                  collapsedIds={collapsedSubtaskIds}
                  draggingSubtaskId={draggingSubtaskId}
                  onStartAdd={(parentId) => {
                    onAddSubtask(parentId);
                  }}
                  onStartEdit={onEditSubtask}
                  onSync={onSyncSubtask}
                  onToggleCollapse={(id) =>
                    setCollapsedSubtaskIds((current) => {
                      const next = new Set(current);
                      if (next.has(id)) {
                        next.delete(id);
                      } else {
                        next.add(id);
                      }
                      return next;
                    })
                  }
                  onToggle={onToggleSubtask}
                  onRemove={onRemoveSubtask}
                  onDragHandlePointerDown={handleSubtaskDragHandlePointerDown}
                  onStart={onStartSubtask}
                  onPause={onPauseSubtask}
                  onStop={onStopSubtask}
                />
              ))}
            </ol>
          )}

        </div>
      )}

      {!minimal && countdownEnabled && todo.isTiming && (
        <div className="todo-item__timer">
          <div className="timer-display">
            <span className="timer-display__label">
              {overtime ? "已超时" : "剩余倒计时"}
            </span>
            <span className="timer-display__value">
              {overtime
                ? `+${formatDuration(liveElapsed - todo.plannedSeconds)}`
                : formatDuration(remaining)}
            </span>
            <span className="timer-display__sub">
              进行中 · {formatDuration(liveElapsed)}
            </span>
          </div>
        </div>
      )}

      {!minimal && todo.completed && hasDetails && !commentEditorOpen && (
        <button
          type="button"
          className="todo-item__details-toggle"
          aria-label={detailsCollapsed ? "展开已完成待办详情" : "收起已完成待办详情"}
          aria-expanded={!detailsCollapsed}
          onClick={() => setDetailsExpanded(detailsCollapsed)}
        >
          {detailsCollapsed ? <IconChevronRight size={13} /> : <IconChevronDown size={13} />}
          {detailsCollapsed ? "展开详情" : "收起详情"}
        </button>
      )}
    </article>
    {commentEditorOpen && (
      <div className="todo-item__comment-editor">
        <textarea
          value={commentDraft}
          onChange={(event) => setCommentDraft(event.target.value)}
          placeholder="添加评论..."
          rows={3}
          maxLength={500}
          aria-label="待办评论"
          autoFocus
        />
        <div className="todo-item__comment-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleCancelComment}
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleSaveComment}
          >
            保存
          </button>
        </div>
      </div>
    )}

      {!commentEditorOpen && todoComment && !detailsCollapsed && (!minimal || minimalCommentOpen) && (
        <div className="todo-item__comment">
          <IconMessageCircle size={14} />
          <p>{todoComment}</p>
        </div>
      )}
      {activeImage &&
        typeof document !== "undefined" &&
        createPortal(
          <TodoImageLightbox
            todoId={todo.id}
            images={todoImages.slice(0, MAX_TODO_IMAGES)}
            activeIndex={activeImageIndex ?? 0}
            onNavigate={navigateActiveImage}
            onRemoveCurrent={removeActiveImage}
            onClose={() => setActiveImageIndex(null)}
          />,
          document.body,
        )}
    </div>
  );
}
