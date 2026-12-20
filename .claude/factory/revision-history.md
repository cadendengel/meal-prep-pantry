# Revision history

## 2026-12-20 · FAC-508 · round 1
**Found:** /items/{id} was 2909 px wide at 390 px when a meal using the item had a 200-character name with no spaces (the API accepts that length).
**Root cause:** overflow-wrap was added to the item's own fields and title but not to the used-in list, and the AC-9 test only made the item's own text long, not the meal names it shows.
**Fix:** .item-uses li gets min-width: 0 and overflow-wrap: anywhere; the 390 px test now seeds a meal named 'M'.repeat(200) and checks the view and the delete dialog.
## 2026-12-20 · FAC-507 · round 1
**Found:** at 390 px, /items with an item named 'Rindfleischetikettierungsüberwachung' (one 36-character word) scrolled sideways (scrollWidth 501 against clientWidth 390).
**Root cause:** nothing in src/styles.css let long words break, so an unbreakable name set the card's min-content width and widened the grid track past the screen; older than the card, and the mobile spec only seeded short names.
**Fix:** .meal-card gets overflow-wrap: anywhere; mobile.spec.js adds a test with that 36-character name, which failed before the CSS change and passes after it.

## 2026-12-16 · FAC-28 · round 3
**Found:** a 100-character name containing U+20BB7, and a 51-emoji name, got 400 "Name must be 100 characters or fewer" from POST /api/auth/register.
**Root cause:** the limit checked trimmed.length, which counts UTF-16 units, so every character above U+FFFF counted twice.
**Fix:** validateUserName counts code points (a for...of loop that stops at 101) for the limit; unit and e2e tests cover U+20BB7 and emoji names at and over 100 characters.

## 2026-12-16 · FAC-28 · round 2
**Found:** 100 letters wrapped in U+0085 got 400 "Name must be 100 characters or fewer", and '\u0085Pat\u0085' was stored untrimmed.
**Root cause:** the round-1 fix widened only the blank check to \p{White_Space}; the length limit and the stored value still used trim(), so the three disagreed on what whitespace is.
**Fix:** one trimUserName helper in lib/validation.js (a linear scan for \s or \p{White_Space} from each end) now drives the blank check, the length limit and the name register.js stores; unit and e2e tests cover U+0085 around a name.

## 2026-12-16 · FAC-28 · round 1
**Found:** a name of only U+0085 (NEXT LINE) passed validateUserName, so POST /api/auth/register returned 201 and created a blank-named account.
**Root cause:** the blank check used String.prototype.trim(), which does not remove every Unicode whitespace character (U+0085 among them).
**Fix:** validateUserName treats a name made only of \s or \p{White_Space} characters as blank; unit and e2e tests now cover U+0085.

## 2026-12-15 · FAC-10 · round 1
**Found:** typing 150 g key by key for a 1 cup (240g) ingredient left 'Amount used' at 1.010 g and saved 0.0042 servings.
**Root cause:** the controlled amount field redrew servingsUsed (rounded to 4 decimals each keystroke) back at 2 decimals, so once one serving exceeded ~100 of the chosen unit the redraw replaced the typing mid-entry.
**Fix:** IngredientRow keeps the typed text as a draft and shows it while the stored servings, units, serving size and density still match; a key-by-key e2e test covers 150 g, 200 ml and 236.6 ml.