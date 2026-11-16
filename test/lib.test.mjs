import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { claudeRequest, parseClaude, userPrompt } from '../lib/ai.mjs';
import { cabinetById, readConfig } from '../lib/config.mjs';
import { countWaiting, digestText } from '../lib/digest.mjs';
import { answerRequest, call, forbiddenInAnswer, listRequests, normalize } from '../lib/marketplaces.mjs';
import { decide, seenStore } from '../lib/rules.mjs';
import { doneText, KEYBOARD, parseMessage, readUpdate, reviewMessage } from '../lib/telegram.mjs';
import { ozonReviews, wbFeedbacks, wbQuestions, ymFeedbacks, ymQuestions } from './fixtures/responses.mjs';

const ENV = {
  SELLER_CABINETS: JSON.stringify([
    { id: 'wb-main', name: 'WB основной', marketplace: 'wb', tokenEnv: 'WB_TOKEN' },
    { id: 'oz-main', name: 'Ozon', marketplace: 'ozon', tokenEnv: 'OZ_KEY', clientIdEnv: 'OZ_CLIENT' },
    { id: 'ym-main', name: 'Маркет', marketplace: 'ym', tokenEnv: 'YM_KEY', businessId: 123456, questions: true },
  ]),
  WB_TOKEN: 'wb-secret',
  OZ_KEY: 'oz-secret',
  OZ_CLIENT: '42',
  YM_KEY: 'ACMA:ym-secret',
  ANTHROPIC_API_KEY: 'sk-test',
  BRAND_NAME: 'Свет',
  REPLY_SIGNATURE: 'Команда «Свет»',
  TELEGRAM_BOT_TOKEN: 'tg',
  TELEGRAM_CHAT_ID: '-100500',
  TELEGRAM_WEBHOOK_SECRET: 's3cret',
};
const cfg = readConfig(ENV);
const wb = cabinetById(cfg, 'wb-main');
const oz = cabinetById(cfg, 'oz-main');
const ym = cabinetById(cfg, 'ym-main');

test('config: cabinets, secrets from their own variables, clear errors', () => {
  assert.equal(cfg.cabinets.length, 3);
  assert.equal(wb.token, 'wb-secret');
  assert.equal(oz.clientId, '42');
  assert.equal(ym.businessId, 123456);
  assert.equal(cfg.model, 'claude-opus-5-5');
  assert.equal(cfg.autoPublish, true);
  assert.throws(() => readConfig({ ...ENV, WB_TOKEN: '' }), /нет токена в переменной WB_TOKEN/);
  assert.throws(() => readConfig({ ...ENV, SELLER_CABINETS: '[{"id":"a b","marketplace":"wb"}]' }), /латиница/);
  assert.throws(() => readConfig({ ...ENV, SELLER_CABINETS: '{' }), /не JSON/);
  assert.throws(() => readConfig({ ...ENV, SELLER_CABINETS: JSON.stringify([{ id: 'y', marketplace: 'ym', tokenEnv: 'YM_KEY' }]) }), /businessId/);
});

test('list requests per marketplace', () => {
  const [r, q] = listRequests(wb, cfg.urls);
  assert.equal(r.url, 'https://feedbacks-api.wildberries.ru/api/v1/feedbacks');
  assert.deepEqual(r.qs, { isAnswered: false, take: 50, skip: 0, order: 'dateAsc' });
  assert.deepEqual(r.headers, { Authorization: 'wb-secret' });
  assert.equal(q.url, 'https://feedbacks-api.wildberries.ru/api/v1/questions');
  const [o] = listRequests(oz, cfg.urls);
  assert.equal(o.url, 'https://api-seller.ozon.ru/v1/review/list');
  assert.deepEqual(o.body, { status: 'UNPROCESSED', limit: 50, sort_dir: 'ASC' });
  assert.deepEqual(o.headers, { 'Client-Id': '42', 'Api-Key': 'oz-secret' });
  assert.equal(listRequests(oz, cfg.urls).length, 1, 'Ozon questions are not connected');
  const [y, yq] = listRequests(ym, cfg.urls);
  assert.equal(y.url, 'https://api.partner.market.yandex.ru/v2/businesses/123456/goods-feedback');
  assert.deepEqual(y.body, { reactionStatus: 'NEED_REACTION' });
  assert.equal(yq.url, 'https://api.partner.market.yandex.ru/v1/businesses/123456/goods-questions');
  assert.deepEqual(yq.body, { needAnswer: true, sort: 'CREATED_AT_ASC' });
});

