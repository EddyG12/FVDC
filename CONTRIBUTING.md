# Contributing to FVDC

## Workflow

1. Start from the latest `main`.
2. Create a focused branch using a descriptive prefix such as `feat/`, `fix/`, `docs/`, or `setup/`.
3. Keep changes small and limited to one purpose.
4. Open a pull request for review.
5. Run the relevant automated checks and record their actual results.
6. Merge only after review and required checks are complete.

## Security

- Never commit secrets or production data.
- Use `.env.example` only for placeholder variable names.
- Do not reuse GEDDY credentials, infrastructure, or user data.
- Do not bypass human approval for publication.
- Do not add paid providers or production integrations without an explicit decision.

## Quality

- Follow the formatting and conventions established by the selected stack.
- Add or update tests for behavior changes.
- Document setup, migrations, and operational changes.
- Report unverified behavior honestly.
