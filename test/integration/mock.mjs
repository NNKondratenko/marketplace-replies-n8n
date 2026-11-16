// Stand-in for the marketplace, Claude and Telegram APIs for the integration test (CI).
// Every call is recorded; GET /__calls returns the log.
import { createServer } from 'node:http';
import { ozonReviews, wbFeedbacks, wbQuestions, ymFeedbacks, ymQuestions } from '../fixtures/responses.mjs';

const calls = [];
let messageId = 100;

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

function claude(body) {
  const prompt = body.messages?.[0]?.content || '';
  const low = /Оценка: [12] из 5/.test(prompt);
  const question = /, вопрос о товаре/.test(prompt);
  const answer = question ? 'Спасибо за вопрос! Уточним у коллег и ответим.' : low ? 'Простите, что так вышло. Напишите нам в чат с продавцом — разберёмся.' : 'Спасибо за тёплый отзыв! Рады, что всё понравилось.';
  const out = { answer, sentiment: low ? 'negative' : question ? 'neutral' : 'positive', needs_human: low || question, reason: low ? 'жалоба на повреждение' : question ? 'нужны данные о товаре' : '' };
  return { id: 'msg_test', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(out) }], usage: { input_tokens: 10, output_tokens: 10 } };
}

createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (p === '/__calls') return send(res, 200, calls);
    const body = raw ? JSON.parse(raw) : null;
    calls.push({ method: req.method, path: p, query: Object.fromEntries(url.searchParams), headers: { auth: req.headers.authorization || '', apiKey: req.headers['api-key'] || '', clientId: req.headers['client-id'] || '', xApiKey: req.headers['x-api-key'] || '', version: req.headers['anthropic-version'] || '' }, body });

    // Wildberries
    if (p === '/wb/api/v1/feedbacks' && req.method === 'GET') return send(res, 200, wbFeedbacks);
    if (p === '/wb/api/v1/questions' && req.method === 'GET') return send(res, 200, wbQuestions);
    if (p === '/wb/api/v1/feedbacks/answer' || (p === '/wb/api/v1/questions' && req.method === 'PATCH')) return send(res, 200, { data: null, error: false, errorText: '', additionalErrors: null });
    if (p.endsWith('/count-unanswered')) return send(res, 200, { data: { countUnanswered: p.includes('feedbacks') ? 1 : 1, countUnansweredToday: 0 }, error: false });
    // Ozon
    if (p === '/ozon/v1/review/list') return send(res, 200, ozonReviews);
    if (p === '/ozon/v1/review/comment/create') return send(res, 200, { comment_id: 'c1' });
    if (p === '/ozon/v1/review/count') return send(res, 200, { processed: 10, total: 10, unprocessed: 0 });
    // Yandex Market
    if (/^\/ym\/v2\/businesses\/\d+\/goods-feedback$/.test(p)) return send(res, 200, ymFeedbacks);
    if (/^\/ym\/v1\/businesses\/\d+\/goods-questions$/.test(p)) return send(res, 200, ymQuestions);
    if (p.endsWith('/goods-feedback/comments/update')) return send(res, 200, { status: 'OK', result: { id: 1, text: body?.comment?.text, status: 'UNMODERATED' } });
    if (p.endsWith('/goods-questions/update')) return send(res, 200, { status: 'OK', result: { entity: { id: 9, type: 'ANSWER' } } });
    // Claude
    if (p === '/anthropic/v1/messages') return send(res, 200, claude(body));
    // Telegram
    const tg = /^\/tg\/bot[^/]+\/(\w+)$/.exec(p);
    if (tg) return send(res, 200, { ok: true, result: tg[1] === 'sendMessage' ? { message_id: ++messageId, chat: { id: body.chat_id }, text: body.text } : true });
    send(res, 404, { error: `no mock for ${req.method} ${p}` });
  });
}).listen(9000, '127.0.0.1', () => console.log('mock on :9000'));
