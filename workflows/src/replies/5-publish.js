//@lib config marketplaces rules telegram
// Publishes the answer on the marketplace. If the marketplace rejects it, the draft goes for approval instead.
const cfg = readConfig($env);
const http = (o) => this.helpers.httpRequest(o);
const seen = seenStore($getWorkflowStaticData('global'));
const out = [];
for (const it of $input.all()) {
  const item = it.json;
  const cab = cabinetById(cfg, item.cabinetId);
  try {
    await call(http, answerRequest(cab, cfg.urls, item, item.draft.answer));
    seen.add(item.key);
    out.push({ json: { key: item.key, status: 'published', answer: item.draft.answer } });
  } catch (e) {
    const msg = reviewMessage(item, item.draft, `маркетплейс не принял ответ: ${e.message}`);
    await call(http, tgRequest(cfg, 'sendMessage', { chat_id: cfg.telegram.chatId, text: msg, parse_mode: 'HTML', reply_markup: KEYBOARD }));
    seen.add(item.key);
    out.push({ json: { key: item.key, status: 'sent-for-approval', error: e.message } });
  }
}
return out;
