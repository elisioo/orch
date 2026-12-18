# Agent rules

Every coding agent working in this repository reads this file.

## How to work here
- Fix root causes. Do not patch around a problem, and do not leave a comment explaining why a shortcut was acceptable.
- Copy the patterns already in this codebase. If a pattern looks wrong, say so instead of spreading it.
- Behaviour changes come with a test that would fail without the change.
- Never weaken or delete a test, lint rule, or type to get a green run.

## Commands
<!-- List the exact commands: install, test, lint, typecheck, run. -->

## Corrections become checks
When an agent gets something wrong here, prefer adding a lint rule, a type, or a test over adding a line to this file.
A check is enforced every time; a sentence in this file is only read.
