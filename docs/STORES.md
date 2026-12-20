# Stores and input methods

How items get into the app, and (once FAC-497 lands) which stores each method reaches. The
research behind the store side is in [research/add-to-cart.md](research/add-to-cart.md).

## Item input methods

- Typed barcode lookup on /items (Open Food Facts, then the "Check the product" dialog)
- Nutrition label photo (OCR) or pasted label text, on a meal's ingredient row
- Entry by hand on /items
- Scan groceries mode (/pantry/scan): look up, check and save one item after another; a barcode
  already on a saved item asks "Update {name}", "Add as a new size" or "Cancel"
