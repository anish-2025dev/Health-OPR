# Health-OPR / Suntek Ecosystem — Architecture Diagrams

> **Classification Key:** `[VERIFIED IN CODE]` reflects the directly inspected `demo2` workspace snapshot. `[DOCUMENTED IN REPO]` reflects docs/blueprints not directly runtime-verified in this environment. `[PROPOSED TARGET]` reflects the recommended target architecture.

---

## Diagram 1: Current System & Surface Topology `[VERIFIED IN CODE]`

```mermaid
flowchart TB
  subgraph Clients["Browser & External Clients"]
    Staff["Staff & Employee Browsers\n(staff / mgt / ops surfaces)"]
    Patient["Patient Browser\n(VITE_APP_SURFACE=patient)"]
    Platform["Platform Operator Browser\n(/platform or VITE_APP_SURFACE=platform)"]
    MetaWA["Meta WhatsApp Cloud API\nWebhook POST /api/v1/webhooks/whatsapp"]
  end

  subgraph Edge["Edge / Hosting Topologies"]
    Caddy["Target Production Edge: Caddy 2.8\n(deploy/oracle/Caddyfile)\nHTTPS + /api/* reverse proxy"]
    DemoServe["demo2 Single Service (render.yaml)\nDEMO_SERVE_WEB=true serves / & /patient/"]
  end

  subgraph API["Single Node.js Express 5 Monolith (apps/api/src/server.js)"]
    Shared["Shared Foundation\n/auth /organizations /branches\n/users /audit-logs /subscriptions /agreements"]
    MGT["Suntek-HRS Router (/mgt & /)\nwithProductGate(SUNTEK_MGT)\norg-structure, hr-*, device, tasks, messages, analytics"]
    OPS["Suntek-OPR Router (/ops & /)\nwithProductGate(SUNTEK_OPS)\npatients, privacy, clinic, patient-auth, portal, whatsapp"]
    PLAT["Platform Router (/platform)\nplatform_admins JWT"]
    Jobs["In-Process setInterval Workers\nwhatsapp_retry (60s), expiry_warnings (15m),\nclaim_retention (1h), task_reminders (1h)"]
  end

  subgraph Data["Shared Data & External Providers"]
    PG[("PostgreSQL 17\n73 Tables in 1 public schema\nFORCED RLS on tenant tables")]
    Redis[("Redis 7.4\nRate limits only\n(omitted on demo2 -> in-memory Map)")]
    ObjStore[("S3-Compatible Storage / Local Disk\nClaim attachments only")]
    MSG91["MSG91 SMS API"]
    MetaSend["Meta Graph API"]
  end

  Staff --> Caddy
  Patient --> Caddy
  Platform --> Caddy
  Staff --> DemoServe
  Patient --> DemoServe
  MetaWA -->|"HMAC-SHA256\n(fails on /api/v1/ops/webhooks/whatsapp)"| Caddy
  Caddy --> API
  DemoServe --> API
  Shared --> PG
  MGT --> PG
  OPS --> PG
  PLAT --> PG
  Jobs --> PG
  API --> Redis
  MGT --> ObjStore
  MGT --> MSG91
  OPS --> MSG91
  OPS --> MetaSend
```

---

## Diagram 2: Current Backend Module Dependency & Cycle Map `[VERIFIED IN CODE]`

Shows actual ES module imports across `apps/api/src/modules/*`, highlighting circular module dependencies and cross-product links.

