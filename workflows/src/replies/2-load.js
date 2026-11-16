//@lib config marketplaces telegram
// Loads unanswered reviews and questions from every account. One account failing (expired token, API down)
// does not stop the others: the error goes to Telegram and the run continues.
const cfg = readConfig($env);
const http = (o) => this.helpers.httpRequest(o);
const out = [];
const errors = [];
for (const it of $input.all()) {
  const cab = cabinetById(cfg, it.json.cabinetId);
  for (const req of listRequests(cab, cfg.urls)) {
    try {
      const resp = await call(http, req);
      for (const item of normalize(cab, req.kind, resp)) out.push({ json: item });
    } catch (e) {
      errors.push(`${cab.name} (${req.kind === 'review' ? 'отзывы' : 'вопросы'}): ${e.message}`);
    }
  }
}
if (errors.length && cfg.telegram.token && cfg.telegram.chatId) {
  await call(http, tgRequest(cfg, 'sendMessage', { chat_id: cfg.telegram.chatId, text: `⚠️ Не удалось загрузить:\n${errors.join('\n')}` })).catch(() => {});
}
return out;
