//@lib config marketplaces ai telegram
// Telegram webhook: ✅ publish the draft · 🔁 ask Claude for another one · 🗑 leave unanswered ·
// a reply to the message with your own text publishes that text.
const cfg = readConfig($env);
const http = (o) => this.helpers.httpRequest(o);
const tg = (method, body) => call(http, tgRequest(cfg, method, body));
const results = [];

for (const it of $input.all()) {
  const u = readUpdate(cfg, it.json.headers, it.json.body);
  if (u.action === 'ignore') {
    results.push({ json: { action: 'ignore', why: u.why } });
    continue;
  }
  const msg = parseMessage(u.text);
  const cab = msg.ref ? cabinetById(cfg, msg.ref.cabinetId) : null;
  const ack = (text) => (u.callbackId ? tg('answerCallbackQuery', { callback_query_id: u.callbackId, text }) : Promise.resolve());
  if (!msg.ref || !cab) {
    await ack('Не нашёл, к какому отзыву это относится');
    results.push({ json: { action: u.action, error: 'no reference' } });
    continue;
  }
  const item = { ...msg.ref, marketplace: cab.marketplace, cabinetName: cab.name, text: msg.original, rating: null, product: '', pros: '', cons: '', author: '' };
  const finish = (status) => tg('editMessageText', { chat_id: cfg.telegram.chatId, message_id: u.messageId, text: doneText(u.text, status), reply_markup: { inline_keyboard: [] } });

  try {
    if (u.action === 'publish' || u.action === 'custom') {
      const text = u.action === 'custom' ? u.answer : msg.draft;
      const problems = forbiddenInAnswer(text);
      if (!text || problems.length) {
        await ack(`Не публикую: ${problems.join(', ') || 'пустой ответ'}`);
        if (u.action === 'custom') await tg('sendMessage', { chat_id: cfg.telegram.chatId, reply_to_message_id: u.messageId, text: `Не публикую: ${problems.join(', ')}. Исправьте и пришлите снова.` });
        results.push({ json: { action: u.action, error: problems.join(', ') } });
        continue;
      }
      await call(http, answerRequest(cab, cfg.urls, item, text));
      await ack('Опубликовано');
      await finish(u.action === 'custom' ? `✅ Опубликован ответ ${u.user || 'менеджера'}:\n«${text}»` : `✅ Опубликовано${u.user ? ` (${u.user})` : ''}`);
      results.push({ json: { action: u.action, key: `${item.cabinetId}|${item.kind}|${item.id}`, status: 'published' } });
    } else if (u.action === 'redo') {
      await ack('Пишу другой вариант…');
      const draft = parseClaude(await call(http, claudeRequest(cfg, item, { retry: msg.draft })));
      await tg('editMessageText', {
        chat_id: cfg.telegram.chatId,
        message_id: u.messageId,
        text: reviewMessage({ ...item, product: '', sku: item.sku }, draft, draft.reason || 'новый вариант'),
        parse_mode: 'HTML',
        reply_markup: KEYBOARD,
      });
      results.push({ json: { action: 'redo', status: 'redrafted' } });
    } else if (u.action === 'skip') {
      await ack('Оставили без ответа');
      await finish(`🗑 Без ответа${u.user ? ` (${u.user})` : ''}`);
      results.push({ json: { action: 'skip', status: 'skipped' } });
    }
  } catch (e) {
    await ack('Ошибка — подробности в чате').catch(() => {});
    await tg('sendMessage', { chat_id: cfg.telegram.chatId, reply_to_message_id: u.messageId, text: `⚠️ ${e.message}` }).catch(() => {});
    results.push({ json: { action: u.action, error: e.message } });
  }
}
return results;