test('normalize: WB reviews and questions, Ozon reviews, Market reviews and questions (only from buyers)', () => {
  const [good, bad] = normalize(wb, 'review', wbFeedbacks);
  assert.equal(good.key, 'wb-main|review|YX52RZEBhH9mrcYdEJuD');
  assert.equal(good.product, 'Молитвослов в твёрдом переплёте');
  assert.equal(good.sku, '987654321');
  assert.equal(good.rating, 5);
  assert.equal(good.author, 'Николай');
  assert.equal(bad.hasMedia, true);
  const [q] = normalize(wb, 'question', wbQuestions);
  assert.equal(q.kind, 'question');
  assert.equal(q.rating, null);
  const [o] = normalize(oz, 'review', ozonReviews);
  assert.equal(o.id, '01923e1c-8e2d-7c6b-b1f0-4a2c5e6f7a81');
  assert.equal(o.sku, '1234567890');
  const [y] = normalize(ym, 'review', ymFeedbacks);
  assert.deepEqual([y.id, y.sku, y.rating, y.pros, y.cons, y.text], ['459982133', 'BOOK-777', 4, 'Красивое издание', 'Долго ехала', 'В целом довольна']);
  const yq = normalize(ym, 'question', ymQuestions);
  assert.equal(yq.length, 1, 'answers by the business itself are not questions');
  assert.equal(yq[0].id, '8800111');
  assert.deepEqual(normalize(wb, 'review', { data: null }), []);
});

test('answer requests match each API', () => {
  const [good] = normalize(wb, 'review', wbFeedbacks);
  assert.deepEqual(answerRequest(wb, cfg.urls, good, 'Спасибо!'), {
    method: 'POST',
    url: 'https://feedbacks-api.wildberries.ru/api/v1/feedbacks/answer',
    headers: { Authorization: 'wb-secret' },
    body: { id: 'YX52RZEBhH9mrcYdEJuD', text: 'Спасибо!' },
  });
  const [q] = normalize(wb, 'question', wbQuestions);
  assert.deepEqual(answerRequest(wb, cfg.urls, q, 'Формат А6').body, { id: '2ncBtX4B9I0UHoornoqG', answer: { text: 'Формат А6' }, state: 'wbRu' });
  assert.equal(answerRequest(wb, cfg.urls, q, 'x').method, 'PATCH');
  const [o] = normalize(oz, 'review', ozonReviews);
  assert.deepEqual(answerRequest(oz, cfg.urls, o, 'Спасибо').body, { review_id: o.id, text: 'Спасибо', mark_review_as_processed: true });
  const [y] = normalize(ym, 'review', ymFeedbacks);
  const yr = answerRequest(ym, cfg.urls, y, 'Спасибо');
  assert.equal(yr.url, 'https://api.partner.market.yandex.ru/v2/businesses/123456/goods-feedback/comments/update');
  assert.deepEqual(yr.body, { feedbackId: 459982133, comment: { text: 'Спасибо' } });
  const [yq] = normalize(ym, 'question', ymQuestions);
  assert.deepEqual(answerRequest(ym, cfg.urls, yq, 'Да, есть').body, { operationType: 'CREATE', parentEntityId: { id: 8800111, type: 'QUESTION' }, text: 'Да, есть' });
});

test('forbidden content in answers', () => {
  assert.deepEqual(forbiddenInAnswer('Спасибо за отзыв!'), []);
  assert.deepEqual(forbiddenInAnswer('Пишите на shop@mail.ru или +7 (999) 123-45-67, наш сайт svet.ru и Telegram'), ['ссылка', 'телефон', 'e-mail', 'мессенджер']);
  assert.ok(forbiddenInAnswer('а'.repeat(1001)).includes('длиннее 1000 символов'));
});