```mermaid
flowchart LR
  subgraph Foundation["Shared Foundation & Security"]
    AUTH["authentication"]
    SA["staff-access (permissions.js)"]
    AUD["audit"]
    SUB["subscriptions"]
    AGR["agreements"]
    ORG["organizations"]
    BR["branches"]
    PLAT["platform"]
  end

  subgraph HRS["Suntek-HRS (SUNTEK_MGT)"]
    EMP["hr-employees"]
    ORGSTR["org-structure"]
    ATT["hr-attendance"]
    LEAVE["hr-leave"]
    PAY["hr-payroll"]
    STAT["hr-statutory"]
    CLAIMS["hr-claims"]
    TASKS["tasks"]
    MSG["messages"]
    DEV["device"]
    OTP["otp"]
    REM["reminders"]
    RET["retention"]
  end

  subgraph OPR["Suntek-OPR (SUNTEK_OPS)"]
    PAT["patients"]
    PACC["patient-accounts"]
    CLIN["clinic"]
    WA["whatsapp"]
    NOTIF["notifications"]
  end

  ANA["analytics (Shared Router: workforce+owner | clinic)"]

  %% Auth/RBAC/Audit/Subs cycle
  AUTH --> SA
  SA --> AUTH
  AUTH --> AUD
  AUD --> SA
  SA --> AUD
  AUTH --> SUB
  SUB --> SA
  SUB --> AUD
  AGR --> SA
  AGR --> AUD
  PLAT --> AUTH
  PLAT --> ORG
  PLAT --> SUB
  PLAT --> AGR
  PLAT --> AUD

  %% HRS internal cycles
  ATT <-->|"approvedLeaveDays <-> calc helpers"| LEAVE
  LEAVE -->|"lock.js"| PAY
  PAY -->|"service/calc"| ATT
  ATT -->|"lock.js"| PAY
  PAY -->|"loans.js"| CLAIMS
  PAY -->|"messages"| MSG
  LEAVE -->|"messages"| MSG
  TASKS -->|"messages"| MSG
  REM -->|"messages"| MSG
  STAT <-->|"calc/engine <-> service"| PAY
  ORGSTR -->|"recomputeDay/getPolicy"| ATT

  %% OPR internal & cycles
  PAT <-->|"membership <-> service"| PACC
  CLIN --> SA
  CLIN --> AUD
  PAT --> CLIN
  WA --> CLIN
  WA --> PAT
  WA --> NOTIF
  NOTIF --> PAT

  %% Analytics
  ANA --> TASKS
```

---

## Diagram 3: Current Database Ownership & Cross-Domain Couplings `[VERIFIED IN CODE]`

```mermaid
erDiagram
  organizations ||--o{ branches : "has"
  organizations ||--o{ users : "has"
  organizations ||--o{ organization_subscriptions : "entitled"
  products ||--o{ organization_subscriptions : "catalog"
  products ||--o{ product_agreements : "versions"
  organizations ||--o{ agreement_acceptances : "accepts"

  users ||--o{ user_role_assignments : "roles"
  users ||--o| employees : "optional 1:1"
  users ||--o| doctors : "user_id (no FK)"

  branches ||--o{ employees : "assigned"
  branches ||--o{ doctors : "practices at"
  departments ||--o{ employees : "belongs to"
  departments ||--o{ doctors : "CROSS-PRODUCT FK (M18)"

  employees ||--o{ attendance_days : "records"
  employees ||--o{ leave_requests : "applies"
  employees ||--o{ payroll_items : "paid via"
  employees ||--o{ employee_claims : "requests"
  employees ||--o{ tasks : "assigned"
  employee_claims ||--o{ claim_repayments : "repaid by"
  payroll_items ||--o{ claim_repayments : "deducted in"

  patient_accounts ||--o{ patient_account_clinics : "joins (no RLS)"
  organizations ||--o{ patient_account_clinics : "linked"
  organizations ||--o{ patients : "owns"
  contacts ||--o{ contact_patient_links : "links"
  patients ||--o{ contact_patient_links : "linked"
  patients ||--o{ appointments : "books"
  doctors ||--o{ appointments : "sees"
  appointments ||--o| queue_entries : "token"
```

---

## Diagram 4: Target Hybrid Architecture (Modular Domain Services + Shared Platform/Identity) `[PROPOSED TARGET]`

