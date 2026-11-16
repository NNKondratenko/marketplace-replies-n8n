//@lib config marketplaces telegram
// Run once after import: points the Telegram bot at the approval workflow's webhook.
const cfg = readConfig($env);
const http = (o) => this.helpers.httpRequest(o);
const base = String($env.WEBHOOK_URL || '').replace(/\/?$/, '/');
if (!/^https:\/\//.test(base)) throw new Error('WEBHOOK_URL должен быть публичным https-адресом n8n (Telegram не шлёт на http)');
if (!cfg.telegram.secret) throw new Error('Задайте TELEGRAM_WEBHOOK_SECRET');
const url = `${base}webhook/marketplace-replies-tg`;
const r = await call(http, tgRequest(cfg, 'setWebhook', { url, secret_token: cfg.telegram.secret, allowed_updates: ['callback_query', 'message'], drop_pending_updates: true }));
await call(http, tgRequest(cfg, 'sendMessage', { chat_id: cfg.telegram.chatId, text: '✅ Бот подключён: сюда будут приходить ответы на согласование.' }));
return [{ json: { webhook: url, ok: r?.ok ?? null } }];