test('Claude request: model, effort, schema, fallback, no sampling params; prompt carries the review', () => {
  const [, bad] = normalize(wb, 'review', wbFeedbacks);
  const r = claudeRequest(cfg, bad);
  assert.equal(r.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(r.headers['anthropic-version'], '2026-10-21');
  assert.equal(r.headers['x-api-key'], 'sk-test');
  assert.equal(r.body.model, 'claude-opus-5-5');
  assert.equal(r.body.output_config.effort, 'low');
  assert.equal(r.body.output_config.format.type, 'json_schema');
  assert.equal(r.body.fallbacks, 'default');
  assert.ok(!('temperature' in r.body));
  assert.match(r.body.system, /«Свет»/);
  assert.match(r.body.system, /Команда «Свет»/);
  const p = userPrompt(bad);
  assert.match(p, /Оценка: 2 из 5/);
  assert.match(p, /Недостатки: Упаковка/);
  assert.match(p, /приложены фото/);
  assert.match(claudeRequest(cfg, bad, { retry: 'старый' }).body.messages[0].content, /не подошёл: «старый»/);
});

const claude = (o) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }] });

test('parseClaude: normal, refusal, broken JSON, forbidden content forces a check', () => {
  assert.deepEqual(parseClaude(claude({ answer: 'Спасибо!', sentiment: 'positive', needs_human: false, reason: '' })), { answer: 'Спасибо!', sentiment: 'positive', needs_human: false, reason: '' });
  assert.equal(parseClaude({ stop_reason: 'refusal', content: [] }).needs_human, true);
  assert.equal(parseClaude({ content: [{ type: 'text', text: 'не json' }] }).needs_human, true);
  const c = parseClaude(claude({ answer: 'Напишите нам в whatsapp', sentiment: 'neutral', needs_human: false, reason: '' }));
  assert.equal(c.needs_human, true);
  assert.match(c.reason, /мессенджер/);
});

test('rules: only clearly positive reviews go out by themselves', () => {
  const [good, bad] = normalize(wb, 'review', wbFeedbacks);
  const [q] = normalize(wb, 'question', wbQuestions);
  const [y] = normalize(ym, 'review', ymFeedbacks);
  const ok = { answer: 'x', sentiment: 'positive', needs_human: false, reason: '' };
  assert.deepEqual(decide(cfg, good, ok), { publish: true, why: '' });
  assert.equal(decide(cfg, bad, ok).publish, false);
  assert.equal(decide(cfg, q, ok).publish, false);
  assert.equal(decide(cfg, good, { ...ok, needs_human: true, reason: 'брак' }).why, 'брак');
  assert.equal(decide(cfg, good, { ...ok, sentiment: 'negative' }).publish, false);
  assert.equal(decide(cfg, y, ok).publish, true, 'short cons like «Долго ехала» on a 4★ review still go');
  assert.equal(decide({ ...cfg, autoPublish: false }, good, ok).publish, false);
  assert.equal(decide({ ...cfg, autoMinRating: 5 }, y, ok).publish, false);
});

test('seen store: remembers keys, forgets after TTL', () => {
  const data = {};
  const s = seenStore(data, 1000);
  s.add('a');
  assert.equal(s.has('a'), true);
  assert.equal(seenStore(data, 1000 + 44 * 86400_000).has('a'), true);
  assert.equal(seenStore(data, 1000 + 46 * 86400_000).has('a'), false);
});

test('Telegram: message carries everything to act later; buttons; parsing back', () => {
  const [, bad] = normalize(wb, 'review', wbFeedbacks);
  const html = reviewMessage(bad, { answer: 'Ирина, простите за испорченный подарок <3' }, 'жалоба на упаковку');
  assert.match(html, /^🔴 <b>Wildberries<\/b> · WB основной · отзыв ★★☆☆☆/);
  assert.match(html, /Товар: Календарь настенный 2027/);
  assert.match(html, /&lt;3/);
  assert.match(html, /🔖 wb-main\|review\|Zq81PZEBhH9mrcYdE111\|111222333$/);
  // Telegram returns plain text without tags and entities:
  const plain = html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const m = parseMessage(plain);
  assert.equal(m.draft, 'Ирина, простите за испорченный подарок <3');
  assert.match(m.original, /Пришла с помятым углом/);
  assert.deepEqual(m.ref, { cabinetId: 'wb-main', kind: 'review', id: 'Zq81PZEBhH9mrcYdE111', sku: '111222333' });
  assert.deepEqual(KEYBOARD.inline_keyboard.flat().map((b) => b.callback_data), ['publish', 'redo', 'skip']);
  assert.match(doneText(plain, '✅ Опубликовано'), /^✅ Опубликовано\n\n🔴/);
});

