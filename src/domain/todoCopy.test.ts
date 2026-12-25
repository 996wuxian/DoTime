import { describe, expect, it } from "vitest";
import type { Todo } from "../types";
import {
  filterTodosForCopy,
  formatCopyDateHeading,
  formatTodosForCopy,
  getMonthDateRange,
  getPresetDateRange,
  getWeekDateRange,
  isDateRangeInvalid,
} from "./todoCopy";

function createTodo(overrides: Partial<Todo> & Pick<Todo, "id" | "date">): Todo {
  const { id, date, ...rest } = overrides;
  return {
    id,
    title: `任务 ${id}`,
    urgency: "medium",
    date,
    sortOrder: 1000,
    plannedSeconds: 0,
    countdownEnabled: false,
    reminderEnabled: false,
    reminderTime: null,
    recordTimeEnabled: true,
    reminderSnoozedUntil: null,
    reminderLastFiredAt: null,
    completed: false,
    isTiming: false,
    timingStartedAt: null,
    elapsedSeconds: 0,
    actualDurationSeconds: null,
    createdAt: 0,
    completedAt: null,
    recurrenceSeriesId: null,
    recurrence: null,
    recurrenceTemplate: null,
    ...rest,
  };
}

describe("todoCopy date ranges", () => {
  it("computes Monday-to-Sunday week range", () => {
    expect(getWeekDateRange("2026-12-25")).toEqual({
      startDate: "2026-12-21",
      endDate: "2026-12-27",
    });
    // Sunday belongs to the same week starting Monday
    expect(getWeekDateRange("2026-12-27")).toEqual({
      startDate: "2026-12-21",
      endDate: "2026-12-27",
    });
  });

  it("computes calendar month range including leap year February", () => {
    expect(getMonthDateRange("2026-12-25")).toEqual({
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
    expect(getMonthDateRange("2024-02-10")).toEqual({
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });
  });

  it("computes preset ranges across year boundaries", () => {
    expect(getPresetDateRange("today", "2026-01-03")).toEqual({
      startDate: "2026-01-03",
      endDate: "2026-01-03",
    });
    expect(getPresetDateRange("lastWeek", "2026-01-03")).toEqual({
      startDate: "2025-12-22",
      endDate: "2025-12-28",
    });
    expect(getPresetDateRange("lastMonth", "2026-01-15")).toEqual({
      startDate: "2025-12-01",
      endDate: "2025-12-31",
    });
  });

  it("detects reversed date ranges", () => {
    expect(isDateRangeInvalid("2026-12-26", "2026-12-25")).toBe(true);
    expect(isDateRangeInvalid("2026-12-25", "2026-12-25")).toBe(false);
    expect(isDateRangeInvalid(null, "2026-12-25")).toBe(false);
  });
});

describe("filterTodosForCopy", () => {
  const todos = [
    createTodo({ id: "b", date: "2026-12-22", sortOrder: 2000, completed: true }),
    createTodo({ id: "a", date: "2026-12-22", sortOrder: 1000, completed: false }),
    createTodo({ id: "early", date: "2026-12-20", completed: true }),
    createTodo({ id: "late", date: "2026-12-28", completed: false }),
  ];

  it("filters by inclusive date range and sorts chronologically then sortOrder", () => {
    const result = filterTodosForCopy(todos, {
      startDate: "2026-12-21",
      endDate: "2026-12-27",
    });

    expect(result.map((todo) => todo.id)).toEqual(["a", "b"]);
  });

  it("filters by completion status", () => {
    expect(
      filterTodosForCopy(todos, {
        startDate: "2026-12-20",
        endDate: "2026-12-28",
        status: "completed",
      }).map((todo) => todo.id),
    ).toEqual(["early", "b"]);

    expect(
      filterTodosForCopy(todos, {
        startDate: "2026-12-20",
        endDate: "2026-12-28",
        status: "pending",
      }).map((todo) => todo.id),
    ).toEqual(["a", "late"]);
  });

  it("returns empty array for invalid date range", () => {
    expect(
      filterTodosForCopy(todos, {
        startDate: "2026-12-28",
        endDate: "2026-12-20",
      }),
    ).toEqual([]);
  });
});

describe("formatTodosForCopy", () => {
  it("groups todos by date with numbered titles by default", () => {
    const todos = [
      createTodo({
        id: "2",
        date: "2026-12-22",
        title: "修复样式\n边界问题",
      }),
      createTodo({
        id: "1b",
        date: "2026-12-21",
        sortOrder: 2000,
        title: "联调接口",
      }),
      createTodo({
        id: "1a",
        date: "2026-12-21",
        sortOrder: 1000,
        title: "需求评审",
      }),
    ];

    expect(formatCopyDateHeading("2026-12-21")).toBe("2026-12-21 周一");
    expect(formatTodosForCopy(todos)).toBe(
      [
        "2026-12-21 周一",
        "1. 需求评审",
        "2. 联调接口",
        "",
        "2026-12-22 周二",
        "1. 修复样式 边界问题",
      ].join("\n"),
    );
  });

  it("supports flat numbering without date headers", () => {
    const todos = [
      createTodo({ id: "1", date: "2026-12-21", title: "任务一" }),
      createTodo({ id: "2", date: "2026-12-22", title: "任务二" }),
    ];

    expect(formatTodosForCopy(todos, { groupByDate: false })).toBe(
      "1. 任务一\n2. 任务二",
    );
  });

  it("formats optional status, duration, comment, and nested subtasks", () => {
    const todos = [
      createTodo({
        id: "1",
        date: "2026-12-21",
        title: "发布版本",
        completed: true,
        actualDurationSeconds: 3660,
        comment: "已回归主链路\n无阻塞",
        subtasks: [
          {
            id: "s1",
            title: "打包构建",
            urgency: "medium",
            plannedSeconds: 0,
            countdownEnabled: false,
            recordTimeEnabled: false,
            completed: true,
            isTiming: false,
            timingStartedAt: null,
            elapsedSeconds: 0,
            actualDurationSeconds: null,
            createdAt: 0,
            completedAt: null,
            children: [
              {
                id: "s1-1",
                title: "检查版本号",
                urgency: "medium",
                plannedSeconds: 0,
                countdownEnabled: false,
                recordTimeEnabled: false,
                completed: false,
                isTiming: false,
                timingStartedAt: null,
                elapsedSeconds: 0,
                actualDurationSeconds: null,
                createdAt: 0,
                completedAt: null,
                children: [],
              },
            ],
          },
        ],
      }),
    ];

    expect(
      formatTodosForCopy(todos, {
        groupByDate: true,
        includeStatus: true,
        includeDuration: true,
        includeComment: true,
        includeSubtasks: true,
      }),
    ).toBe(
      [
        "2026-12-21 周一",
        "1. [x] 发布版本（耗时 1小时1分钟）",
        "   备注：已回归主链路 无阻塞",
        "   - [x] 打包构建",
        "      - [ ] 检查版本号",
      ].join("\n"),
    );
  });

  it("returns empty string for empty list", () => {
    expect(formatTodosForCopy([])).toBe("");
  });
});
