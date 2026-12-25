-- Emergency rollback for the journal only. Preserves notes and previous draft data.
revoke execute on function public.oury_journal_read(uuid), public.oury_journal_save(uuid,int,jsonb) from authenticated;
revoke execute on function public.oury_alarm_claim(), public.oury_alarm_ack(uuid) from service_role;
