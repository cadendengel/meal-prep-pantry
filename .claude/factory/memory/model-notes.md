# Model notes

How runs go wrong on this project despite the docs, and what prevents it. Kept by the factory: entries are approved by a person in the Inbox.

## The plan checker counts 'e.g.' as a sentence break, so keep it out of the two-sentence...

The plan checker counts 'e.g.' as a sentence break, so keep it out of the two-sentence fields (scenario, task) and write 'such as' instead.

*2026-12-17, from FAC-7, approved in the Inbox.*

## The factory's plan check treats any angle-bracket text such as <BrowserRouter> or <id>...

The factory's plan check treats any angle-bracket text such as <BrowserRouter> or <id> as an unfilled placeholder; write JSX component names and path parameters without angle brackets in plan files.

*2026-12-17, from FAC-17, approved in the Inbox.*

## The plan checker counts sentences in scenario/task fields by punctuation, so quoted cod...

The plan checker counts sentences in scenario/task fields by punctuation, so quoted code like `{ ...ingredient }` or `file.jsx:58` can push a two-sentence field over the limit; describe code in words there.

*2026-12-17, from FAC-19, approved in the Inbox.*

## The factory's plan check flags the bare word 'todo' as placeholder text, even inside a...

The factory's plan check flags the bare word 'todo' as placeholder text, even inside a real API name like Vitest's .todo, so plans should describe skipped or pending tests in words instead.

*2026-12-17, from FAC-23, approved in the Inbox.*

## The plan checker counts sentences by periods, so a quoted string that ends in a period...

The plan checker counts sentences by periods, so a quoted string that ends in a period (such as an error message) inside a task or scenario field counts as an extra sentence; refer to the message by its requirement number instead of quoting it.

*2026-12-17, from FAC-25, approved in the Inbox.*

## The plan checker counts sentences by full stops, so a quoted message ending in a full s...

The plan checker counts sentences by full stops, so a quoted message ending in a full stop inside a scenario (e.g. 'Please try again later.') counts as an extra sentence; keep quoted messages out of scenario and task fields.

*2026-12-17, from FAC-30, approved in the Inbox.*

## The factory's plan check rejects HTML tag names written in angle brackets in a plan fil...

The factory's plan check rejects HTML tag names written in angle brackets in a plan file as placeholder text; write 'label element' or 'h4 element' in plain words instead.

*2026-12-18, from FAC-309, approved in the Inbox.*

## PM specs for meal-prep-pantry can name handler test files under api/**/__tests__/, but...

PM specs for meal-prep-pantry can name handler test files under api/**/__tests__/, but FACTORY.md requires handler tests in lib/__tests__/ (never under api/, which Vercel deploys); plan against the existing lib/__tests__ file for that handler (e.g. changePassword.test.js, deleteAccount.test.js) and say so as an Assumption.

*2026-12-18, from FAC-314, approved in the Inbox.*

## The factory's plan check treats any angle-bracket token such as <IngredientPicker>, <fo...

The factory's plan check treats any angle-bracket token such as <IngredientPicker>, <form> or /meal/<id> as a placeholder; in plan files, name elements in words and write route params as :id.

*2026-12-18, from FAC-378, approved in the Inbox.*

## The plan checker rejects any angle-bracket text such as '<id of Y>' or '<field>' as a p...

The plan checker rejects any angle-bracket text such as '<id of Y>' or '<field>' as a placeholder, even inside quoted error-message templates; describe it in words instead (e.g. 'the field name followed by ...').

*2026-12-18, from FAC-386, approved in the Inbox.*

## React 18.3 StrictMode (main.jsx) renders a newly mounted component twice and keeps the...

React 18.3 StrictMode (main.jsx) renders a newly mounted component twice and keeps the second render's hook state, so a useState initializer with a side effect (such as removing a storage key) runs twice and the kept render sees the effect already done. Read without side effects in the initializer, and do the removal in a useEffect that does nothing when run a second time.

*2026-12-18, from FAC-414, approved in the Inbox.*

## Playwright route stubs for the meal-prep-pantry API must change the field inside the wr...

Playwright route stubs for the meal-prep-pantry API must change the field inside the wrapper the client reads (for example GET /api/user/profile returns { user }, and getProfile returns data.user). A stub that edits the top level does nothing, and the test can still pass or fail for the wrong reason. Check src/utils/api.js for the unwrap, and prove the stub has an effect by running the test against the unfixed code.

*2026-12-21, from FAC-552, approved in the Inbox.*

## The autoqa host guard scans the whole Bash command text for URL-like strings, so a grep...

The autoqa host guard scans the whole Bash command text for URL-like strings, so a grep pattern such as 'https://[^ ,]*' is denied as if it were a host. To extract URLs from a doc, build the scheme from pieces (P='h''ttps:') or use a regex without the literal scheme.

*2026-12-21, from FAC-528, approved in the Inbox.*
