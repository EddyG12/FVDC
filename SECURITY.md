# FVDC Security Policy

## Reporting a vulnerability

Do not publish credentials, exploit details, or private user data in public issues. Report suspected vulnerabilities privately to the repository owner through an available private reporting channel.

## Credential handling

- Never commit API keys, access tokens, passwords, signing keys, or private certificates.
- Use GitHub Actions secrets or the selected hosting provider's secret manager for deployment credentials.
- Use least-privilege credentials and rotate exposed secrets immediately.
- Never reuse GEDDY credentials or infrastructure for FVDC.
- Keep production credentials separate from development and test credentials.

## Data protection

- Enforce authorization on the server for every user-owned resource.
- Do not rely on client-side checks for access control.
- Avoid logging tokens, secrets, or private media URLs.
- Define retention and deletion behavior before storing user-generated content at scale.

## Approval controls

- Require authenticated authorization for script, final-media, and publication approvals.
- Treat publication as a high-impact action requiring a separate explicit approval.
- Record who approved what, when, and for which destination.

## Changes and releases

- Review pull requests before merging.
- Run automated checks before release.
- Protect production secrets and require explicit review for production changes.
