begin;
-- Keep legacy dark_mode for older clients. System mode follows the viewing
-- device, not the device that originally saved the profile.
alter table public.profiles add column theme_mode text not null default 'system'
  check(theme_mode in ('light','dark','system'));
alter table public.profiles alter column accent_preset set default 'dusk';
update public.profiles set accent_preset='dusk' where accent_preset is null or accent_preset='charcoal';
alter table public.profiles add column pin_inventory boolean not null default false;
commit;
