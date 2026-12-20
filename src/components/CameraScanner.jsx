import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocus } from '../hooks/useModalFocus.js';
import { decodeBarcodeFromImage } from '../utils/barcodeScan.js';
import { hasValidCheckDigit } from '../../lib/gtin.js';

/** About four frames a second. */
const FRAME_INTERVAL_MS = 250;

function stopStream(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}

/**
 * A live rear-camera preview that reads barcodes from its frames.
 *
 * Mount it only while it is open: unmounting is how it closes, and every way
 * out (a code found, Cancel, Escape, an error, the page hidden, the parent
 * going away) stops all camera tracks so the camera light goes off.
 *
 * Frames are decoded in the browser and never stored or sent.
 *
 * @param {object} props
 * @param {(code: string) => void} props.onDetected - The first code with a valid check digit
 * @param {(error: Error) => void} props.onError - getUserMedia failed, or the reader could not load
 * @param {() => void} props.onClose - Cancel, Escape, or the page was hidden
 */
function CameraScanner({ onDetected, onError, onClose }) {
  const headingId = useId();
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const videoRef = useRef(null);
  // The latest handlers, so the camera effect runs once per mount.
  const handlers = useRef({ onDetected, onError, onClose });
  useEffect(() => {
    handlers.current = { onDetected, onError, onClose };
  });

  useModalFocus({ open: true, containerRef: dialogRef, initialFocusRef: cancelRef, onClose });

  useEffect(() => {
    let cancelled = false;
    let stream = null;
    let timer = null;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');

    const stop = () => {
      cancelled = true;
      clearTimeout(timer);
      stopStream(stream);
      if (video) video.srcObject = null;
    };

    const tick = async () => {
      if (cancelled) return;
      if (video && video.videoWidth > 0 && video.videoHeight > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        let result = null;
        try {
          result = await decodeBarcodeFromImage(canvas);
        } catch (error) {
          if (cancelled) return;
          if (error && error.code === 'decoder-load') {
            stop();
            handlers.current.onError(error);
            return;
          }
        }
        if (cancelled) return;
        if (result && hasValidCheckDigit(result.text)) {
          stop();
          handlers.current.onDetected(result.text);
          return;
        }
      }
      // Chained, never setInterval: one ZXing decode can take longer than a frame.
      timer = setTimeout(tick, FRAME_INTERVAL_MS);
    };

    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      .then((granted) => {
        if (cancelled) {
          // Closed while the permission prompt was open.
          stopStream(granted);
          return;
        }
        stream = granted;
        if (video) {
          video.srcObject = granted;
          // A failed play() (autoplay rules) is not a camera error.
          const playing = video.play();
          if (playing && typeof playing.catch === 'function') playing.catch(() => {});
        }
        timer = setTimeout(tick, FRAME_INTERVAL_MS);
      })
      .catch((error) => {
        if (cancelled) return;
        stop();
        handlers.current.onError(error);
      });

    const onVisibility = () => {
      if (!document.hidden || cancelled) return;
      stop();
      handlers.current.onClose();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, []);

  return createPortal(
    <div className="modal-backdrop">
      <div
        ref={dialogRef}
        className="modal camera-scanner"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
      >
        <h3 id={headingId}>Scan a barcode</h3>
        <p className="field-hint">Hold the barcode inside the frame. It is read as soon as it is sharp.</p>
        <video ref={videoRef} playsInline muted autoPlay aria-label="Camera preview" />
        <div className="modal-actions">
          <button ref={cancelRef} type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default CameraScanner;
