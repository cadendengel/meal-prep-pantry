# Revision history

## 2026-12-16 · FAC-28 · round 1
**Found:** a name of only U+0085 (NEXT LINE) passed validateUserName, so POST /api/auth/register returned 201 and created a blank-named account.
**Root cause:** the blank check used String.prototype.trim(), which does not remove every Unicode whitespace character (U+0085 among them).
**Fix:** validateUserName treats a name made only of \s or \p{White_Space} characters as blank; unit and e2e tests now cover U+0085.

## 2026-12-15 · FAC-10 · round 1
**Found:** typing 150 g key by key for a 1 cup (240g) ingredient left 'Amount used' at 1.010 g and saved 0.0042 servings.
**Root cause:** the controlled amount field redrew servingsUsed (rounded to 4 decimals each keystroke) back at 2 decimals, so once one serving exceeded ~100 of the chosen unit the redraw replaced the typing mid-entry.
**Fix:** IngredientRow keeps the typed text as a draft and shows it while the stored servings, units, serving size and density still match; a key-by-key e2e test covers 150 g, 200 ml and 236.6 ml.
