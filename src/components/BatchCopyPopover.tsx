import { useEffect, useMemo, useRef, useState } from "react";
import type { Todo, TodoDateSummary } from "../types";
import {
  filterTodosForCopy,
  formatTodosForCopy,
  getMonthDateRange,
  getPresetDateRange,
  getWeekDateRange,
  isDateRangeInvalid,
  type TodoCopyDatePreset,
  type TodoCopyStatusFilter,
} from "../domain/todoCopy";
import { formatDateKey, formatDisplayDate } from "../utils/time";
import { DatePickerField } from "./DatePickerField";
import { IconCheck, IconClipboardText, IconClose } from "./icons";

interface BatchCopyPopoverProps {
  todos: readonly Todo[];
  todoDateSummaries: ReadonlyMap<string, TodoDateSummary>;
  viewPeriod: "week" | "month";
  viewAnchorDate: string;
  allTodosOpen: boolean;
  onCopyText: (text: string, successMessage: string) => Promise<boolean> | boolean;
}

const STATUS_OPTIONS: Array<{ value: TodoCopyStatusFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "completed", label: "已完成" },
  { value: "pending", label: "未完成" },
];

const PRESET_OPTIONS: Array<{ value: Exclude<TodoCopyDatePreset, "today">; label: string }> = [
  { value: "thisWeek", label: "本周" },
  { value: "lastWeek", label: "上周" },
  { value: "thisMonth", label: "本月" },
  { value: "lastMonth", label: "上月" },
];

