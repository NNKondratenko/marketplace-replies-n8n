import { forbiddenInAnswer, MAX_ANSWER } from './marketplaces.mjs';
import { MARKETPLACE_NAMES } from './config.mjs';

// Claude writes the answer and says whether a person should look at it first.
// Raw HTTP (there is no SDK inside n8n): POST /v1/messages, structured output by JSON schema.

export const ANSWER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'sentiment', 'needs_human', 'reason'],
  properties: {
    answer: { type: 'string', description: 'Ответ продавца, готовый к публикации' },
    sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative'] },
    needs_human: { type: 'boolean', description: 'true, если ответ должен проверить человек' },
    reason: { type: 'string', description: 'Коротко: почему нужна проверка (или пусто)' },
  },
};

export function systemPrompt(cfg) {
  return `Ты отвечаешь покупателям от имени продавца${cfg.brand ? ` «${cfg.brand}»` : ''} на маркетплейсах (Wildberries, Ozon, Яндекс Маркет).
Тон: ${cfg.tone}.

Правила ответа:
- Обращайся по имени, если оно есть. Упомяни товар по-человечески, без артикулов.
- Благодари за отзыв, отвечай на суть: что понравилось — порадуйся вместе, что не понравилось — признай без оправданий.
- Не обещай возвратов, компенсаций, скидок, сроков и замен: решение принимает продавец. Предложи написать в чат с продавцом на маркетплейсе.
- Никаких ссылок, телефонов, почты, мессенджеров и упоминаний других площадок — маркетплейсы за это снимают ответ.
- Не выдумывай характеристики, состав, наличие, сроки поставки. Если вопрос требует фактов, которых нет в тексте, — needs_human=true и нейтральный черновик.
- Не спорь с покупателем и не обвиняй его. Без канцелярита, шаблонных «Уважаемый клиент», CAPS и эмодзи-гирлянд (одно уместное эмодзи можно).
- 2–5 предложений, до ${MAX_ANSWER} символов.${cfg.signature ? `\n- Заканчивай подписью: «${cfg.signature}».` : ''}

needs_human=true, если: жалоба на брак, повреждение, пересорт, недовложение, доставку; просьба о возврате или деньгах; угрозы, суд, Роспотребнадзор; здоровье и безопасность; оскорбления; вопрос, на который нельзя ответить без данных продавца. В reason — одна короткая фраза.`;
}

export function userPrompt(item) {
  const lines = [`${MARKETPLACE_NAMES[item.marketplace]}, ${item.kind === 'review' ? 'отзыв' : 'вопрос'} о товаре${item.product ? ` «${item.product}»` : ''}${item.sku ? ` (артикул ${item.sku})` : ''}.`];
  if (item.author) lines.push(`Покупатель: ${item.author}`);
  if (item.rating != null) lines.push(`Оценка: ${item.rating} из 5`);
  if (item.pros) lines.push(`Достоинства: ${item.pros}`);
  if (item.cons) lines.push(`Недостатки: ${item.cons}`);
  lines.push(`${item.kind === 'review' ? 'Комментарий' : 'Вопрос'}: ${item.text || '(без текста)'}`);
  if (item.hasMedia) lines.push('К отзыву приложены фото или видео.');
  return lines.join('\n');
}

export function claudeRequest(cfg, item, opts = {}) {
  const messages = [{ role: 'user', content: userPrompt(item) + (opts.retry ? `\n\nПредыдущий вариант ответа не подошёл: «${opts.retry}». Напиши заметно иначе.` : '') }];
  return {
    method: 'POST',
    url: `${cfg.urls.anthropic}/v1/messages`,
    headers: {
      'x-api-key': cfg.anthropicKey,
      'anthropic-version': '2026-10-21',
      // If a safety classifier declines, the API retries on a fallback model inside the same call.
      'anthropic-beta': 'server-side-fallback-2026-07-01',
      'content-type': 'application/json',
    },
    body: {
      model: cfg.model,
      max_tokens: 2000,
      // A short customer-service reply: low effort keeps it fast and cheap per review.
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ANSWER_SCHEMA } },
      fallbacks: 'default',
      system: systemPrompt(cfg),
      messages,
    },
  };
}

/** Parses the Messages API response. Anything unexpected becomes a draft that a person must check. */
export function parseClaude(resp) {
  if (!resp || resp.stop_reason === 'refusal') return { answer: '', sentiment: 'neutral', needs_human: true, reason: 'ИИ отказался отвечать — нужен ответ человека' };
  const text = (resp.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let out;
  try {
    out = JSON.parse(text);
  } catch {
    return { answer: text.trim().slice(0, MAX_ANSWER), sentiment: 'neutral', needs_human: true, reason: 'ИИ вернул ответ не в том формате' };
  }
  const answer = String(out.answer || '').trim();
  const problems = forbiddenInAnswer(answer);
  return {
    answer,
    sentiment: ['positive', 'neutral', 'negative'].includes(out.sentiment) ? out.sentiment : 'neutral',
    needs_human: !!out.needs_human || problems.length > 0 || !answer,
    reason: [out.reason, problems.length ? `в ответе: ${problems.join(', ')}` : ''].filter(Boolean).join('; '),
  };
}
