-- The info email (for prospects who ask "just send me an email") and the booking page it links to.
-- Staff edit the email and the booking hours in Admin → Clients → Info email, and send it from a client's
-- page. It goes from a no-reply address with a "Book a 15-minute call" button to /book/<email_token>,
-- which shows open times and books the call straight onto the admin calendar.
alter table public.crm_settings
  add column if not exists info_subject text,
  add column if not exists info_body text,
  add column if not exists booking_minutes int not null default 15 check (booking_minutes between 10 and 120),
  add column if not exists booking_days int[] not null default '{1,2,3,4,5}', -- 1 = Monday … 7 = Sunday
  add column if not exists booking_start text not null default '09:00' check (booking_start ~ '^[0-2][0-9]:[0-5][0-9]$'),
  add column if not exists booking_end text not null default '17:00' check (booking_end ~ '^[0-2][0-9]:[0-5][0-9]$'),
  add column if not exists booking_notice_hours int not null default 2 check (booking_notice_hours between 0 and 168),
  add column if not exists booking_days_ahead int not null default 14 check (booking_days_ahead between 1 and 60);

alter table public.crm_clients
  add column if not exists info_email_sent_at timestamptz;

alter table public.crm_meetings
  add column if not exists booked_online_at timestamptz; -- the client picked this time on the booking page

notify pgrst, 'reload schema';
