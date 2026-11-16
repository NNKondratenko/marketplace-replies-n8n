import { call } from './marketplaces.mjs';
import { MARKETPLACE_NAMES } from './config.mjs';

// Waiting reviews/questions per account.
//   WB: GET /api/v1/feedbacks/count-unanswered, /api/v1/questions/count-unanswered → data.countUnanswered
//   Ozon: POST /v1/review/count → {unprocessed}
//   Market: first page of NEED_REACTION / needAnswer (up to 50 → «50+»)

export async function countWaiting(http, cab, urls) {
  if (cab.marketplace === 'wb') {
    const h = { Authorization: cab.token };
    const r = await call(http, { method: 'GET', url: `${urls.wb}/api/v1/feedbacks/count-unanswered`, headers: h });
    const q = cab.questions ? await call(http, { method: 'GET', url: `${urls.wb}/api/v1/questions/count-unanswered`, headers: h }) : null;
    return { reviews: r?.data?.countUnanswered ?? 0, questions: q ? q?.data?.countUnanswered ?? 0 : null };
  }
  if (cab.marketplace === 'ozon') {
    const r = await call(http, { method: 'POST', url: `${urls.ozon}/v1/review/count`, headers: { 'Client-Id': cab.clientId, 'Api-Key': cab.token }, body: {} });
    return { reviews: r?.unprocessed ?? 0, questions: null };
  }
  const h = { 'Api-Key': cab.token };
  const r = await call(http, { method: 'POST', url: `${urls.ym}/v2/businesses/${cab.businessId}/goods-feedback`, qs: { limit: 50 }, headers: h, body: { reactionStatus: 'NEED_REACTION' } });
  const q = cab.questions ? await call(http, { method: 'POST', url: `${urls.ym}/v1/businesses/${cab.businessId}/goods-questions`, qs: { limit: 50 }, headers: h, body: { needAnswer: true } }) : null;
  const n = (list, more) => (more ? '50+' : list.length);
  return {
    reviews: n(r?.result?.feedbacks || [], !!r?.result?.paging?.nextPageToken),
    questions: q ? n(q?.result?.questions || [], !!q?.result?.paging?.nextPageToken) : null,
  };
}

export function digestText(rows, now) {
  const date = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' });
  const lines = [`☀️ <b>Отзывы и вопросы на ${date}</b>`, ''];
  let total = 0;
  for (const r of rows) {
    const name = `${MARKETPLACE_NAMES[r.cab.marketplace]} · ${r.cab.name}`.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    if (r.error) {
      lines.push(`⚠️ ${name}: ошибка — ${String(r.error).replace(/</g, '&lt;')}`);
      continue;
    }
    const { reviews, questions } = r.counts;
    total += (Number.parseInt(reviews, 10) || 0) + (Number.parseInt(questions, 10) || 0);
    lines.push(`${name}: отзывов без ответа <b>${reviews}</b>${questions == null ? '' : `, вопросов <b>${questions}</b>`}`);
  }
  lines.push('', total === 0 ? 'Всё отвечено 👌' : 'Позитивные отзывы ИИ отвечает сам, остальное — в этом чате на согласовании.');
  return lines.join('\n');
}
