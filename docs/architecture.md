# Hirvanta AI architecture

```mermaid
flowchart TD
  U[Candidate dashboard] --> A[Express API]
  A --> D[(MongoDB)]
  A --> S[Shared contracts]
  A --> Q[Redis and BullMQ]
  Q --> W[Background workers]
  W --> J[Authorized job sources]
  W --> R[Application workflow]
  R --> H{Approval or manual handoff}
  H --> P[Permitted application adapter]
  W --> D
  A --> U
```

## Component boundaries

- `client/`: React screens and API client for candidate onboarding, job discovery, review and application tracking.
- `server/`: API and controllers, environment configuration, matching and application services.
- `shared/`: shared schemas and types.
- `workers/`: asynchronous jobs and external integration boundaries.

## Reliability and safety

Keep the candidate's verified resume as the source of truth. External application actions must preserve approval/manual-handoff constraints and only operate against permitted integrations. Use queue retries and deduplication with explicit state transitions; record failures, and never report a submitted application without a confirmed outcome.

CI uses a disposable MongoDB service and test-only configuration. Production credentials, real resumes, and actual applications are not needed in automated checks. Refer to README for local configuration.
