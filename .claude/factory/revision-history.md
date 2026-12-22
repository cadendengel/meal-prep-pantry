# Revision history

## 2026-12-22 · FAC-736 · round 1
**Found:** on /items at 390 and 360 px wide, two error toasts covered the whole Retry button after one failed retry, even scrolled to the bottom.
**Root cause:** error toasts stay until dismissed and load() pushed a new one on every failure; on phones the toast stack is full width over the bottom of the page, where Retry is the last thing, and the tests only checked Retry at desktop size.
**Fix:** Items.jsx keeps one list-error toast: a new failure replaces it and a successful load clears it, and .list-load-error leaves 8rem below Retry at phone widths, because even one toast covered half of it; mobile.spec.js checks Retry is uncovered after repeated failures at three phone sizes.

## 2026-12-20 · FAC-508 · round 1
**Found:** /items/{id} was 2909 px wide at 390 px when a meal using the item had a 200-character name with no spaces (the API accepts that length).
**Root cause:** overflow-wrap was added to the item's own fields and title but not to the used-in list, and the AC-9 test only made the item's own text long, not the meal names it shows.
**Fix:** .item-uses li gets min-width: 0 and overflow-wrap: anywhere; the 390 px test now seeds a meal named 'M'.repeat(200) and checks the view and the delete dialog.
## 2026-12-20 · FAC-520 · round 1
**Found:** A clear UPC-E barcode photo showed 'No barcode found' on every browser using the ZXing reader (iPhone Safari, Firefox, Chrome on Windows/Linux).
**Root cause:** zxing-wasm 3.1.9 returns a UPC-E already expanded as 13 digits ('0042100005264'), but barcodeScan.js passed it to expandUpcE, which takes only the 8 printed digits, so the read was dropped; the unit test mocked an assumed 8-digit shape instead of the real reader's output.
**Fix:** A UPC-E result is turned into its 12-digit UPC-A from 8, 12 or 13 digits; a unit test runs the real reader on a new e2e/fixtures/barcode-upce.png and barcode-scan.spec.js checks the photo fills 042100005264 and opens the lookup.
## 2026-12-20 � FAC-509 � round 1
**Found:** deleting an item edited after the meal's last save changed the meal's totals back to the old copy (AC-5); Duplicate of a meal linked to an item with a pre-FAC-140 unit ('cups') got 400 'Invalid unit' (AC-9 must-not).
**Root cause:** a linked row's stored fields were refreshed only on meal save, so once the item was gone the stale copy showed; and the meals API overlaid the item's raw servingSizeUnit, which the meal validator refuses, onto resolved rows.
**Fix:** DELETE /api/ingredients/:id now writes the item's current values into every linked row of the user's meals before deleting (lib/mealItems.js snapshotItemInRows); itemValues reads an unknown unit as 'serving', like fromPantry and buildMealIngredient.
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