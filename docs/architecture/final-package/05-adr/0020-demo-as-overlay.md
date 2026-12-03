# 0020: Demo as a configuration overlay of main

**Status:** Proposed (2026-11-30)

## Context

`demo2` is a long-lived fork; fixes must be ported by hand and an accidental merge already happened (PR #32/#33).

## Decision

- Demo = release tag of `main` + `infrastructure/compose/demo.yml` + `DEMO_MODE` flags + demo seed package.
- `demo2` stays untouched until the owner switches (Q-1).

## Consequences

One codebase; demo shows the real product.

## Alternatives considered

Keep the fork (rejected long-term).
