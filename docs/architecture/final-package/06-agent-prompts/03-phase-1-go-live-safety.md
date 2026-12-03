# Phase 1 — go-live safety

```text
Phase 1, backlog P1-01..P1-06. Work item by item, each as its own PR, in this order: P1-04 (OTP outside transactions, fail-closed OTP limits),
P1-03 (HKDF keys with kid; sid in platform and patient tokens), P1-02 (TOTP MFA for platform admins first, then owners/admins; console origin),
P1-05 (release workflow: build once, Trivy, SBOM, cosign, push; update.sh deploys by digest), P1-01 (WAL archiving + PITR drill script and systemd timer),
P1-06 (OpenTelemetry traces/metrics, alert rules).
Constraints: keep deploy/oracle as the only deployment target; no Render; do not add paid services without asking (owner decision Q-11).
For P1-01 extend deploy/oracle/scripts/restore-drill.sh to restore to a timestamp and compare. Rehearse in the CI deploy-kit job.
Acceptance criteria are in the final blueprint §6 Phase 1 row and §7.
```
