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
