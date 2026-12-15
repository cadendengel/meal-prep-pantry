# Revision history

## 2026-12-15 · FAC-10 · round 1
**Found:** typing 150 g key by key for a 1 cup (240g) ingredient left 'Amount used' at 1.010 g and saved 0.0042 servings.
**Root cause:** the controlled amount field redrew servingsUsed (rounded to 4 decimals each keystroke) back at 2 decimals, so once one serving exceeded ~100 of the chosen unit the redraw replaced the typing mid-entry.
**Fix:** IngredientRow keeps the typed text as a draft and shows it while the stored servings, units, serving size and density still match; a key-by-key e2e test covers 150 g, 200 ml and 236.6 ml.
