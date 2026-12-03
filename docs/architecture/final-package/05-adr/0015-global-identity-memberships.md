# 0015: Global identity with organization memberships

**Status:** Proposed (2026-11-30)

## Context

`users` rows belong to one organization and email is globally unique, so one person cannot work for two organizations and SSO is impossible. This supersedes the pilot decision recorded in the context of ADR 0008.

## Decision

- `identity.identities` (person), `identity.memberships` (identity x organization), product-namespaced roles per membership.
- Access tokens are issued per active organization; switching organization issues a new token.
- Employees keep company code + mobile + OTP; patients remain a separate realm.
- Introduced by expand/contract with a backfill of one identity and one membership per existing user.

## Consequences

Multi-company users and SSO become possible; auth code is rewritten in stages behind dual tokens.

## Alternatives considered

Keep tenant-scoped users (rejected: blocks commercial requirements).