```mermaid
flowchart TB
  subgraph Edge["Edge & API Gateway / BFF Layer"]
    Proxy["Caddy / Reverse Proxy (TLS, HSTS, CSP, Rate Limit Front)"]
    GW["API Gateway / Edge Auth Verifier\n(JWKS RS256/EdDSA verification, Tenant & Product Entitlement Cache, Request ID)"]
  end

  subgraph Apps["Independent Frontend Shells (Shared @suntek/ui + @suntek/auth-sdk)"]
    Shell["Unified App Shell (app.suntek.*) / Module Federation or Sub-path Apps"]
    HrsUI["Suntek-HRS UI"]
    OprUI["Suntek-OPR UI"]
    PatUI["Patient Portal UI (Isolated Origin: patient.suntek.*)"]
    PlatUI["Platform Console UI (Isolated Origin: console.suntek.*)"]
  end

  subgraph ControlPlane["Platform Control Plane Service"]
    PlatSvc["Control Plane API\n(Orgs, Catalog, Subscriptions, Billing Hooks,\nAgreements, Platform Audit)"]
    PlatDB[("platform_db\n(orgs, products, subs,\nagreements, platform_admins)")]
  end

  subgraph Identity["Shared Identity Service"]
    IdSvc["Identity & Access Service\n(Global Identities, Memberships, Staff/Employee/Patient\nAuth, JWKS, Sessions, RBAC/ABAC, Invites)"]
    IdDB[("identity_db\n(identities, org_memberships,\nsessions, otp_challenges, roles)")]
  end

  subgraph Products["Independent Product Services (Separate Processes & Schemas/DBs)"]
    HrsSvc["Suntek-HRS Service\n(Org Structure, Employees, Attendance,\nLeave, Payroll, Statutory, Claims, Tasks, Messages)"]
    HrsWorker["Suntek-HRS Worker\n(Payroll Calc, Retention, Reminders, Outbox Relay)"]
    HrsDB[("hrs_db (RLS forced)\nOwn migrations & snapshots")]

    OprSvc["Suntek-OPR Service\n(Patients, Consent/DPDP, Doctors,\nScheduling, Queue, WhatsApp Bot)"]
    OprWorker["Suntek-OPR Worker\n(WA Retries, Reminders, Outbox Relay)"]
    OprDB[("opr_db (RLS forced)\nOwn migrations & clinical specialties")]
  end

  subgraph Backbone["Communication & Infrastructure Backbone"]
    Redis[("Redis\nShared Rate Limits, Entitlement/Session Revocation Cache,\nStreams / BullMQ Event Bus")]
    S3[("Private Object Storage (OCI / S3)")]
    Obs["OpenTelemetry Collector + Structured Logs + Metrics + Alerts"]
  end

  Apps --> Proxy --> GW
  GW --> PlatSvc
  GW --> IdSvc
  GW --> HrsSvc
  GW --> OprSvc

  PlatSvc --> PlatDB
  IdSvc --> IdDB
  HrsSvc --> HrsDB
  HrsWorker --> HrsDB
  OprSvc --> OprDB
  OprWorker --> OprDB

  PlatSvc -->|"Outbox Events\n(org.*, subscription.*, agreement.*)"| Redis
  IdSvc -->|"Outbox Events\n(identity.*, membership.*, session.revoked)"| Redis
  HrsSvc -->|"Outbox Events"| Redis
  OprSvc -->|"Outbox Events"| Redis

  Redis --> HrsWorker
  Redis --> OprWorker
  HrsSvc --> S3
  PlatSvc --> Obs
  IdSvc --> Obs
  HrsSvc --> Obs
  OprSvc --> Obs
```

---

## Diagram 5: Target Identity, Multi-Org Membership & Asymmetric Token Flow `[PROPOSED TARGET]`

