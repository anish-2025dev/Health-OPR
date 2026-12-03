# 0021: MFA for privileged roles

**Status:** Proposed (2026-11-30)

## Context

Platform admins, owners and admins sign in with a password only; the console shares the tenant app origin.

## Decision

- TOTP (WebAuthn later) mandatory for platform admins, owners, admins; recovery codes.
- Step-up re-authentication for payroll approval, role changes, suspensions.
- Console served on its own origin.

## Consequences

Strong protection of cross-tenant and payroll powers; enrolment support needed.

## Alternatives considered

SMS OTP as second factor (rejected for privileged roles).
