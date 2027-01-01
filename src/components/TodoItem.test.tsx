import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TodoItem } from "./TodoItem";
import * as taskActionMenu from "./TaskActionMenu";
import type { Todo, TodoSubtask } from "../types";
import type { ComponentProps } from "react";

const now = Date.now();
const subtask: TodoSubtask = {
  id: "child", title: "核对明细", urgency: "medium", plannedSeconds: 0,
  countdownEnabled: false, recordTimeEnabled: true, completed: false,
  isTiming: false, timingStartedAt: null, elapsedSeconds: 0,
  actualDurationSeconds: null, createdAt: now, completedAt: null, children: [],
};
const todo: Todo = {
  id: "task", title: "整理账单", date: "2026-10-22", urgency: "medium", sortOrder: 1000,
  plannedSeconds: 300, countdownEnabled: false, recordTimeEnabled: true,
  reminderEnabled: false, reminderTime: null, reminderSnoozedUntil: null, reminderLastFiredAt: null,
  completed: false, isTiming: false, timingStartedAt: null, elapsedSeconds: 60,
  actualDurationSeconds: null, createdAt: now, completedAt: null,
  recurrenceSeriesId: null, recurrence: null, recurrenceTemplate: null,
};
function render(overrides: Partial<Todo> = {}, props: Partial<ComponentProps<typeof TodoItem>> = {}) {
  const noop = vi.fn();
  return renderToStaticMarkup(<TodoItem
    todo={{ ...todo, ...overrides }} liveElapsed={60} remaining={240}
    onStart={noop} onPause={noop} onStop={noop} onToggle={noop} onRemove={noop} onEdit={noop} onReset={noop}
    onUpdateComment={noop} onUpdateImages={noop} onToggleFavorite={noop} onCopy={noop} onPin={noop}
    onAddSubtask={noop} onEditSubtask={noop} onSyncSubtask={noop} onToggleSubtask={noop} onRemoveSubtask={noop}
    onReorderSubtask={noop} onStartSubtask={noop} onPauseSubtask={noop} onStopSubtask={noop}
    onDragHandlePointerDown={noop} {...props}
  />);
}

