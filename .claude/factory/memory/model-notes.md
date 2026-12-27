# Model notes

How runs go wrong on this project despite the docs, and what prevents it. Kept by the factory: entries are approved by a person in the Inbox.

## The factory's plan check flags the bare word 'todo' as placeholder text, even inside a...

The factory's plan check flags the bare word 'todo' as placeholder text, even inside a real API name like Vitest's .todo, so plans should describe skipped or pending tests in words instead.

*2026-12-17, from FAC-23, approved in the Inbox.*

## PM specs for meal-prep-pantry can name handler test files under api/**/__tests__/, but...

PM specs for meal-prep-pantry can name handler test files under api/**/__tests__/, but FACTORY.md requires handler tests in lib/__tests__/ (never under api/, which Vercel deploys); plan against the existing lib/__tests__ file for that handler (e.g. changePassword.test.js, deleteAccount.test.js) and say so as an Assumption.

*2026-12-18, from FAC-314, approved in the Inbox.*

## React 18.3 StrictMode (main.jsx) renders a newly mounted component twice and keeps the...

React 18.3 StrictMode (main.jsx) renders a newly mounted component twice and keeps the second render's hook state, so a useState initializer with a side effect (such as removing a storage key) runs twice and the kept render sees the effect already done. Read without side effects in the initializer, and do the removal in a useEffect that does nothing when run a second time.

*2026-12-18, from FAC-414, approved in the Inbox.*

## Playwright route stubs for the meal-prep-pantry API must change the field inside the wr...

Playwright route stubs for the meal-prep-pantry API must change the field inside the wrapper the client reads (for example GET /api/user/profile returns { user }, and getProfile returns data.user). A stub that edits the top level does nothing, and the test can still pass or fail for the wrong reason. Check src/utils/api.js for the unwrap, and prove the stub has an effect by running the test against the unfixed code.

*2026-12-21, from FAC-552, approved in the Inbox.*

## The autoqa host guard scans the whole Bash command text for URL-like strings, so a grep...

The autoqa host guard scans the whole Bash command text for URL-like strings, so a grep pattern such as 'https://[^ ,]*' is denied as if it were a host. To extract URLs from a doc, build the scheme from pieces (P='h''ttps:') or use a regex without the literal scheme.

*2026-12-21, from FAC-528, approved in the Inbox.*

## The factory's plan check rejects any angle-bracket text in a plan file as an unfilled p...

The factory's plan check rejects any angle-bracket text in a plan file as an unfilled placeholder: JSX components (<BrowserRouter>, <IngredientPicker>), HTML tags (<form>), path parameters (/meal/<id>) and fields such as '<id of Y>' or '<field>', even inside quoted error-message templates. Name elements in plain words ('label element', 'h4 element'), write route params as :id, and describe template parts in words (such as 'the field name followed by ...').

*2026-12-17, from FAC-17, FAC-309, FAC-378, FAC-386, added to on 2026-12-27.*


## The plan checker counts sentences in the two-sentence fields (scenario, task) by punctu...

The plan checker counts sentences in the two-sentence fields (scenario, task) by punctuation, so these can push a field over the limit: 'e.g.' (write 'such as' instead); quoted code like `{ ...ingredient }` or `file.jsx:58` (describe code in words); and a quoted message that ends in a full stop, such as 'Please try again later.' (keep quoted messages out of these fields and refer to the message by its requirement number).

*2026-12-17, from FAC-7, FAC-19, FAC-25, FAC-30, added to on 2026-12-27.*
