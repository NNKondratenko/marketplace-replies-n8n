//@lib config marketplaces telegram digest
// Morning digest: how many reviews and questions are waiting in each account.
const cfg = readConfig($env);
const http = (o) => this.helpers.httpRequest(o);
const rows = [];
for (const cab of cfg.cabinets) {
  try {
    rows.push({ cab, counts: await countWaiting(http, cab, cfg.urls) });
  } catch (e) {
    rows.push({ cab, error: e.message });
  }
}
const text = digestText(rows, new Date());
await call(http, tgRequest(cfg, 'sendMessage', { chat_id: cfg.telegram.chatId, text, parse_mode: 'HTML' }));
return [{ json: { text } }];
