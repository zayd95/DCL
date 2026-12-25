# Account memory and background reminders

This proposal is disabled. It adds two tables and four functions. It does not change any applied migration or reuse the seven-day draft store. The protected preview always uses browser-local IndexedDB with fictional profiles, even when the account flag is enabled. Never upload its contents to an account.

## Before activation

- Require owner approval for a real database change, grants, deployment of the engine and external notifications. Verify backup and restore in an isolated copy.
- Check the direction pair, active roles, existing push subscriptions, VAPID configuration and cron. Confirm the actual migration history, including the pre-existing oury_memory table. Do not replay migration 023.
- Rehearse oury_journal.sql in a transaction in the isolated database. Validate the signed-in owner and CEO independently, a denied warehouse role, and denial of direct table reads. Both RPCs check the active authenticated identity and direction membership. The owner argument guards against switching sessions during a request.
- Build the authenticated app with VITE_OURY_ACCOUNT_JOURNAL=enabled only after the RPCs exist. Verify two independently signed-in devices, conflict on simultaneous edits, delete and reconnect. No offline writes or automatic migration from local notes. An uncertain write requires rereading before retrying.
- Deploy the engine with alarm processing disabled. Test a consenting device on an isolated project before setting OURY_ACCOUNT_ALARMS=enabled. Confirm iPhone Home Screen installation and permission. Test foreground, suspended, closed, offline, account change, expired subscription and revocation. No reminder text is sent in the push payload.

## Delivery semantics

The worker runs on existing engine invocations, ordinarily at fifteen-minute intervals. Day-only push reminders are due at 08:00 Dakar. In-app day reminders appear from midnight. Explicit times use Dakar time. The worker claims recent due reminders for active direction owners and their individual subscriptions. Completed or deleted items are excluded at claim time. The lease expires after ten minutes, with retry for up to 24 hours. Acknowledgement records push-service acceptance, not device display. A crash after provider acceptance and before acknowledgement may retry, using the same notification tag. An already dispatched alert cannot be retracted. Calendar exports are independent private copies.

## Rollback

Disable the engine flag first. Revert to the prior client build without the account flag and the prior engine. Verify the former client, notification path and draft reads. Keep new tables intact for recovery. No destructive down migration. No production rollout until a real rollback rehearsal succeeds.
