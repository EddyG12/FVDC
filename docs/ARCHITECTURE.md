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

## 5. Data ownership

Supabase is a proposed option for authentication, PostgreSQL, and object storage. A dedicated FVDC project must be created and verified before use. The database remains the source of truth for durable workflow state; client-side state is not authoritative.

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
