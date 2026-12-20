import React, { useRef } from 'react';
import { useModalFocus } from '../hooks/useModalFocus.js';

/**
 * A modal confirmation, replacing window.confirm.
 *
 * Traps focus, closes on Escape, and returns focus to the trigger.
 *
 * With secondaryLabel and onSecondary both set, a third button sits between
 * confirm and cancel.
 */
function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onCancel,
  secondaryLabel,
  onSecondary,
}) {
  const dialogRef = useRef(null);
  const confirmRef = useRef(null);

  useModalFocus({ open, containerRef: dialogRef, initialFocusRef: confirmRef, onClose: onCancel });

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        ref={dialogRef}
      >
        <h3 id="confirm-title">{title}</h3>
        <p id="confirm-message">{message}</p>
        <div className="modal-actions">
          <button
            type="button"
            ref={confirmRef}
            className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button type="button" className="btn btn-secondary" onClick={onSecondary}>
              {secondaryLabel}
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmDialog;
