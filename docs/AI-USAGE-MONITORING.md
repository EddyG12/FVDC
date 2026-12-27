# FVDC AI usage and spend monitoring

## Policy

- OpenAI is the default primary script-generation provider; Gemini is the default fallback.
- OpenAI/Gemini script-generation adapters and a worker handler are implemented in the current feature branch; production activation remains disabled until secrets, model prices, a dedicated database login, hosting, and the live migration are separately provisioned.
- There is no monthly budget cap and no automatic production stop based on spend.
- Usage is recorded per task/request with provider, model, operation, token counts, and estimated USD cost calculated from configured per-million token rates.
- Duplicate usage callbacks are ignored by the unique task/request key.
- Monthly threshold alerts are recorded once per owner, calendar month, and threshold. The Worker emits an operational alert log; alerting does not block production.
- Default thresholds are USD 10, 25, and 50. They can be changed with `FVDC_AI_SPEND_ALERT_THRESHOLDS_USD=10,25,50`.
- The ledger is owner-scoped for authenticated read access. Only the dedicated Worker role can write through the security-definer RPC.

## Worker configuration

- `FVDC_AI_PRIMARY_PROVIDER`: `openai` (default) or `gemini`.
- `FVDC_AI_FALLBACK_PROVIDER`: `gemini` (default) or `openai`; must differ from primary.
- `FVDC_AI_SPEND_ALERT_THRESHOLDS_USD`: comma-separated positive USD amounts; defaults to `10,25,50`.

No provider API keys or database credentials belong in Git. No live provider calls are made by this monitoring layer. The script handler captures provider usage metadata and calculates estimated cost from explicit per-million token rates; no prices are silently assumed.

## Activation boundary

The usage and script-output migrations are source only and have not been applied to live Supabase. The generation handler is implemented in the feature branch, but no provider credentials, token prices, dedicated Worker login, or persistent hosting are configured. The Worker is not running and no AI provider calls or charges have been made. Applying migrations and provisioning the runtime require separate approval.


## Script generation integration

The script-generation worker records provider, model, input/output token counts and estimated cost using the configured USD-per-million token rates. The rates are explicit deployment configuration; update them whenever the selected provider model pricing changes. Missing rates prevent handler registration rather than allowing unpriced provider calls.

OpenAI is the default primary provider and Gemini the default fallback. Both keys and both sets of input/output rates are required before this two-provider handler is registered. No provider key is stored in this repository. The usage ledger write is part of the immutable script-output persistence transaction, keyed by task and script content version to avoid duplicate ledger entries on retries.
