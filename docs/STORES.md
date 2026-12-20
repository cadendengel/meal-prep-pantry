# Stores

## Item input methods

How an item's details get into the app, and where each method works.

| Method | How it works | Browsers |
| --- | --- | --- |
| Typed barcode | Type the 8 to 14 digits in the Barcode field and choose "Look up"; the code is checked, then looked up in Open Food Facts. | Every supported browser. |
| Barcode photo (BarcodeDetector or ZXing WebAssembly) | "Scan a barcode photo" reads UPC-A, UPC-E, EAN-13, EAN-8 or ITF-14 from a photo in the browser, fills the Barcode field and runs the same lookup. | BarcodeDetector: Chrome and Edge on Android and macOS. ZXing WebAssembly (self-hosted, loaded on first use): every other current browser, including Safari on iPhone, iPad and Mac, Firefox, and Chrome and Edge on Windows and Linux. |
