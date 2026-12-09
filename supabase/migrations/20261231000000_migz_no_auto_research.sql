-- Migz no longer researches or writes summaries on its own: research runs only when staff start it,
-- and the 3-day Slack summary (with its notebook of thoughts) is gone. Stop the two schedules.
-- The tables (learnings, experiments, nightly_summaries, research rows) are kept as history.
select cron.unschedule('agent-research-shift') where exists (select 1 from cron.job where jobname = 'agent-research-shift');
select cron.unschedule('agent-nightly-summary') where exists (select 1 from cron.job where jobname = 'agent-nightly-summary');
