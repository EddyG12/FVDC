# FVDC Architecture (proposed)

## 1. Scope

FVDC is an independent product. It must not share credentials, databases, storage, deployments, or runtime secrets with GEDDY.

The initial product targets web and Android. Its operating model is hybrid: automation performs production work, while a person reviews and approves content before publication.

## 2. High-level components

- **Web client:** project dashboard, idea intake, script review, production status, asset preview, approvals, and analytics.
- **Android client:** mobile access to projects, notifications, reviews, and approval actions.
- **API:** authentication-aware application boundary, validation, project management, workflow orchestration, and audit events.
- **Orchestrator:** creates and coordinates durable workflow tasks and specialized agent requests.
- **Worker:** executes long-running jobs such as media generation, rendering, and external API calls.
- **Database:** persistent records for users, projects, workflow runs, tasks, approvals, assets, and audit history.
- **Object storage:** generated audio, images, video, subtitles, and exports.
- **Specialized agents:** scriptwriting, voice, visual generation, editing assistance, publication preparation, and analytics.
- **External integrations:** AI and audiovisual providers, plus social platforms when explicitly configured.

## 3. Production lifecycle

1. Idea submitted.
2. Script generated.
3. Script awaiting human review.
4. Script approved or returned for revision.
5. Assets and narration generated.
6. Video assembled and rendered.
7. Output awaiting human review.
8. Approved output exported or queued for publication.
9. Publication requires a separate explicit approval.
10. Results and analytics recorded.

Every long-running operation should have a durable status, retry policy, timestamps, and traceable errors.

## 4. Human approval and safety boundaries

- Script approval does not imply final-video approval.
- Final-video approval does not imply publication approval.
- Publication must be blocked unless an authorized user explicitly approves the exact destination and content.
- Failed or uncertain jobs must not be marked successful.
- Sensitive actions must create auditable records.

## 5. Persistence design (proposed; not implemented)

The persistent data model should be designed around PostgreSQL transactions and explicit ownership boundaries. The following is a conceptual model only; it is not a migration, a live schema, or a connected database.

| Record | Purpose | Important relationships and controls |
| --- | --- | --- |
| `profiles` | Application profile linked to the authentication subject | One profile per auth subject; never store passwords here |
| `projects` | User-owned content projects | `owner_id`; status; timestamps; ownership checked on every API request |
| `workflow_runs` | One production attempt for a project | `project_id`; requested stages; current status; correlation ID |
| `tasks` | Durable work units for orchestration and workers | `run_id`; task type; attempt count; lease; idempotency key; bounded retry state |
| `approvals` | Human decisions at script, final-output, and publication gates | actor, target version, decision, timestamp, and immutable decision history |
| `assets` | Metadata for generated media and exports | project/run ownership, storage key, media type, checksum, size, lifecycle status |
| `audit_events` | Security-sensitive and workflow transitions | actor, action, target, timestamp, correlation ID; append-only access policy |

### Data integrity and isolation

- Use foreign keys and appropriate unique constraints for ownership and idempotency.
- Scope project, run, task, asset, and approval access to the authenticated owner or an explicitly authorized collaborator.
- If Supabase is selected, enable and test Row Level Security for every user-accessible table; service-role credentials must remain server-side and must never be exposed to web or Android clients.
- Do not trust a client-supplied owner ID. Derive the actor from a verified authentication context.
- Store media binaries in private object storage and authorize access through short-lived, scoped access mechanisms.
- Keep publication approval separate from content approval and bind it to the exact asset version and destination.

### Workflow reliability

- Create workflow runs and their initial tasks in one database transaction.
- Use idempotency keys to prevent duplicate task creation and duplicate external actions.
- Use bounded retries with backoff, explicit terminal failure states, and lease expiry for abandoned worker claims.
- Consider a transactional outbox before dispatching jobs to an external queue, so committed database state cannot silently diverge from queued work.
- Record state transitions and correlation IDs so retries and failures can be traced.

### Operations and lifecycle

- Introduce versioned migrations only after the database provider and schema are approved.
- Define backup, restore, retention, deletion, and export policies before production data is stored.
- Test authorization and tenant isolation with positive and negative cases, including attempts to access another user's project or assets.
- Separate development, test, and production data resources and credentials.

No Supabase project, database, storage bucket, migration, authentication provider, or external integration is connected by this design document.

## 6. Technology decisions still open

The following must be evaluated before selecting a stack or adding dependencies:

- Web framework and UI architecture.
- Android implementation approach.
- API language and framework.
- Worker runtime and queue mechanism.
- AI provider strategy, model routing, and spending limits.
- Voice, image, video, and rendering providers.
- Social platform integrations and their permissions.
- Hosting, monitoring, backups, and retention policies.

No paid service or external integration is enabled by this document.

## 7. Reliability and observability

The implementation should include structured logs, correlation IDs, task-level status, bounded retries, idempotency for external actions, health checks, and operational alerts. Secrets must be redacted from logs.

## 8. Deployment environments

Development, testing, and production must use separate credentials and data resources. Production migrations and deployments require review and a recoverable backup strategy.
