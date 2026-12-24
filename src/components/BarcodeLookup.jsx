import React, { useEffect, useId, useRef, useState } from 'react';
import { lookupBarcode, isPlausibleBarcode, barcodeProblem } from '../utils/foodFacts.js';
import { normalizeGtin, lookupCode } from '../../lib/gtin.js';
import { useToast } from './Toast.jsx';
import ProductConfirmDialog from './ProductConfirmDialog.jsx';
import { decodeBarcodeFromImage, canUseCamera, cameraErrorMessage } from '../utils/barcodeScan.js';
import CameraScanner from './CameraScanner.jsx';

/**
 * Look a barcode up through the server (Open Food Facts and other free product
 * databases), show the product in a dialog where every value can be checked
 * and edited, and hand the edited product to the
 * caller once the user picks "Use these values". Cancel changes nothing and
 * keeps the typed barcode.
 *
 * Typing a barcode is faster and far more accurate than photographing a
 * label, so this is offered ahead of OCR. A photo of the barcode can be read
 * too: the decoded code is filled in and looked up as if typed. Where the
 * browser can open a camera, 'Scan with camera' reads the code from a live
 * preview the same way; a denied or missing camera closes the scanner with a
 * toast, and typing and the photo stay usable. Without navigator.mediaDevices
 * (an http page or an old browser) the camera button is not shown.
 *
 * onFound may return false to say the result was not applied (the row it
 * belongs to was deleted); the success toast is then skipped. Any other return
 * value, including undefined, shows it.
 *
 * Optional hand-offs for pages that own the dialog themselves:
 * - onProduct(found): called with the looked-up product instead of opening
 *   the dialog here (no "Found" toast); the field is cleared.
 * - onNotFound(gtin14): called after the not-found toast.
 * - onBarcodeChange(text): called with the field's text whenever it changes,
 *   whether typed, read from a photo or the camera, or emptied.
 * - inputRef: attached to the barcode <input>, so the page can focus it.
 * - resetKey: the field is emptied when this changes, for a code the page
 *   has finished with without a product from the lookup.
 */
function BarcodeLookup({
  onFound, onProduct, onNotFound, onBarcodeChange, inputRef, resetKey, disabled = false,
}) {
  const inputId = useId();
  const [barcode, setBarcode] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const fileInputRef = useRef(null);
  const toast = useToast();

  useEffect(() => setBarcode(''), [resetKey]);
  useEffect(() => onBarcodeChange?.(barcode), [barcode]);

  const handleLookup = async (code = barcode) => {
    const trimmed = code.trim();
    if (!isPlausibleBarcode(trimmed)) {
      toast.error('Enter a barcode of 8 to 14 digits.');
      return;
    }
    // A wrong length or check digit is caught here, before any request.
    const problem = barcodeProblem(trimmed);
    if (problem) {
      toast.error(problem);
      return;
    }

    setBusy(true);
    try {
      const found = await lookupBarcode(lookupCode(normalizeGtin(trimmed)));
      if (!found) {
        toast.error(`No product found for ${trimmed}. Enter the values by hand, or scan the label.`);
        onNotFound?.(normalizeGtin(trimmed));
        return;
      }

      if (onProduct) {
        setBarcode('');
        onProduct(found);
        return;
      }
      setPending(found);
    } catch (error) {
      toast.error(error.message || 'Barcode lookup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = (edited) => {
    const found = pending;
    setPending(null);
    const applied = onFound(edited);
    // The edited product: a label photo read in the dialog makes it per serving.
    const note = edited.perServingSource === '100g'
      ? ' Values are per 100 g, because the product lists no serving size.'
      : '';
    if (applied !== false) {
      const from = found.sourceLabel ? ` in ${found.sourceLabel}` : '';
      toast.success(`Found ${edited.name || found.name}${from}.${note} Check the numbers before saving.`);
    }
    setBarcode('');
  };

  const handlePhoto = async (e) => {
    const file = e.target.files && e.target.files[0];
    // Cleared so that picking the same photo again fires a change.
    e.target.value = '';
    if (!file) return;

    setScanning(true);
    let result;
    try {
      result = await decodeBarcodeFromImage(file);
    } catch (error) {
      toast.error(error && error.code === 'decoder-load'
        ? 'The barcode reader could not load. Type the number instead.'
        : 'No barcode found in that photo. Try a sharper, closer photo, or type the number.');
      return;
    } finally {
      setScanning(false);
    }

    if (!result) {
      toast.error('No barcode found in that photo. Try a sharper, closer photo, or type the number.');
      return;
    }
    setBarcode(result.text);
    await handleLookup(result.text);
  };

  const handleCameraCode = (code) => {
    setCameraOpen(false);
    setBarcode(code);
    handleLookup(code);
  };

  const handleCameraError = (error) => {
    setCameraOpen(false);
    toast.error(cameraErrorMessage(error));
  };

  const locked = disabled || busy || scanning;
  const cameraUsable = canUseCamera();

  return (
    <div className="barcode-lookup">
      <label htmlFor={inputId}>Barcode</label>
      <div className="barcode-row">
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={barcode}
          onChange={(e) => setBarcode(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleLookup(); } }}
          placeholder="e.g. 0123456789012"
          disabled={locked}
        />
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => handleLookup()}
          disabled={locked}
        >
          {busy ? 'Looking up...' : 'Look up'}
        </button>
      </div>
      <div className="barcode-scan">
        {cameraUsable && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setCameraOpen(true)}
            disabled={locked}
          >
            Scan with camera
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => fileInputRef.current && fileInputRef.current.click()}
          disabled={locked}
        >
          {scanning ? 'Reading...' : 'Scan a barcode photo'}
        </button>
        {/* No label: getByLabel('Barcode') must keep matching the text field only. */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhoto}
          hidden
        />
      </div>
      <span className="field-hint">
        Looks the code up in Open Food Facts and other free product databases.
      </span>
      {cameraOpen && (
        <CameraScanner
          onDetected={handleCameraCode}
          onError={handleCameraError}
          onClose={() => setCameraOpen(false)}
        />
      )}
      <ProductConfirmDialog
        open={pending !== null}
        product={pending}
        onConfirm={handleConfirm}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}

export default BarcodeLookup;
