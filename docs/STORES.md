# Stores and input methods

A living matrix of the ways a product gets into Meal Prep Pantry and the stores the app can work
with. Update it whenever an input method or a store is added, or a source's terms or limits change.

Legend: ✅ in the app · 🟡 planned · ❓ not verified · ❌ no free route

## Item input methods

How a product's identity and nutrition get into the app, whatever store it is bought at.

| Method | Status | Gives | Limits and notes |
|---|---|---|---|
| Manual entry | ✅ | everything | always the fallback |
| Typed barcode → Open Food Facts | ✅ | name, brand, package size, serving, macros, density | free, no key; every value is checked in the "Check the product" dialog; often per 100 g only |
| Label photo → OCR (Tesseract) | ✅ | serving, servings per container, macros | least accurate; runs in the browser (meal ingredient rows) |
| Pasted label text | ✅ | serving, servings per container, macros | meal ingredient rows |
| Barcode + label photo (OCR fills nutrition the databases lack) | ✅ | barcode names the product, OCR fills serving, servings per container and macros | in the barcode "Check the product" dialog (Pantry and meal rows); offered first when the databases have no nutrition; the photo is not saved and the result is not written to any shared cache |
