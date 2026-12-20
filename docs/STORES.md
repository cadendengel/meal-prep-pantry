# Stores and input methods

How items get into the app, and (once FAC-497 lands) which stores each method reaches. The
research behind the store side is in [research/add-to-cart.md](research/add-to-cart.md).

## Item input methods

- Typed barcode lookup on /items (Open Food Facts, then the "Check the product" dialog): type the
  8 to 14 digits in the Barcode field and choose "Look up". Works in every supported browser.
- Barcode photo (BarcodeDetector or ZXing WebAssembly): "Scan a barcode photo" reads UPC-A, UPC-E,
  EAN-13, EAN-8 or ITF-14 from a photo in the browser, fills the Barcode field and runs the same
  lookup. BarcodeDetector is used on Chrome and Edge on Android and macOS; every other current
  browser (Safari on iPhone, iPad and Mac, Firefox, Chrome and Edge on Windows and Linux) uses the
  self-hosted ZXing WebAssembly decoder, loaded on first use.
- Nutrition label photo (OCR) or pasted label text, on a meal's ingredient row
- Entry by hand on /items
- Scan groceries mode (/pantry/scan): look up, check and save one item after another; a barcode
  already on a saved item asks "Update {name}", "Add as a new size" or "Cancel"
