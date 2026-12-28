-- Durable Telegram notification queue.
-- room_id intentionally has no FK: queued notifications must survive room deletion.
-- user_id is nullable and detached on user deletion; recipient_telegram_id and payload
-- remain available so already-enqueued messages can still be delivered.

begin;

create type public.notification_status as enum (
  'pending',
  'processing',
  'sent',
  'failed'
);

create table public.notification_queue (
  id uuid primary key default gen_random_uuid(),
  recipient_telegram_id bigint not null,
  user_id uuid
    references public.users(id) on delete set null,
  room_id uuid,
  notification_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status public.notification_status not null default 'pending',
  attempt_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,

  constraint notification_queue_recipient_telegram_id_positive
    check (recipient_telegram_id > 0),
  constraint notification_queue_type_not_blank
    check (length(btrim(notification_type)) between 1 and 100),
  constraint notification_queue_payload_object
    check (jsonb_typeof(payload) = 'object'),
  constraint notification_queue_attempt_count_range
    check (attempt_count between 0 and 5),
  constraint notification_queue_sent_at_consistency
    check (
      (status = 'sent'::public.notification_status and sent_at is not null)
      or
      (status <> 'sent'::public.notification_status and sent_at is null)
    )
);

create index notification_queue_due_idx
  on public.notification_queue (next_attempt_at, created_at)
  where status = 'pending'::public.notification_status;

create index notification_queue_processing_idx
  on public.notification_queue (created_at)
  where status = 'processing'::public.notification_status;

create index notification_queue_user_id_idx
  on public.notification_queue (user_id)
  where user_id is not null;

create index notification_queue_room_id_idx
  on public.notification_queue (room_id)
  where room_id is not null;

alter table public.notification_queue enable row level security;

comment on table public.notification_queue is
  'Durable Telegram delivery queue. room_id intentionally has no foreign key so notifications survive room deletion.';
comment on column public.notification_queue.recipient_telegram_id is
  'Telegram chat/user ID captured at enqueue time; retained when the associated user is deleted.';
comment on column public.notification_queue.next_attempt_at is
  'Earliest time the worker may claim a pending notification; retry backoff is managed by the worker.';
comment on column public.notification_queue.attempt_count is
  'Number of delivery attempts; application worker enforces a maximum of five.';

commit;
