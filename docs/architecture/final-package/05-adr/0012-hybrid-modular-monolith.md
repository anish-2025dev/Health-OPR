# 0012: Hybrid modular monolith, not microservices

**Status:** Proposed (2026-11-30)

## Context

Two products (HRS, OPR) and a control plane share organizations, people and permissions. Three reviews compared monolith, modular monolith, microservices and hybrid. Team size and load do not justify network services; product failure isolation is still required.

## Decision

- One repository and one container image.
- Four bounded contexts: platform, identity, hrs, opr, each with its own code folder, schema, migrations, permissions, events, jobs and tests.
- Products can run as separate processes (`PRODUCT_MODE`) when an evidence gate is met (blueprint §5.3).
- No product may need another product online for its core workflows.

## Consequences

Local transactions stay possible inside a product; failure isolation comes from process and pool separation. Extraction into separate deployables remains possible later.

## Alternatives considered

Microservices now (rejected: distributed transactions, operational cost); keep flat modules (rejected: coupling grows).
