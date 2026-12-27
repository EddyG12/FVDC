-- Persistent AI usage ledger and non-blocking monthly spend alerts.
-- Apply only after this migration is reviewed and separately approved.

create table if not exists public.ai_usage_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  task_id uuid not null references public.workflow_tasks(id) on delete cascade,
  request_key text not null check (char_length(request_key) between 1 and 160),
  provider text not null check (provider in ('openai', 'gemini')),
  model text not null check (char_length(model) between 1 and 160),
  operation text not null check (char_length(operation) between 1 and 100),
  input_tokens bigint not null check (input_tokens >= 0),
  output_tokens bigint not null check (output_tokens >= 0),
  estimated_cost_usd numeric(18, 8) not null check (estimated_cost_usd >= 0),
  created_at timestamptz not null default now(),
  unique (task_id, request_key)
);

create table if not exists public.ai_usage_alerts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  month_start date not null,
  threshold_usd numeric(18, 2) not null check (threshold_usd > 0),
  monthly_total_usd numeric(18, 8) not null check (monthly_total_usd >= 0),
  created_at timestamptz not null default now(),
  unique (owner_id, month_start, threshold_usd)
);

create index if not exists ai_usage_owner_created_idx
  on public.ai_usage_records(owner_id, created_at desc);

alter table public.ai_usage_records enable row level security;
alter table public.ai_usage_alerts enable row level security;

create policy ai_usage_records_owner_select on public.ai_usage_records
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy ai_usage_alerts_owner_select on public.ai_usage_alerts
  for select to authenticated using ((select auth.uid()) = owner_id);

grant select on public.ai_usage_records to authenticated;
grant select on public.ai_usage_alerts to authenticated;

create or replace function public.fvdc_worker_record_ai_usage(
  p_task_id uuid,
  p_request_key text,
  p_provider text,
  p_model text,
  p_operation text,
  p_input_tokens bigint,
  p_output_tokens bigint,
  p_estimated_cost_usd numeric,
  p_alert_thresholds_usd numeric[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.workflow_tasks%rowtype;
  v_month_start date := date_trunc('month', now())::date;
  v_monthly_total numeric(18, 8);
  v_inserted integer := 0;
  v_alerts numeric[] := array[]::numeric[];
  v_threshold numeric;
begin
  if session_user <> 'postgres'
    and not pg_catalog.pg_has_role(session_user, 'fvdc_worker', 'member') then
    raise exception 'worker_role_required' using errcode = '42501';
  end if;
  if p_request_key is null or char_length(p_request_key) not between 1 and 160
    or p_provider not in ('openai', 'gemini')
    or p_model is null or char_length(p_model) not between 1 and 160
    or p_operation is null or char_length(p_operation) not between 1 and 100
    or p_input_tokens < 0 or p_output_tokens < 0
    or p_estimated_cost_usd is null or p_estimated_cost_usd < 0
    or p_alert_thresholds_usd is null or cardinality(p_alert_thresholds_usd) > 20
    or exists (select 1 from unnest(p_alert_thresholds_usd) threshold where threshold <= 0) then
    raise exception 'invalid_ai_usage_arguments' using errcode = '22023';
  end if;

  select * into v_task from public.workflow_tasks where id = p_task_id;
  if not found then raise exception 'workflow_task_not_found' using errcode = 'P0002'; end if;

  insert into public.ai_usage_records(
    owner_id, run_id, task_id, request_key, provider, model, operation,
    input_tokens, output_tokens, estimated_cost_usd
  ) values (
    v_task.owner_id, v_task.run_id, v_task.id, p_request_key, p_provider, p_model,
    p_operation, p_input_tokens, p_output_tokens, p_estimated_cost_usd
  ) on conflict (task_id, request_key) do nothing;

  get diagnostics v_inserted = row_count;

  select coalesce(sum(estimated_cost_usd), 0) into v_monthly_total
  from public.ai_usage_records
  where owner_id = v_task.owner_id and created_at >= v_month_start;

  if v_inserted = 1 then
    foreach v_threshold in array p_alert_thresholds_usd loop
      if v_monthly_total >= v_threshold then
        insert into public.ai_usage_alerts(owner_id, month_start, threshold_usd, monthly_total_usd)
        values (v_task.owner_id, v_month_start, v_threshold, v_monthly_total)
        on conflict (owner_id, month_start, threshold_usd) do nothing;
        if found then v_alerts := pg_catalog.array_append(v_alerts, v_threshold); end if;
      end if;
    end loop;
  end if;

  return pg_catalog.jsonb_build_object(
    'inserted', v_inserted = 1,
    'monthlyTotalUsd', v_monthly_total,
    'alertsTriggeredUsd', to_jsonb(v_alerts)
  );
end;
$$;

revoke all on function public.fvdc_worker_record_ai_usage(uuid, text, text, text, text, bigint, bigint, numeric, numeric[]) from public, anon, authenticated;
grant execute on function public.fvdc_worker_record_ai_usage(uuid, text, text, text, text, bigint, bigint, numeric, numeric[]) to fvdc_worker;
