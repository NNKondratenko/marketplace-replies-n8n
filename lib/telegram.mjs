import { MARKETPLACE_NAMES } from './config.mjs';

// Approval in Telegram. The message carries everything needed to act on it later (the approval workflow is
// stateless): the item reference in the last line, the original text and the draft between markers.

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const stars = (r) => (r == null ? '' : ' ' + '★'.repeat(r) + '☆'.repeat(5 - r));
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export const MARK_TEXT = '📝 Текст:';
export const MARK_DRAFT = '✍️ Ответ:';
export const MARK_REF = '🔖';

export function ref(item) {
  return `${MARK_REF} ${item.cabinetId}|${item.kind}|${item.id}|${item.sku}`;
}

export function parseRef(text) {
  const m = new RegExp(`${MARK_REF} ([A-Za-z0-9_-]+)\\|(review|question)\\|([^|\\s]+)\\|(\\S*)\\s*$`).exec(text || '');
  return m ? { cabinetId: m[1], kind: m[2], id: m[3], sku: m[4] } : null;
}

function section(text, start, end) {
  const i = text.indexOf(start);
  if (i < 0) return '';
  const from = i + start.length;
  const j = end ? text.indexOf(end, from) : -1;
  return text.slice(from, j < 0 ? undefined : j).trim();
}

/** Pulls the review text and the draft back out of a message (Telegram gives us its plain text). */
export function parseMessage(text) {
  return {
    original: section(text, MARK_TEXT, MARK_DRAFT),
    draft: section(text, MARK_DRAFT, '\n⚠️') || section(text, MARK_DRAFT, `\n${MARK_REF}`),
    ref: parseRef(text),
  };
}

export function reviewMessage(item, draft, why) {
  const head = `${item.rating != null && item.rating <= 2 ? '🔴' : item.kind === 'question' ? '🔵' : '🟡'} <b>${esc(MARKETPLACE_NAMES[item.marketplace])}</b> · ${esc(item.cabinetName)} · ${item.kind === 'review' ? 'отзыв' : 'вопрос'}${stars(item.rating)}`;
  const meta = [item.product && `Товар: ${esc(item.product)}`, item.sku && `Артикул: ${esc(item.sku)}`, item.author && `Покупатель: ${esc(item.author)}`].filter(Boolean).join('\n');
  const body = [item.pros && `👍 ${item.pros}`, item.cons && `👎 ${item.cons}`, item.text].filter(Boolean).join('\n') || '(без текста)';
  return [
    head,
    meta,
    '',
    `${MARK_TEXT}\n${esc(cut(body, 1500))}`,
    '',
    `${MARK_DRAFT}\n${esc(draft.answer || '(ИИ не предложил ответ — напишите свой)')}`,
    '',
    `⚠️ ${esc(why || 'нужна проверка')}`,
    '<i>Ответьте на это сообщение своим текстом — опубликую его вместо черновика.</i>',
    ref(item),
  ]
    .filter((l, i, a) => !(l === '' && a[i - 1] === ''))
    .join('\n');
}

export const KEYBOARD = {
  inline_keyboard: [
    [
      { text: '✅ Опубликовать', callback_data: 'publish' },
      { text: '🔁 Другой вариант', callback_data: 'redo' },
    ],
    [{ text: '🗑 Не отвечать', callback_data: 'skip' }],
  ],
};

/** The message after it was handled: same text, a status line on top, no buttons. */
export function doneText(plainText, status) {
  return `${status}\n\n${plainText}`;
}

export function tgRequest(cfg, method, body) {
  return { method: 'POST', url: `${cfg.urls.telegram}/bot${cfg.telegram.token}/${method}`, headers: {}, body };
}

/** What a webhook update asks for. Only our chat, only with the right secret header. */
export function readUpdate(cfg, headers, update) {
  const secret = headers?.['x-telegram-bot-api-secret-token'];
  if (!cfg.telegram.secret || secret !== cfg.telegram.secret) return { action: 'ignore', why: 'bad secret' };
  const cq = update?.callback_query;
  if (cq?.message) {
    if (String(cq.message.chat?.id) !== String(cfg.telegram.chatId)) return { action: 'ignore', why: 'foreign chat' };
    const action = ['publish', 'redo', 'skip'].includes(cq.data) ? cq.data : 'ignore';
    return { action, callbackId: cq.id, messageId: cq.message.message_id, text: cq.message.text || '', user: cq.from?.first_name || '' };
  }
  const msg = update?.message;
  if (msg?.reply_to_message && msg.text && String(msg.chat?.id) === String(cfg.telegram.chatId)) {
    return { action: 'custom', messageId: msg.reply_to_message.message_id, text: msg.reply_to_message.text || '', answer: msg.text.trim(), user: msg.from?.first_name || '' };
  }
  return { action: 'ignore', why: 'not for us' };
}
