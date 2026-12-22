import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import "./DockTooltip.css";

interface TooltipTarget {
  anchor: HTMLElement;
  text: string;
}

const VIEWPORT_PADDING = 8;
const TOOLTIP_OFFSET_X = 16;
const TOOLTIP_OFFSET_Y = 10;

type TooltipPlacement = "right" | "bottom";

function findDockTooltipTarget(container: HTMLElement, rawTarget: EventTarget | null): TooltipTarget | null {
  if (!(rawTarget instanceof Element)) return null;
  const anchor = rawTarget.closest<HTMLElement>("[data-dock-tooltip]");
  if (!anchor || !container.contains(anchor)) return null;
  if (anchor instanceof HTMLButtonElement && anchor.disabled) return null;
  const text = anchor.getAttribute("data-dock-tooltip")?.trim();
  if (!text) return null;
  return { anchor, text };
}

export function DockTooltip({
  containerRef,
  placement = "right",
}: {
  containerRef: RefObject<HTMLElement | null>;
  placement?: TooltipPlacement;
}) {
  const [target, setTarget] = useState<TooltipTarget | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const show = (event: Event) => {
      const next = findDockTooltipTarget(container, event.target);
      if (!next) return;
      setTarget((current) =>
        current && current.anchor === next.anchor && current.text === next.text ? current : next,
      );
    };

    const hideIfLeft = (event: MouseEvent | FocusEvent) => {
      const leaving = findDockTooltipTarget(container, event.target);
      if (!leaving) return;
      const related = event.relatedTarget;
      if (related instanceof Node && leaving.anchor.contains(related)) return;
      setTarget((current) => (current?.anchor === leaving.anchor ? null : current));
    };

    const hide = () => setTarget(null);

    container.addEventListener("mouseover", show);
    container.addEventListener("mouseout", hideIfLeft);
    container.addEventListener("focusin", show);
    container.addEventListener("focusout", hideIfLeft);
    container.addEventListener("click", hide, true);

    return () => {
      container.removeEventListener("mouseover", show);
      container.removeEventListener("mouseout", hideIfLeft);
      container.removeEventListener("focusin", show);
      container.removeEventListener("focusout", hideIfLeft);
      container.removeEventListener("click", hide, true);
    };
  }, [containerRef]);

  useLayoutEffect(() => {
    if (!target || !tooltipRef.current) {
      setPosition(null);
      return;
    }
    const anchor = target.anchor.getBoundingClientRect();
    const box = tooltipRef.current.getBoundingClientRect();
    if (placement === "bottom") {
      const belowTop = anchor.bottom + TOOLTIP_OFFSET_Y;
      const top =
        belowTop + box.height <= window.innerHeight - VIEWPORT_PADDING
          ? belowTop
          : anchor.top - box.height - TOOLTIP_OFFSET_Y;
      setPosition({
        left: Math.max(
          VIEWPORT_PADDING,
          Math.min(
            anchor.left + (anchor.width - box.width) / 2,
            window.innerWidth - box.width - VIEWPORT_PADDING,
          ),
        ),
        top: Math.max(VIEWPORT_PADDING, top),
      });
      return;
    }
    setPosition({
      left: Math.max(
        VIEWPORT_PADDING,
        Math.min(anchor.right + TOOLTIP_OFFSET_X, window.innerWidth - box.width - VIEWPORT_PADDING),
      ),
      top: Math.max(
        VIEWPORT_PADDING,
        Math.min(
          anchor.top + (anchor.height - box.height) / 2,
          window.innerHeight - box.height - VIEWPORT_PADDING,
        ),
      ),
    });
  }, [placement, target]);

  useEffect(() => {
    if (!target) return;
    const { anchor } = target;
    const close = () => setTarget(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };

    const hadDescribedBy = anchor.hasAttribute("aria-describedby");
    if (!hadDescribedBy) {
      anchor.setAttribute("aria-describedby", id);
    }

    document.addEventListener("scroll", close, true);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", close, true);
    window.addEventListener("resize", close);

    const observer = new MutationObserver(() => {
      if (!anchor.isConnected || (anchor instanceof HTMLButtonElement && anchor.disabled)) {
        close();
        return;
      }
      const nextText = anchor.getAttribute("data-dock-tooltip")?.trim();
      if (!nextText) {
        close();
        return;
      }
      setTarget((current) =>
        current && current.anchor === anchor && current.text !== nextText
          ? { anchor, text: nextText }
          : current,
      );
    });
    observer.observe(anchor.parentNode ?? document.body, {
      childList: true,
      attributes: true,
      attributeFilter: ["data-dock-tooltip", "disabled"],
      subtree: true,
    });

    return () => {
      if (!hadDescribedBy && anchor.getAttribute("aria-describedby") === id) {
        anchor.removeAttribute("aria-describedby");
      }
      document.removeEventListener("scroll", close, true);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", close, true);
      window.removeEventListener("resize", close);
      observer.disconnect();
    };
  }, [id, target]);

  if (!target) return null;

  return createPortal(
    <div
      ref={tooltipRef}
      id={id}
      className="dock-tooltip"
      role="tooltip"
      style={
        position
          ? { left: position.left, top: position.top }
          : { left: 0, top: 0, visibility: "hidden" }
      }
    >
      {target.text}
    </div>,
    document.body,
  );
}
