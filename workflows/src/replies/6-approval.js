//@lib config marketplaces rules telegram
// Sends the draft to the Telegram chat with buttons. The approval workflow takes it from there.
const cfg = readConfig($env);
const http = (o) => this.helpers.httpRequest(o);
const seen = seenStore($getWorkflowStaticData('global'));
const out = [];
for (const it of $input.all()) {
  const item = it.json;
  const r = await call(
    http,
    tgRequest(cfg, 'sendMessage', { chat_id: cfg.telegram.chatId, text: reviewMessage(item, item.draft, item.why), parse_mode: 'HTML', reply_markup: KEYBOARD }),
  );
  seen.add(item.key);
  out.push({ json: { key: item.key, status: 'sent-for-approval', telegramMessageId: r?.result?.message_id ?? null } });
}
return out;
