# FVDC AI usage and spend monitoring

## Policy

- OpenAI is the default primary script-generation provider; Gemini is the default fallback.
- Provider selection is configuration only until a real handler and credentials are separately provisioned.
- There is no monthly budget cap and no automatic production stop based on spend.
- Usage is recorded per task/request with provider, model, operation, token counts, and provider-reported estimated USD cost.
- Duplicate usage callbacks are ignored by the unique task/request key.
- Monthly threshold alerts are recorded once per owner, calendar month, and threshold. The Worker emits an operational alert log; alerting does not block production.
- Default thresholds are USD 10, 25, and 50. They can be changed with `FVDC_AI_SPEND_ALERT_THRESHOLDS_USD=10,25,50`.
- The ledger is owner-scoped for authenticated read access. Only the dedicated Worker role can write through the security-definer RPC.

## Worker configuration

- `FVDC_AI_PRIMARY_PROVIDER`: `openai` (default) or `gemini`.
- `FVDC_AI_FALLBACK_PROVIDER`: `gemini` (default) or `openai`; must differ from primary.
- `FVDC_AI_SPEND_ALERT_THRESHOLDS_USD`: comma-separated positive USD amounts; defaults to `10,25,50`.

No provider API keys or database credentials belong in Git. No live provider calls are made by this monitoring layer. A provider handler must pass its actual usage metadata and estimated cost to `recordAiUsage`; no prices are hardcoded.

## Activation boundary

This migration is source only. It has not been applied to live Supabase. The current Worker still has no production task handlers, provider adapters, credentials, or hosting, so no AI usage is generated or billed by this change. Applying the migration and provisioning providers/Worker runtime require separate approval.
