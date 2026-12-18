import { useEffect, useRef } from 'react';

const FOCUSABLE = 'button, [href], input, select, textarea';

/**
 * The enabled focusable elements inside a container, in document order.
 *
 * @param {HTMLElement | null} container
 * @returns {HTMLElement[]}
 */
function getFocusable(container) {
  if (!container) return [];
  return [...container.querySelectorAll(FOCUSABLE)].filter((el) => !el.disabled);
}

/**
 * Keyboard and focus handling for a modal dialog.
 *
 * While `open` is true this:
 * - saves the element that had focus, and focuses `initialFocusRef.current`
 *   (or else the first enabled focusable element in the container),
 * - calls `onClose` on Escape,
 * - wraps Tab and Shift+Tab between the first and last enabled focusable
 *   elements in the container.
 *
 * When `open` turns false or the component unmounts, focus goes back to the
 * saved element.
 *
 * The effect re-runs only when `open` changes: the latest `onClose` is read
 * from a ref, so callers may pass an inline handler without focus jumping
 * back to the start on every render.
 *
 * Do not put autoFocus inside the dialog: React applies it before this
 * effect runs, so the saved element would be inside the dialog.
 *
 * @param {object} options
 * @param {boolean} options.open - True while the dialog is shown
 * @param {{ current: HTMLElement | null }} options.containerRef - The dialog element
 * @param {{ current: HTMLElement | null }} [options.initialFocusRef] - Element to focus on open
 * @param {() => void} [options.onClose] - Called on Escape
 */
export function useModalFocus({ open, containerRef, initialFocusRef, onClose }) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return undefined;

    const previouslyFocused = document.activeElement;
    const initial = initialFocusRef?.current || getFocusable(containerRef.current)[0];
    initial?.focus();

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = getFocusable(containerRef.current);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
    // Only `open`: the refs are stable and onClose is read from onCloseRef.
  }, [open]);
}
