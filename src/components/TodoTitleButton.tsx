import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import "./TodoTitleButton.css";

const VIEWPORT_MARGIN = 10;
const TOOLTIP_GAP = 8;

interface TodoTitleButtonProps {
  title: string;
  className: string;
  onClick: () => void;
  actionLabel?: string;
}

export function TodoTitleButton({ title, className, onClick, actionLabel }: TodoTitleButtonProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    arrowLeft: number;
    maxHeight: number;
    above: boolean;
  }>();

  const dismiss = useCallback(() => {
    setOpen(false);
    setPosition(undefined);
  }, []);

  useLayoutEffect(() => {
    const button = buttonRef.current;
    const tooltip = tooltipRef.current;
    const text = textRef.current;
    if (!open || !button || !tooltip || !text) return;
    if (button.scrollWidth <= button.clientWidth) {
      dismiss();
      return;
    }

    const anchor = button.getBoundingClientRect();
    const { width } = tooltip.getBoundingClientRect();
    const borderHeight = tooltip.offsetHeight - tooltip.clientHeight;
    const height = text.scrollHeight + borderHeight;
    const roomBelow = window.innerHeight - anchor.bottom - TOOLTIP_GAP - VIEWPORT_MARGIN;
    const roomAbove = anchor.top - TOOLTIP_GAP - VIEWPORT_MARGIN;
    const above = height > roomBelow && roomAbove > roomBelow;
    const maxHeight = Math.max(0, above ? roomAbove : roomBelow);
    const center = (anchor.left + anchor.right) / 2;
    const left = Math.max(VIEWPORT_MARGIN, Math.min(
      center - width / 2, window.innerWidth - width - VIEWPORT_MARGIN,
    ));

    setPosition({
      top: above ? anchor.top - TOOLTIP_GAP - Math.min(height, maxHeight) : anchor.bottom + TOOLTIP_GAP,
      left,
      arrowLeft: Math.max(12, Math.min(center - left, width - 12)),
      maxHeight: Math.max(0, maxHeight - borderHeight),
      above,
    });
  }, [dismiss, open, title]);

  useEffect(() => {
    if (!open) return;

    const onScroll = (event: Event) => {
      if (event.target instanceof Node && tooltipRef.current?.contains(event.target)) return;
      dismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };

    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [dismiss, open]);

  function showIfTruncated(button: HTMLButtonElement) {
    setOpen(button.scrollWidth > button.clientWidth);
  }

  function onPointerLeave(event: PointerEvent<HTMLElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && (buttonRef.current?.contains(next) || tooltipRef.current?.contains(next))) return;
    if (!buttonRef.current?.matches(":focus-visible")) dismiss();
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        aria-label={actionLabel ? `${title}，${actionLabel}` : undefined}
        onPointerEnter={event => {
          if (event.pointerType !== "touch") showIfTruncated(event.currentTarget);
        }}
        onPointerLeave={onPointerLeave}
        onFocus={event => {
          if (event.currentTarget.matches(":focus-visible")) showIfTruncated(event.currentTarget);
        }}
        onBlur={dismiss}
        onClick={() => {
          dismiss();
          onClick();
        }}
      >
        {title}
      </button>
      {open && createPortal(
        <div
          ref={tooltipRef}
          className="todo-title-tooltip"
          data-placement={position?.above ? "above" : "below"}
          aria-hidden="true"
          onPointerLeave={onPointerLeave}
          style={{ top: position?.top, left: position?.left, visibility: position ? undefined : "hidden" }}
        >
          <div className="todo-title-tooltip__arrow" style={{ left: position?.arrowLeft }} />
          <div ref={textRef} className="todo-title-tooltip__text" style={{ maxHeight: position?.maxHeight }}>
            {title}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
