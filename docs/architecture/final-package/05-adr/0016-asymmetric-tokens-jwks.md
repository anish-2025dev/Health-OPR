# 0016: Asymmetric access tokens with key IDs

**Status:** Proposed (2026-11-30)

## Context

All tokens and OTP HMACs derive from one `APP_SECRET_KEY` with no key ID; separately deployed verifiers would need the signing secret.

## Decision

- Immediately: HKDF per-purpose keys and a `kid` header; current and previous key accepted.
- Identity phase: EdDSA (Ed25519) access tokens, JWKS endpoint, 90-day rotation with overlap.
- Tokens carry `sid`; every verifier checks session revocation (cached briefly).

## Consequences

Rotation without mass sign-out; verifiers cannot mint tokens.

## Alternatives considered

Keep HS256 single secret (rejected).
