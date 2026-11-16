//@lib config marketplaces ai rules
// Claude drafts an answer; the rules decide whether it can go out without a person.
const cfg = readConfig($env);
const http = (o) => this.helpers.httpRequest(o);
const out = [];
for (const it of $input.all()) {
  const item = it.json;
  let draft;
  try {
    draft = parseClaude(await call(http, claudeRequest(cfg, item)));
  } catch (e) {
    draft = { answer: '', sentiment: 'neutral', needs_human: true, reason: `ИИ недоступен: ${e.message}` };
  }
  const d = decide(cfg, item, draft);
  out.push({ json: { ...item, draft, publish: d.publish, why: d.why } });
}
return out;
