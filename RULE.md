# Project rules

Follow every rule here at all times.

## 1. Run processes in the background

Start every process (shell commands, tests, servers and agents) in the background immediately, so the
conversation can continue while it runs. Don't edit files that a running test is reading.

## 2. Write human-readable, well-documented code

- Use descriptive names, small functions that each do one thing, and one statement per line.
- Start each file with a short comment saying what it is for.
- Document each function, and explain the reason for any choice that isn't obvious.

## 3. Unit tests with 100% code coverage

- All JavaScript has unit tests, with 100% coverage of lines, branches and functions.
- Run `npm test` before calling a change finished. It fails if a test fails or coverage drops below 100%.
- Don't reach 100% by excluding code from the coverage report or by writing tests that check nothing.

## Adding a rule

When a new rule is given, add it to this file.
