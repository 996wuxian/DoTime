import type { Todo, TodoSubtask } from "../types";
import { parseDateKey, shiftDateKey } from "../utils/calendar";
import { formatDateKey, formatDurationHuman } from "../utils/time";

export type TodoCopyStatusFilter = "all" | "completed" | "pending";

export type TodoCopyDatePreset =
  | "today"
  | "thisWeek"
  | "lastWeek"
  | "thisMonth"
  | "lastMonth";

export interface TodoDateRange {
  startDate: string;
  endDate: string;
}

export interface TodoCopyFilterOptions {
  startDate: string | null;
  endDate: string | null;
  status?: TodoCopyStatusFilter;
}

export interface TodoCopyFormatOptions {
  groupByDate?: boolean;
  includeStatus?: boolean;
  includeDuration?: boolean;
  includeSubtasks?: boolean;
  includeComment?: boolean;
  now?: number;
}

const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function isDateRangeInvalid(
  startDate: string | null,
  endDate: string | null,
): boolean {
  return startDate != null && endDate != null && startDate > endDate;
}

export function getWeekDateRange(anchorDate: string): TodoDateRange {
  const anchor = parseDateKey(anchorDate);
  const mondayOffset = (anchor.getDay() + 6) % 7;
  const startDate = shiftDateKey(anchorDate, -mondayOffset);
  return { startDate, endDate: shiftDateKey(startDate, 6) };
}

export function getMonthDateRange(anchorDate: string): TodoDateRange {
  const anchor = parseDateKey(anchorDate);
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  return {
    startDate: formatDateKey(start),
    endDate: formatDateKey(end),
  };
}

export function getPresetDateRange(
  preset: TodoCopyDatePreset,
  todayDate: string = formatDateKey(),
): TodoDateRange {
  switch (preset) {
    case "today":
      return { startDate: todayDate, endDate: todayDate };
    case "thisWeek":
      return getWeekDateRange(todayDate);
    case "lastWeek":
      return getWeekDateRange(shiftDateKey(todayDate, -7));
    case "thisMonth":
      return getMonthDateRange(todayDate);
    case "lastMonth": {
      const today = parseDateKey(todayDate);
      const prevMonthAnchor = formatDateKey(
        new Date(today.getFullYear(), today.getMonth() - 1, 1),
      );
      return getMonthDateRange(prevMonthAnchor);
    }
  }
}

export function formatCopyDateHeading(dateKey: string): string {
  const date = parseDateKey(dateKey);
  const weekday = WEEKDAY_LABELS[date.getDay()] ?? "";
  return weekday ? `${dateKey} ${weekday}` : dateKey;
}

function normalizeInlineText(text: string): string {
  return text.replace(/[\r\n]+/g, " ").trim();
}

function getEffectiveElapsedSeconds(todo: Todo, now: number): number {
  if (todo.actualDurationSeconds != null) {
    return Math.max(0, todo.actualDurationSeconds);
  }
  const activeSeconds =
    todo.isTiming && todo.timingStartedAt != null
      ? Math.max(0, Math.floor((now - todo.timingStartedAt) / 1000))
      : 0;
  return Math.max(0, todo.elapsedSeconds + activeSeconds);
}

function compareTodosChronologically(left: Todo, right: Todo): number {
  return (
    left.date.localeCompare(right.date) ||
    left.sortOrder - right.sortOrder ||
    left.createdAt - right.createdAt
  );
}

export function filterTodosForCopy(
  todos: readonly Todo[],
  options: TodoCopyFilterOptions,
): Todo[] {
  const { startDate, endDate, status = "all" } = options;
  if (isDateRangeInvalid(startDate, endDate)) return [];

  return todos
    .filter((todo) => {
      if (startDate != null && todo.date < startDate) return false;
      if (endDate != null && todo.date > endDate) return false;
      if (status === "completed" && !todo.completed) return false;
      if (status === "pending" && todo.completed) return false;
      return true;
    })
    .sort(compareTodosChronologically);
}

function appendSubtaskLines(
  lines: string[],
  subtasks: readonly TodoSubtask[] | undefined,
  includeStatus: boolean,
  depth: number,
) {
  if (!subtasks || subtasks.length === 0) return;
  const indent = "   ".repeat(depth);
  for (const subtask of subtasks) {
    const title = normalizeInlineText(subtask.title);
    if (!title) continue;
    const prefix = includeStatus ? (subtask.completed ? "[x] " : "[ ] ") : "";
    lines.push(`${indent}- ${prefix}${title}`);
    if (subtask.children.length > 0) {
      appendSubtaskLines(lines, subtask.children, includeStatus, depth + 1);
    }
  }
}

function formatSingleTodoLines(
  todo: Todo,
  index: number,
  options: Required<TodoCopyFormatOptions>,
): string[] {
  const title = normalizeInlineText(todo.title);
  const statusPrefix = options.includeStatus
    ? todo.completed
      ? "[x] "
      : "[ ] "
    : "";
  const elapsedSeconds = options.includeDuration
    ? getEffectiveElapsedSeconds(todo, options.now)
    : 0;
  const durationSuffix =
    elapsedSeconds > 0 ? `（耗时 ${formatDurationHuman(elapsedSeconds)}）` : "";

  const lines = [`${index + 1}. ${statusPrefix}${title}${durationSuffix}`];

  if (options.includeComment) {
    const comment = normalizeInlineText(todo.comment ?? "");
    if (comment) {
      lines.push(`   备注：${comment}`);
    }
  }

  if (options.includeSubtasks) {
    appendSubtaskLines(lines, todo.subtasks, options.includeStatus, 1);
  }

  return lines;
}

export function formatTodosForCopy(
  todos: readonly Todo[],
  options: TodoCopyFormatOptions = {},
): string {
  if (todos.length === 0) return "";

  const resolved: Required<TodoCopyFormatOptions> = {
    groupByDate: options.groupByDate ?? true,
    includeStatus: options.includeStatus ?? false,
    includeDuration: options.includeDuration ?? false,
    includeSubtasks: options.includeSubtasks ?? false,
    includeComment: options.includeComment ?? false,
    now: options.now ?? Date.now(),
  };

  const ordered = [...todos].sort(compareTodosChronologically);

  if (!resolved.groupByDate) {
    const lines: string[] = [];
    ordered.forEach((todo, index) => {
      lines.push(...formatSingleTodoLines(todo, index, resolved));
    });
    return lines.join("\n");
  }

  const todosByDate = new Map<string, Todo[]>();
  for (const todo of ordered) {
    const dayTodos = todosByDate.get(todo.date) ?? [];
    dayTodos.push(todo);
    todosByDate.set(todo.date, dayTodos);
  }

  const sections: string[] = [];
  for (const [date, dayTodos] of todosByDate.entries()) {
    const lines = [formatCopyDateHeading(date)];
    dayTodos.forEach((todo, index) => {
      lines.push(...formatSingleTodoLines(todo, index, resolved));
    });
    sections.push(lines.join("\n"));
  }

  return sections.join("\n\n");
}
