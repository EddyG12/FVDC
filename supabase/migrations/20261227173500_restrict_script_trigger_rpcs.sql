-- Trigger-only SECURITY DEFINER functions must not be exposed as RPCs.
-- Revoking EXECUTE does not disable their already-installed triggers.
begin;

revoke all on function public.fvdc_validate_script_approval_version()
  from public, anon, authenticated;

revoke all on function public.fvdc_advance_workflow_after_approval()
  from public, anon, authenticated;

commit;
