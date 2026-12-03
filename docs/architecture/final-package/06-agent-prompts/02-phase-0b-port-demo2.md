# Phase 0b — port demo2 product fixes (demo2 itself stays untouched)

```text
Phase 0b. Read CHANGES-FOR-MAIN.md on branch demo2 (read only: git show origin/demo2:CHANGES-FOR-MAIN.md). Do not check out, merge or push demo2.
Create branch port/demo2-fixes from qa. Cherry-pick 0cf21a9 79ef54b 57b871f c7f6ff0 7f44c44 in that order. Port only the web part of 9557b61 by hand.
Where a cherry-pick touches demo-only files (apps/api/scripts/seed-demo.js, demo-seed-more.js, demo-check-pages.js, DEMO.md, render*.yaml, apps/api/src/demo/*),
keep qa's version / do not add them. Resolve conflicts with the QA-era tests on qa.
Also: backlog P0B-02 (missing product row fails closed) with a test.
Acceptance: admin cannot reset/disable another admin; un-purchased product routes return 404 including GET; owner-only permissions as in CHANGES-FOR-MAIN.md §3;
all CI checks and the QA gate green. Write the hospital-facing note about changed admin permissions into docs/PROJECT_CONTEXT.md.
```