export function BatchCopyPopover({
  todos,
  todoDateSummaries,
  viewPeriod,
  viewAnchorDate,
  allTodosOpen,
  onCopyText,
}: BatchCopyPopoverProps) {
  const [open, setOpen] = useState(false);
  const [singleDateMode, setSingleDateMode] = useState(false);
  const [startDate, setStartDate] = useState(() =>
    getWeekDateRange(viewAnchorDate).startDate,
  );
  const [endDate, setEndDate] = useState(() =>
    getWeekDateRange(viewAnchorDate).endDate,
  );
  const [status, setStatus] = useState<TodoCopyStatusFilter>("all");
  const [groupByDate, setGroupByDate] = useState(true);
  const [includeStatus, setIncludeStatus] = useState(false);
  const [includeSubtasks, setIncludeSubtasks] = useState(false);
  const [includeDuration, setIncludeDuration] = useState(false);
  const [includeComment, setIncludeComment] = useState(false);
  const [justCopied, setJustCopied] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const today = formatDateKey();
  const viewRange = useMemo(
    () =>
      !allTodosOpen && viewPeriod === "month"
        ? getMonthDateRange(viewAnchorDate)
        : getWeekDateRange(viewAnchorDate),
    [allTodosOpen, viewAnchorDate, viewPeriod],
  );
  const thisWeekRange = useMemo(() => getPresetDateRange("thisWeek", today), [today]);
  const thisMonthRange = useMemo(() => getPresetDateRange("thisMonth", today), [today]);
  const showViewPeriodButton =
    !allTodosOpen &&
    ((viewPeriod === "week" &&
      (viewRange.startDate !== thisWeekRange.startDate ||
        viewRange.endDate !== thisWeekRange.endDate)) ||
      (viewPeriod === "month" &&
        (viewRange.startDate !== thisMonthRange.startDate ||
          viewRange.endDate !== thisMonthRange.endDate)));

  const effectiveEndDate = singleDateMode ? startDate : endDate;
  const invalidDateRange = isDateRangeInvalid(startDate, effectiveEndDate);

  const matchedTodos = useMemo(
    () =>
      filterTodosForCopy(todos, {
        startDate,
        endDate: effectiveEndDate,
        status,
      }),
    [effectiveEndDate, startDate, status, todos],
  );

  const dayCount = useMemo(
    () => new Set(matchedTodos.map((todo) => todo.date)).size,
    [matchedTodos],
  );

  const formattedText = useMemo(
    () =>
      formatTodosForCopy(matchedTodos, {
        groupByDate,
        includeStatus,
        includeSubtasks,
        includeDuration,
        includeComment,
      }),
    [
      groupByDate,
      includeComment,
      includeDuration,
      includeStatus,
      includeSubtasks,
      matchedTodos,
    ],
  );

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current != null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && containerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (containerRef.current?.querySelector(".calendar-popover")) return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleToggleOpen = () => {
    setOpen((current) => {
      if (!current) {
        setSingleDateMode(false);
        setStartDate(viewRange.startDate);
        setEndDate(viewRange.endDate);
        setJustCopied(false);
      }
      return !current;
    });
  };

  const applyRange = (nextStart: string, nextEnd: string) => {
    setSingleDateMode(false);
    setStartDate(nextStart);
    setEndDate(nextEnd);
  };

  const handleSelectSingleDateMode = () => {
    const target = singleDateMode ? startDate : viewAnchorDate;
    setSingleDateMode(true);
    setStartDate(target);
    setEndDate(target);
  };

  const handleStartDateChange = (nextDate: string | null) => {
    if (nextDate == null) return;
    setStartDate(nextDate);
    if (singleDateMode || nextDate > endDate) {
      setEndDate(nextDate);
    }
  };

  const handleEndDateChange = (nextDate: string | null) => {
    if (nextDate == null) return;
    setEndDate(nextDate);
  };

  const isRangeActive = (targetStart: string, targetEnd: string) =>
    !singleDateMode && startDate === targetStart && endDate === targetEnd;

  const handleCopy = async () => {
    if (invalidDateRange || matchedTodos.length === 0 || !formattedText) return;
    const scopeLabel =
      startDate === effectiveEndDate
        ? formatDisplayDate(startDate)
        : `${formatDisplayDate(startDate)} - ${formatDisplayDate(effectiveEndDate)}`;
    const copied = await onCopyText(
      formattedText,
      `已复制 ${matchedTodos.length} 个待办（${scopeLabel}）`,
    );
    if (!copied) return;
    setJustCopied(true);
    if (copiedTimerRef.current != null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = null;
      setJustCopied(false);
    }, 1600);
  };

  return (
    <div ref={containerRef} className="batch-copy">
      <button
        ref={triggerRef}
        type="button"
        className={`btn btn-secondary btn-sm batch-copy__toggle ${
          open ? "is-active" : ""
        }`}
        onClick={handleToggleOpen}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="批量复制指定周期或日期的待办"
        title="批量复制一周、一月或指定日期的待办"
      >
        <IconClipboardText size={15} />
        <span>复制待办</span>
      </button>

      {open && (
        <section
          className="batch-copy__panel"
          role="dialog"
          aria-label="批量复制待办"
        >
          <header className="batch-copy__header">
            <div>
              <strong>批量复制待办</strong>
              <span>按周、按月或指定日期复制到剪贴板</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon-only batch-copy__close"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              aria-label="关闭批量复制面板"
              title="关闭"
            >
              <IconClose size={15} />
            </button>
          </header>

          <div className="batch-copy__section">
            <span className="batch-copy__label">快捷范围</span>
            <div className="batch-copy__presets" role="group" aria-label="快捷日期范围">
              {showViewPeriodButton && (
                <button
                  type="button"
                  className={
                    isRangeActive(viewRange.startDate, viewRange.endDate)
                      ? "is-active"
                      : ""
                  }
                  onClick={() => applyRange(viewRange.startDate, viewRange.endDate)}
                  aria-pressed={isRangeActive(viewRange.startDate, viewRange.endDate)}
                >
                  {viewPeriod === "week" ? "所看本周" : "所看本月"}
                </button>
              )}
              {PRESET_OPTIONS.map((preset) => {
                const range = getPresetDateRange(preset.value, today);
                const active = isRangeActive(range.startDate, range.endDate);
                return (
                  <button
                    key={preset.value}
                    type="button"
                    className={active ? "is-active" : ""}
                    onClick={() => applyRange(range.startDate, range.endDate)}
                    aria-pressed={active}
                  >
                    {preset.label}
                  </button>
                );
              })}
              <button
                type="button"
                className={singleDateMode ? "is-active" : ""}
                onClick={handleSelectSingleDateMode}
                aria-pressed={singleDateMode}
              >
                指定单日
              </button>
            </div>
          </div>

          <div
            className={`batch-copy__dates ${
              singleDateMode ? "is-single" : ""
            }`}
          >
            <DatePickerField
              label={singleDateMode ? "目标日期" : "开始日期"}
              value={startDate}
              fallbackDate={viewAnchorDate}
              todoSummaries={todoDateSummaries}
              onChange={handleStartDateChange}
            />
            {!singleDateMode && (
              <DatePickerField
                label="结束日期"
                value={endDate}
                fallbackDate={startDate}
                minDate={startDate}
                todoSummaries={todoDateSummaries}
                onChange={handleEndDateChange}
              />
            )}
          </div>

          <div className="batch-copy__section">
            <span className="batch-copy__label">状态筛选</span>
            <div className="batch-copy__segments" role="group" aria-label="状态筛选">
              {STATUS_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={status === option.value ? "is-active" : ""}
                  onClick={() => setStatus(option.value)}
                  aria-pressed={status === option.value}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="batch-copy__section">
            <span className="batch-copy__label">格式与附加信息</span>
            <div className="batch-copy__options">
              <label className={groupByDate ? "is-checked" : ""}>
                <input
                  type="checkbox"
                  checked={groupByDate}
                  onChange={(event) => setGroupByDate(event.target.checked)}
                />
                <span>按日期分组</span>
              </label>
              <label className={includeStatus ? "is-checked" : ""}>
                <input
                  type="checkbox"
                  checked={includeStatus}
                  onChange={(event) => setIncludeStatus(event.target.checked)}
                />
                <span>完成状态</span>
              </label>
              <label className={includeSubtasks ? "is-checked" : ""}>
                <input
                  type="checkbox"
                  checked={includeSubtasks}
                  onChange={(event) => setIncludeSubtasks(event.target.checked)}
                />
                <span>子待办</span>
              </label>
              <label className={includeDuration ? "is-checked" : ""}>
                <input
                  type="checkbox"
                  checked={includeDuration}
                  onChange={(event) => setIncludeDuration(event.target.checked)}
                />
                <span>耗时</span>
              </label>
              <label className={includeComment ? "is-checked" : ""}>
                <input
                  type="checkbox"
                  checked={includeComment}
                  onChange={(event) => setIncludeComment(event.target.checked)}
                />
                <span>备注</span>
              </label>
            </div>
          </div>

          <div className="batch-copy__preview-wrap">
            <div className="batch-copy__preview-meta">
              <span>复制预览</span>
              {invalidDateRange ? (
                <strong className="is-error">开始日期不能晚于结束日期</strong>
              ) : matchedTodos.length === 0 ? (
                <span>所选范围内暂无待办</span>
              ) : (
                <span>
                  共 {matchedTodos.length} 个待办 · {dayCount} 天
                </span>
              )}
            </div>
            {formattedText ? (
              <pre className="batch-copy__preview">{formattedText}</pre>
            ) : (
              <div className="batch-copy__preview batch-copy__preview--empty">
                {invalidDateRange
                  ? "请调整起止日期范围"
                  : "调整日期范围或状态筛选后，这里会实时预览待办文本"}
              </div>
            )}
          </div>

          <div className="batch-copy__footer">
            <button
              type="button"
              className="btn btn-primary btn-sm batch-copy__submit"
              onClick={() => void handleCopy()}
              disabled={invalidDateRange || matchedTodos.length === 0}
            >
              {justCopied ? <IconCheck size={15} /> : <IconClipboardText size={15} />}
              <span>
                {justCopied
                  ? "已复制到剪贴板"
                  : matchedTodos.length > 0
                    ? `复制 ${matchedTodos.length} 个待办`
                    : "暂无可复制待办"}
              </span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
