-- Trigger-only SECURITY DEFINER function: prevent direct RPC execution by API roles.
-- PostgreSQL checks trigger-function privileges when a trigger is created; revoking
-- EXECUTE here does not disable the already-installed approval trigger.
begin;

revoke all on function public.fvdc_sync_run_after_approval()
  from public, anon, authenticated;

commit;