describe("简洁任务卡片", () => {
  it("保留完成、编辑、开始计时和排序入口，低频操作收进更多菜单", () => {
    const html = render();
    for (const label of ["标记完成", "编辑待办", "开始待办计时", "拖拽排序", "待办更多操作"]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    for (const label of ["添加子待办", "添加评论", "收藏待办", "复制待办", "删除待办", "重置倒计时和计时", "待开始"]) {
      expect(html).not.toContain(label);
    }
    expect(html).toContain('aria-haspopup="menu"');
  });

  it.each([
    { favorite: false, favoriteLabel: "收藏待办" },
    { favorite: true, favoriteLabel: "取消收藏待办" },
  ])("将复制待办放在$favoriteLabel下方并接通回调", ({ favorite, favoriteLabel }) => {
    const onCopy = vi.fn();
    const menu = vi.spyOn(taskActionMenu, "TaskActionMenu");
    try {
      render({ favorite }, { onCopy });
      const [{ actions }] = menu.mock.calls[0];
      const favoriteIndex = actions.findIndex(({ label }) => label === favoriteLabel);
      expect(favoriteIndex).toBeGreaterThanOrEqual(0);
      const copyAction = actions[favoriteIndex + 1];
      expect(copyAction.label).toBe("复制待办");
      copyAction.onSelect();
      expect(onCopy).toHaveBeenCalledOnce();
    } finally {
      menu.mockRestore();
    }
  });

  it("计时中的卡片保留暂停入口，已结束的耗时只显示一次", () => {
    const running = render({ isTiming: true, timingStartedAt: now });
    expect(running).toContain('aria-label="暂停待办计时"');
    expect(running).not.toContain('aria-label="开始待办计时"');
    const finished = render({ completed: true, completedAt: now, actualDurationSeconds: 60 });
    expect(finished).toContain("完成耗时");
    expect(finished).not.toContain("已用 ");
    expect(finished).not.toContain('aria-label="开始待办计时"');
  });

  it("已完成卡片默认收起子任务、图片和评论，保留进度和展开入口", () => {
    const html = render({ completed: true, completedAt: now, subtasks: [subtask], comment: "保留付款回执",
      images: [{ id: "bill", name: "账单图", dataUrl: "data:image/png;base64,AA==" }] });
    expect(html).toContain('aria-label="展开已完成待办详情"');
    expect(html).toContain('aria-label="展开子待办"');
    expect(html).not.toContain("核对明细");
    expect(html).not.toContain("保留付款回执");
    expect(html).not.toContain('aria-label="待办图片"');
    expect(html).toContain('aria-label="标记未完成"');
  });

  it("搜索定位已完成任务时展示详情，普通任务继续显示子任务和评论", () => {
    for (const html of [
      render({ completed: true, completedAt: now, subtasks: [subtask], comment: "保留付款回执" }, { isHighlighted: true }),
      render({ subtasks: [subtask], comment: "保留付款回执" }),
    ]) {
      expect(html).toContain("核对明细");
      expect(html).toContain("保留付款回执");
      expect(html).toContain('aria-label="子待办更多操作"');
      expect(html).not.toContain('aria-label="删除子待办"');
    }
  });

  it("没有附加内容的已完成任务不显示空详情入口，收藏和固定状态仍可见", () => {
    const html = render({ completed: true, completedAt: now, favorite: true }, { isPinned: true });
    expect(html).not.toContain("已完成待办详情");
    expect(html).toContain('aria-label="已收藏"');
    expect(html).toContain('aria-label="已固定到窗口"');
  });

  it("单张图片放在编辑按钮左侧并支持直接点击放大", () => {
    const html = render({
      images: [{ id: "one", name: "截图1", dataUrl: "data:image/png;base64,AA==" }],
    });
    const imagesIdx = html.indexOf('aria-label="待办图片"');
    const editIdx = html.indexOf('aria-label="编辑待办"');
    expect(imagesIdx).toBeGreaterThan(-1);
    expect(imagesIdx).toBeLessThan(editIdx);
    expect(html).toContain('aria-label="查看图片 截图1"');
    expect(html).not.toContain("todo-item__image-count");
  });

  it("多张图片以堆叠卡片形式渲染在编辑按钮左侧，并显示数量与无嵌套按钮的展开入口", () => {
    const html = render({
      images: [
        { id: "a", name: "图A", dataUrl: "data:image/png;base64,AA==" },
        { id: "b", name: "图B", dataUrl: "data:image/png;base64,AA==" },
        { id: "c", name: "图C", dataUrl: "data:image/png;base64,AA==" },
      ],
    });
    const imagesIdx = html.indexOf('aria-label="待办图片"');
    const editIdx = html.indexOf('aria-label="编辑待办"');
    expect(imagesIdx).toBeGreaterThan(-1);
    expect(imagesIdx).toBeLessThan(editIdx);
    expect(html).toContain('aria-label="展开 3 张待办图片"');
    expect(html).toContain("todo-item__image-count");
    expect(html).toContain('aria-label="查看图片 图A"');
    expect(html).toContain('aria-label="查看图片 图C"');
  });

  it("极简模式下精简时间轴、大号倒计时和默认展开内容，并把编辑收进更多菜单", () => {
    const onEdit = vi.fn();
    const menu = vi.spyOn(taskActionMenu, "TaskActionMenu");
    try {
      const html = render(
        {
          urgency: "medium",
          countdownEnabled: true,
          isTiming: true,
          timingStartedAt: now,
          subtasks: [subtask],
          comment: "仅在需要时查看备注",
          images: [{ id: "bill", name: "账单图", dataUrl: "data:image/png;base64,AA==" }],
        },
        { minimal: true, onEdit },
      );

      expect(html).toContain("is-minimal");
      expect(html).not.toContain("todo-item__time-stack");
      expect(html).not.toContain('class="todo-item__timer"');
      expect(html).not.toContain("timer-display");
      expect(html).not.toContain("urgency-icon--medium");
      expect(html).not.toContain('aria-label="编辑待办"');
      expect(html).not.toContain("核对明细");
      expect(html).not.toContain("仅在需要时查看备注");
      expect(html).toContain("剩余 04:00");
      expect(html).toContain('aria-label="查看 1 张图片"');
      expect(html).toContain('aria-label="查看备注"');
      expect(html).toContain('aria-label="展开子待办"');

      const [{ actions }] = menu.mock.calls[0];
      expect(actions[0].label).toBe("编辑待办");
      actions[0].onSelect();
      expect(onEdit).toHaveBeenCalledOnce();
    } finally {
      menu.mockRestore();
    }
  });

  it("极简模式下仍为高紧急度任务保留火苗提示", () => {
    const html = render({ urgency: "high" }, { minimal: true });
    expect(html).toContain("urgency-icon--high");
  });
});
