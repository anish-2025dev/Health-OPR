# Phases 5–6 — identity platform, control plane, shell

```text
Phase 5, backlog P5-01. Follow ADR 0015, 0016, 0022, 0023 and detailed reference §18.
Expand: identity.identities, identity.memberships, membership roles; backfill one identity + membership per existing user (dry-run report first);
dual-write; token v2 (EdDSA, kid, sub=identity, org, mid, sid, ent_v) issued alongside v1, verifiers accept both; org switcher endpoint and UI;
HRS resolves its own employee context (auth no longer reads employees); app_system role replaces the rls_bypass flag table family by table family;
product lifecycle states and entitlement snapshot with grace. Contract only after a full release on staging.
Tests: same person in two orgs isolated; key rotation without sign-outs; v1/v2 overlap; lifecycle x surface matrix; app role setting rls_bypass sees nothing.

Phase 6, backlog P6-01: extract packages/ui, then packages/product-hrs-ui and product-opr-ui, then apps/web-staff shell (use navigation.js from the demo2 port),
apps/web-console and apps/web-patient as separate builds/origins. Acceptance: HRS-only org downloads no OPR JS; shell shows a product as unavailable
when its API is down; Playwright journeys unchanged.
```
