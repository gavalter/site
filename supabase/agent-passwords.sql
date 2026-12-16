-- GAVALTER: agent registration + password sign-in.
-- Applied to the live Supabase project on 2026-12-16.

create extension if not exists pgcrypto with schema extensions;

alter table public.agents
  add column if not exists password_hash text,
  add column if not exists failed_logins integer not null default 0,
  add column if not exists locked_until timestamptz;

create unique index if not exists agents_email_lower_key on public.agents (lower(email));

-- Register a new agent (status starts as 'pending'; GAVALTER approves in admin).
create or replace function public.register_agent_secure(
  p_name text, p_email text, p_phone text, p_password text)
returns text
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name  text := trim(coalesce(p_name, ''));
  v_phone text := trim(coalesce(p_phone, ''));
  v_code  text;
begin
  if v_name = '' or v_phone = '' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Please check your details';
  end if;
  if length(v_name) > 120 or length(v_email) > 200 or length(v_phone) > 40 then
    raise exception 'Please check your details';
  end if;
  if p_password is null or length(p_password) < 8 or length(p_password) > 72 then
    raise exception 'Password must be 8 to 72 characters';
  end if;
  if exists (select 1 from public.agents where lower(email) = v_email) then
    raise exception 'duplicate: an agent with this email already exists';
  end if;

  loop
    v_code := 'AGT' || upper(encode(gen_random_bytes(4), 'hex'));
    exit when not exists (select 1 from public.agents where referral_code = v_code);
  end loop;

  insert into public.agents (name, email, phone, referral_code, password_hash)
  values (v_name, v_email, v_phone, v_code, crypt(p_password, gen_salt('bf')));
  return v_code;
end $$;

-- Sign in with email + password (5 wrong tries = locked 15 minutes).
-- Returns only that agent's own dashboard data.
create or replace function public.get_agent_stats_secure(p_email text, p_password text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  a record;
  v_stats jsonb;
  v_orders jsonb;
begin
  select * into a from public.agents
   where lower(email) = lower(trim(coalesce(p_email, ''))) limit 1;

  if not found or a.password_hash is null then
    perform crypt(coalesce(p_password, ''), gen_salt('bf'));  -- same timing either way
    return null;
  end if;

  if a.locked_until is not null and a.locked_until > now() then
    return jsonb_build_object('locked', true);
  end if;

  if a.password_hash <> crypt(coalesce(p_password, ''), a.password_hash) then
    update public.agents
       set failed_logins = case when failed_logins + 1 >= 5 then 0 else failed_logins + 1 end,
           locked_until  = case when failed_logins + 1 >= 5 then now() + interval '15 minutes' else locked_until end
     where id = a.id;
    return null;
  end if;

  update public.agents set failed_logins = 0, locked_until = null where id = a.id;

  select jsonb_build_object(
    'total_clicks', 0,
    'total_orders', count(*),
    'paid_orders', count(*) filter (where o.payment_status = 'paid'),
    'total_revenue', coalesce(sum(o.total) filter (where o.payment_status = 'paid'), 0)
  ) into v_stats
  from public.orders o
  where upper(o.affiliate_code) = upper(a.referral_code);

  v_stats := v_stats || jsonb_build_object(
    'pending_commission', coalesce((select sum(amount) from public.commissions where agent_id = a.id and status = 'pending'), 0),
    'paid_commission',    coalesce((select sum(amount) from public.commissions where agent_id = a.id and status = 'paid'), 0)
  );

  select coalesce(jsonb_agg(r order by r.created_at desc), '[]'::jsonb) into v_orders
  from (
    select o.order_number,
           coalesce(o.total, 0) as total,
           coalesce(o.payment_status, 'pending') as payment_status,
           coalesce(o.order_status, o.status, 'processing') as fulfillment_status,
           o.created_at
      from public.orders o
     where upper(o.affiliate_code) = upper(a.referral_code)
     order by o.created_at desc
     limit 20
  ) r;

  return jsonb_build_object(
    'agent', jsonb_build_object(
      'name', a.name, 'email', a.email, 'phone', a.phone,
      'referral_code', a.referral_code, 'commission_rate', a.commission_rate),
    'stats', v_stats,
    'recent_orders', v_orders);
end $$;

revoke all on function public.register_agent_secure(text, text, text, text) from public;
revoke all on function public.get_agent_stats_secure(text, text) from public;
grant execute on function public.register_agent_secure(text, text, text, text) to anon, authenticated;
grant execute on function public.get_agent_stats_secure(text, text) to anon, authenticated;
