# 0022: Row-level security without an application-settable bypass

**Status:** Proposed (2026-11-30)

## Context

Policies allow `app.rls_bypass = 'on'`, which the application role can set itself.

## Decision

- Separate `app_system` role with BYPASSRLS and a small pool for pre-tenant lookups, console aggregates and cross-tenant jobs.
- Tenant policies check only `organization_id = current_setting(...)`.
- pgTAP test: app roles setting the flag see no foreign rows.

## Consequences

RLS protects against SQL-level compromise, not only forgotten filters.

## Alternatives considered

Keep flag (rejected).
