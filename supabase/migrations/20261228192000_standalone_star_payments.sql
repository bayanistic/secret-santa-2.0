-- Make Telegram Stars payments standalone and preserve payment records
-- when a Telegram user account is deleted.
-- Apply after 20261228191000_donor_profiles.sql.

begin;

-- Payments are donations, not room transactions.
drop index if exists public.payments_room_id_idx;
alter table public.payments
  drop column room_id;

-- Keep payment history after account deletion by anonymizing the owner link.
alter table public.payments
  alter column user_id drop not null;

alter table public.payments
  drop constraint payments_user_id_fkey;

alter table public.payments
  add constraint payments_user_id_fkey
    foreign key (user_id)
    references public.users(id)
    on delete set null;

-- Telegram Stars donations support integer amounts from 1 to 10,000 XTR.
alter table public.payments
  drop constraint payments_amount_positive;

alter table public.payments
  add constraint payments_amount_range
    check (amount between 1 and 10000);

-- Retain the donor history lookup index; nullable user_id rows are naturally
-- excluded from a donor-specific lookup but remain in the payment ledger.
create index if not exists payments_user_created_at_idx
  on public.payments (user_id, created_at desc);

commit;
