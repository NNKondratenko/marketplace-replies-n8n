//@lib config rules
// Drops what was already answered or sent for approval (remembered for 45 days) and caps the batch,
// so a backlog of hundreds of reviews is worked through over several runs.
const cfg = readConfig($env);
const seen = seenStore($getWorkflowStaticData('global'));
return $input
  .all()
  .filter((it) => !seen.has(it.json.key))
  .slice(0, cfg.maxPerRun);
