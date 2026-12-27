# FVDC Architecture

## 1. Scope

FVDC is an independent product. It must not share credentials, databases, storage, deployments, or runtime secrets with GEDDY.

The initial product targets web and Android. Its operating model is hybrid: automation performs production work, while a person reviews and approves content before publication.

## 2. High-level components

- **Web client:** project dashboard, idea intake, script review, production status, asset preview, approvals, and analytics.
- **Android client:** mobile access to projects, notifications, reviews, and approval actions.
- **API:** authentication-aware application boundary, validation, project management, workflow orchestration, and audit events.
- **Orchestrator:** creates workflow runs and durable ordered tasks, applies idempotency rules, and records approvals and events.
- **Worker:** a separate Node.js process that claims ordered tasks from PostgreSQL using atomic leases, heartbeat, bounded retries, and recovery. Production handlers and hosting remain deferred.
- **Database:** persistent records for users, projects, workflow runs, tasks, approvals, assets, and audit history.
- **Object storage (future stage):** generated audio, images, video, subtitles, and exports.
- **Specialized agents (future stage):** scriptwriting, voice, visual generation, editing assistance, publication preparation, and analytics.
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

Every long-running operation must have a durable status, retry policy, timestamps, and traceable errors.

## 4. Human approval and safety boundaries

- Script approval does not imply final-video approval.
- Final-video approval does not imply publication approval.
- Publication must be blocked unless an authorized user explicitly approves the exact content version and destination.
- Failed or uncertain jobs must not be marked successful.
- Sensitive actions must create auditable records.
- An approval decision is a record only; it does not itself publish content.

## 5. Persistence model

The initial identity migration defines `profiles` and `projects`. The Level 9 source migration adds:

| Table | Purpose |
| --- | --- |
| `workflows` | Owner-scoped production workflow definition |
| `workflow_runs` | One execution attempt for a workflow and project |
| `workflow_tasks` | Ordered work units, status, bounded attempt count, and scheduling metadata |
| `workflow_events` | Owner-scoped append-only audit history |
| `workflow_approvals` | Script, final-video, and publication decisions bound to a content version |
| `workflow_idempotency` | Owner-scoped request keys that prevent duplicate workflow creation |

The migration is source code only until it is separately reviewed and applied to the dedicated FVDC Supabase project. No live schema or database behavior is implied.

## 6. Workflow reliability

- Workflow, run, initial tasks, audit event, and idempotency record are created in one PostgreSQL RPC transaction.
- Idempotency is scoped to the authenticated owner and serialized for concurrent requests.
- Run transitions are constrained by an explicit domain state machine.
- Retry delay calculation is bounded; actual retry execution belongs to the future worker.
- The Level 10 Worker foundation implements atomic claims, leases, heartbeats, bounded retries, stale-lease recovery, ordered tasks, and approval-gated run transitions in migration source. The migration has not been applied to live Supabase.
- The Worker currently has no production task handlers and remains idle; AI/media adapters and hosting are deferred.
- RLS and explicit owner checks protect the workflow RPC boundary.
- Approval RPCs require the run to be waiting for approval and bind the decision to a content version. Final-video approval requires an approved script; publication approval requires an approved final video and an explicit destination.

## 7. Security and operations

- Derive the actor from a verified authentication context; never trust a client-supplied owner ID.
- Keep privileged credentials server-side and never expose them to web or Android clients.
- Scope all user-accessible records to the authenticated owner.
- Keep development, test, and production data resources separate.
- Define backup, restore, retention, deletion, and export policies before production data is stored.
- Test authorization and tenant isolation with positive and negative cases.
- Use structured logs, correlation IDs, task-level status, and secret redaction.

## 8. Deferred decisions

- Worker runtime and queue mechanism.
- AI provider strategy, model routing, and spending limits.
- Voice, image, video, and rendering providers.
- Social platform integrations and their permissions.
- Web framework and Android implementation approach.
- Hosting, monitoring, backups, and retention policies.

No paid service, media provider, queue, storage bucket, or social integration is enabled by this stage.
