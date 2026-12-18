create extension if not exists pgcrypto;

create table if not exists public.pairing_requests (
  id uuid primary key default gen_random_uuid(),
  phone_number text not null,
  access_token text not null,
  request_ip_hash text,
  status text not null default 'pending',
  pairing_code text,
  session_id text,
  error_message text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 minutes')
);

alter table public.pairing_requests
  add column if not exists phone_number text,
  add column if not exists access_token text,
  add column if not exists request_ip_hash text,
  add column if not exists status text default 'pending',
  add column if not exists pairing_code text,
  add column if not exists session_id text,
  add column if not exists error_message text,
  add column if not exists created_at timestamptz default now(),
  add column if not exists expires_at timestamptz default (now() + interval '10 minutes');

create index if not exists pairing_requests_pending_idx
  on public.pairing_requests (status, expires_at, created_at);

create index if not exists pairing_requests_phone_created_idx
  on public.pairing_requests (phone_number, created_at desc);

create index if not exists pairing_requests_ip_created_idx
  on public.pairing_requests (request_ip_hash, created_at desc);

alter table public.pairing_requests enable row level security;

alter table public.pairing_requests drop column if exists session_id;

grant usage on schema public to service_role;
grant select, insert, update, delete on table public.pairing_requests to service_role;

notify pgrst, 'reload schema';
