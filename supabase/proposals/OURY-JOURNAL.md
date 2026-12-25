# Account memory and background reminders

Production Supabase migration `20261225115400_oury_direction_journal_and_private_reminders` was applied after owner authorization. It adds two RLS-protected tables and four functions. It leaves the older draft table and migration history intact. Do not reapply it. The protected preview always uses browser-local IndexedDB with fictional profiles. Never upload preview contents to an account.

The production engine moved from version 5 to version 6. The release was based on the deployed version 5 files, adding only the gated alarm module and its invocation. The existing cron secret check and JWT setting were preserved. The deployed source matched the candidate on readback and an unauthenticated request returned HTTP 401. The release did not set either feature flag or send a notification. The deployed web client at the time of this update was `d03a8a79`.

Rollback was rehearsed with synthetic data in PGlite, including backup and restore, transaction rollback and disabling journal access while retaining entries. No hosted restore was attempted.

## Remaining release checks

- Build the authenticated app with VITE_OURY_ACCOUNT_JOURNAL=enabled only after the RPCs exist. Verify two independently signed-in devices, conflict on simultaneous edits, delete and reconnect. No offline writes or automatic migration from local notes. An uncertain write requires rereading before retrying.
- Test a consenting device on an isolated project before setting OURY_ACCOUNT_ALARMS=enabled. Confirm iPhone Home Screen installation and permission. Test foreground, suspended, closed, offline, account change, expired subscription and revocation. No reminder text is sent in the push payload.

## Delivery semantics

The worker runs on existing engine invocations, ordinarily at fifteen-minute intervals. Day-only push reminders are due at 08:00 Dakar. In-app day reminders appear from midnight. Explicit times use Dakar time. The worker claims recent due reminders for active direction owners and their individual subscriptions. Completed or deleted items are excluded at claim time. The lease expires after ten minutes, with retry for up to 24 hours. Acknowledgement records push-service acceptance, not device display. A crash after provider acceptance and before acknowledgement may retry, using the same notification tag. An already dispatched alert cannot be retracted. Calendar exports are independent private copies.

## Rollback

Disable the engine flag first. Revert to the prior client build without the account flag and the prior engine. Verify the former client, notification path and draft reads. If the journal RPCs must be disabled, use `supabase/proposals/oury_journal_disable.sql` under change control. Keep new tables intact for recovery. No destructive down migration. No production rollout until a real rollback rehearsal succeeds.