test('Telegram updates: secret header, our chat only, buttons and replies', () => {
  const h = { 'x-telegram-bot-api-secret-token': 's3cret' };
  const cb = (data, chat = -100500) => ({ callback_query: { id: 'q1', data, from: { first_name: 'Ольга' }, message: { message_id: 7, chat: { id: chat }, text: 'txt' } } });
  assert.deepEqual(readUpdate(cfg, h, cb('publish')), { action: 'publish', callbackId: 'q1', messageId: 7, text: 'txt', user: 'Ольга' });
  assert.equal(readUpdate(cfg, {}, cb('publish')).action, 'ignore');
  assert.equal(readUpdate(cfg, h, cb('publish', 999)).action, 'ignore');
  assert.equal(readUpdate(cfg, h, cb('hack')).action, 'ignore');
  const reply = { message: { chat: { id: -100500 }, text: ' Свой ответ ', from: { first_name: 'Ольга' }, reply_to_message: { message_id: 7, text: 'orig' } } };
  assert.deepEqual(readUpdate(cfg, h, reply), { action: 'custom', messageId: 7, text: 'orig', answer: 'Свой ответ', user: 'Ольга' });
  assert.equal(readUpdate({ ...cfg, telegram: { ...cfg.telegram, secret: '' } }, h, cb('publish')).action, 'ignore', 'no secret configured = closed');
});

test('call(): retries 429/5xx, reports others with path and status', async () => {
  let n = 0;
  const flaky = async () => {
    if (++n < 2) throw Object.assign(new Error('Too Many Requests'), { httpCode: '429' });
    return { ok: true };
  };
  assert.deepEqual(await call(flaky, { method: 'GET', url: 'https://x/api/v1/feedbacks', headers: {} }), { ok: true });
  await assert.rejects(call(async () => Promise.reject(Object.assign(new Error('Unauthorized'), { httpCode: '401' })), { method: 'GET', url: 'https://x/api/v1/feedbacks', headers: {} }), /GET \/api\/v1\/feedbacks: 401 Unauthorized/);
});

test('digest: counts per account', async () => {
  const http = async (o) =>
    o.url.endsWith('/feedbacks/count-unanswered') ? { data: { countUnanswered: 3 } } :
    o.url.endsWith('/questions/count-unanswered') ? { data: { countUnanswered: 1 } } :
    o.url.endsWith('/v1/review/count') ? { unprocessed: 0, processed: 10, total: 10 } :
    o.url.includes('goods-feedback') ? { result: { feedbacks: new Array(50).fill({}), paging: { nextPageToken: 'n' } } } :
    { result: { questions: [{}], paging: {} } };
  const rows = [];
  for (const cab of cfg.cabinets) rows.push({ cab, counts: await countWaiting(http, cab, cfg.urls) });
  const text = digestText([...rows, { cab: wb, error: '401 Unauthorized' }], new Date('2026-11-16T06:00:00Z'));
  assert.match(text, /16 ноября/);
  assert.match(text, /Wildberries · WB основной: отзывов без ответа <b>3<\/b>, вопросов <b>1<\/b>/);
  assert.match(text, /Ozon · Ozon: отзывов без ответа <b>0<\/b>$/m);
  assert.match(text, /Яндекс Маркет · Маркет: отзывов без ответа <b>50\+<\/b>, вопросов <b>1<\/b>/);
  assert.match(text, /⚠️ Wildberries · WB основной: ошибка — 401 Unauthorized/);
});

test('built workflows: valid JSON, every Code node parses, triggers wired', () => {
  for (const f of ['0-setup-telegram', '1-replies', '2-approval', '3-digest']) {
    const wf = JSON.parse(readFileSync(new URL(`../workflows/${f}.json`, import.meta.url), 'utf8'));
    assert.match(wf.id, /^[A-Za-z0-9]{16}$/);
    for (const n of wf.nodes.filter((x) => x.type === 'n8n-nodes-base.code')) {
      assert.doesNotThrow(() => new Function(`return (async function(){${n.parameters.jsCode}})`), `${f} / ${n.name}`);
      assert.doesNotMatch(n.parameters.jsCode, /^export /m, `${f} / ${n.name}: export left in`);
    }
    for (const from of Object.keys(wf.connections)) assert.ok(wf.nodes.some((n) => n.name === from), `${f}: dangling ${from}`);
  }
});