```mermaid
sequenceDiagram
  autonumber
  actor User as User (Staff / Employee / Patient)
  participant Web as Frontend App
  participant GW as API Gateway
  participant ID as Identity Service
  participant Redis as Redis (Revocation & Cache)
  participant Prod as Product Service (HRS or OPR)

  User->>Web: Sign in (Email+Password / Mobile+OTP / SSO)
  Web->>ID: POST /identity/v1/auth/login
  ID->>ID: Verify credentials (FOR UPDATE lockout) & load memberships
  ID->>ID: Create session (sid, family_id) in identity_db
  ID-->>Web: Set HttpOnly Refresh Cookie + Short-lived JWT (5-15m, EdDSA/RS256, jti, sid, sub, org_id, roles, scope)

  Web->>GW: GET /hrs/v1/payroll/runs (Bearer JWT)
  GW->>ID: Fetch/cache public JWKS
  GW->>GW: Verify JWT signature, exp, aud
  GW->>Redis: Check session/token revocation list (sid/jti) & org entitlement snapshot
  GW->>Prod: Forward request + verified X-Auth-Context (signed/mTLS internal header)
  Prod->>Prod: Enforce fine-grained RBAC/ABAC + withTenant(org_id) RLS
  Prod-->>Web: 200 OK

  Note over User,Prod: Organization Switch or Logout
  User->>Web: Logout / Disable User / Role Change
  Web->>ID: POST /identity/v1/auth/logout
  ID->>ID: Mark session revoked_at = now()
  ID->>Redis: Publish session.revoked (sid) + set TTL key
  GW->>Redis: Reject subsequent requests carrying revoked sid immediately (401)
```

---

## Diagram 6: Target Transactional Outbox, Idempotency & Event Delivery Flow `[PROPOSED TARGET]`

```mermaid
flowchart LR
  Req["API Request\n(with Idempotency-Key)"] --> Tx["Single Local ACID DB Transaction\n1. Verify Idempotency Key\n2. Mutate Domain Aggregate\n3. Insert into outbox_events (PENDING)"]
  Tx -->|Commit| Relay["Outbox Relay Worker\n(SELECT ... FOR UPDATE SKIP LOCKED)"]
  Relay -->|"Publish with event_id, schema_version, traceparent"| Bus["Redis Streams / Message Broker"]
  Relay -->|"Mark PUBLISHED"| Tx
  Bus --> Consumer["Downstream Consumer\n(e.g., HRS Notification / OPR Analytics)"]
  Consumer -->|"Check processed_events(event_id, consumer)"| Dedupe{"Already\nProcessed?"}
  Dedupe -->|Yes| Ack["Acknowledge & Skip"]
  Dedupe -->|No| Handle["Execute Handler & Record processed_events"]
  Handle -->|Transient Failure| Retry["Exponential Backoff + Jitter\n(Attempts 1..N)"]
  Retry -->|Exhausted| DLQ["Dead-Letter Stream / Table\n+ Pager/Alert + Replay CLI"]
```

---

## Diagram 7: Incremental Migration Sequencing (Current Monolith -> Decoupled Ecosystem) `[PROPOSED TARGET]`

```mermaid
gantt
  title Health-OPR / Suntek Incremental Architecture Evolution
  dateFormat  YYYY-MM-DD
  axisFormat  Phase %W

  section Phase 0: Hardening (Weeks 1-2)
  Fix P0 Security, IDORs, Platform Surface & Race Bugs      :p0, 2026-12-01, 14d

  section Phase 1: Monolith Hygiene (Weeks 3-5)
  Break Circular Deps, Separate Worker Process, Fix Mgt/Ops UI :p1, after p0, 21d

  section Phase 2: Data & Boundary Prep (Weeks 6-8)
  Decouple Cross-Product FKs (doctors.department_id), Outbox Table :p2, after p1, 21d

  section Phase 3: Identity & Control Plane Extraction (Weeks 9-13)
  Extract Identity (JWKS + Revocation) & Platform Control Plane :p3, after p2, 35d

  section Phase 4: Schema & Service Split (Weeks 14-19)
  Split hrs_db & opr_db, Deploy Independent HRS & OPR Services :p4, after p3, 42d

  section Phase 5: Frontend Federation & Scale (Weeks 20-24)
  API Gateway / BFF, Shared Design System Pkg, Load & Chaos Tests :p5, after p4, 35d
```
