// Marketplace APIs: request builders (pure, testable) and normalizers into one shape.
//
// Wildberries «Отзывы и вопросы» (dev.wildberries.ru, Customer Communication), header Authorization: <token>
//   GET  /api/v1/feedbacks?isAnswered=false&take&skip&order   → data.feedbacks[]
//   POST /api/v1/feedbacks/answer {id, text}
//   GET  /api/v1/questions?isAnswered=false&take&skip&order   → data.questions[]
//   PATCH /api/v1/questions {id, answer:{text}, state:"wbRu"}
// Ozon Seller API, headers Client-Id + Api-Key (reviews need the Premium Plus subscription)
//   POST /v1/review/list {status:"UNPROCESSED", limit 20..100, sort_dir, last_id} → reviews[], has_next, last_id
//   POST /v1/review/comment/create {review_id, text, mark_review_as_processed}
// Yandex Market Partner API, header Api-Key (scope «communication»)
//   POST /v2/businesses/{businessId}/goods-feedback?limit {reactionStatus:"NEED_REACTION"} → result.feedbacks[]
//   POST /v2/businesses/{businessId}/goods-feedback/comments/update {feedbackId, comment:{text}}
//   POST /v1/businesses/{businessId}/goods-questions?limit {needAnswer:true}           → result.questions[]
//   POST /v1/businesses/{businessId}/goods-questions/update {operationType:"CREATE", parentEntityId:{id,type:"QUESTION"}, text}

/** Item shape used everywhere after loading. */
export function makeItem(cab, kind, fields) {
  return {
    key: `${cab.id}|${kind}|${fields.id}`,
    cabinetId: cab.id,
    cabinetName: cab.name,
    marketplace: cab.marketplace,
    kind, // 'review' | 'question'
    id: String(fields.id),
    sku: fields.sku != null ? String(fields.sku) : '',
    product: fields.product || '',
    rating: fields.rating ?? null,
    text: (fields.text || '').trim(),
    pros: (fields.pros || '').trim(),
    cons: (fields.cons || '').trim(),
    author: (fields.author || '').trim(),
    createdAt: fields.createdAt || null,
    hasMedia: !!fields.hasMedia,
  };
}

// ───────────────────────── loading ─────────────────────────

export function listRequests(cab, urls, take = 50) {
  const reqs = [];
  if (cab.marketplace === 'wb') {
    const headers = { Authorization: cab.token };
    reqs.push({ kind: 'review', method: 'GET', url: `${urls.wb}/api/v1/feedbacks`, qs: { isAnswered: false, take, skip: 0, order: 'dateAsc' }, headers });
    if (cab.questions) reqs.push({ kind: 'question', method: 'GET', url: `${urls.wb}/api/v1/questions`, qs: { isAnswered: false, take, skip: 0, order: 'dateAsc' }, headers });
  } else if (cab.marketplace === 'ozon') {
    reqs.push({
      kind: 'review',
      method: 'POST',
      url: `${urls.ozon}/v1/review/list`,
      headers: { 'Client-Id': cab.clientId, 'Api-Key': cab.token },
      body: { status: 'UNPROCESSED', limit: Math.max(20, Math.min(100, take)), sort_dir: 'ASC' },
    });
  } else if (cab.marketplace === 'ym') {
    const headers = { 'Api-Key': cab.token };
    const lim = Math.min(50, take);
    reqs.push({ kind: 'review', method: 'POST', url: `${urls.ym}/v2/businesses/${cab.businessId}/goods-feedback`, qs: { limit: lim }, headers, body: { reactionStatus: 'NEED_REACTION' } });
    if (cab.questions) reqs.push({ kind: 'question', method: 'POST', url: `${urls.ym}/v1/businesses/${cab.businessId}/goods-questions`, qs: { limit: lim }, headers, body: { needAnswer: true, sort: 'CREATED_AT_ASC' } });
  }
  return reqs;
}

export function normalize(cab, kind, resp) {
  if (cab.marketplace === 'wb') {
    const list = (kind === 'review' ? resp?.data?.feedbacks : resp?.data?.questions) || [];
    return list.map((f) =>
      makeItem(cab, kind, {
        id: f.id,
        sku: f.productDetails?.nmId,
        product: f.productDetails?.productName,
        rating: kind === 'review' ? f.productValuation ?? null : null,
        text: f.text,
        pros: f.pros,
        cons: f.cons,
        author: f.userName,
        createdAt: f.createdDate,
        hasMedia: (f.photoLinks?.length || 0) > 0 || !!f.video,
      }),
    );
  }
  if (cab.marketplace === 'ozon') {
    return (resp?.reviews || []).map((r) =>
      makeItem(cab, 'review', { id: r.id, sku: r.sku, rating: r.rating ?? null, text: r.text, createdAt: r.published_at, hasMedia: (r.photos_amount || 0) + (r.videos_amount || 0) > 0 }),
    );
  }
  if (cab.marketplace === 'ym') {
    if (kind === 'review') {
      return (resp?.result?.feedbacks || []).map((f) =>
        makeItem(cab, 'review', {
          id: f.feedbackId,
          sku: f.identifiers?.offerId,
          rating: f.statistics?.rating ?? null,
          text: f.description?.comment,
          pros: f.description?.advantages,
          cons: f.description?.disadvantages,
          author: f.author,
          createdAt: f.createdAt,
          hasMedia: (f.media?.photos?.length || 0) + (f.media?.videos?.length || 0) > 0,
        }),
      );
    }
    return (resp?.result?.questions || [])
      .filter((q) => !q.author || q.author.type === 'USER')
      .map((q) => makeItem(cab, 'question', { id: q.questionIdentifiers?.id, sku: q.questionIdentifiers?.offerId, text: q.text, author: q.author?.name, createdAt: q.createdAt }));
  }
  return [];
}

/** Empty reviews (only stars) still deserve a short thank-you, but there is nothing to read. */
export const isEmptyReview = (it) => it.kind === 'review' && !it.text && !it.pros && !it.cons;

// ───────────────────────── answering ─────────────────────────

export function answerRequest(cab, urls, item, text) {
  if (cab.marketplace === 'wb') {
    const headers = { Authorization: cab.token };
    return item.kind === 'review'
      ? { method: 'POST', url: `${urls.wb}/api/v1/feedbacks/answer`, headers, body: { id: item.id, text } }
      : { method: 'PATCH', url: `${urls.wb}/api/v1/questions`, headers, body: { id: item.id, answer: { text }, state: 'wbRu' } };
  }
  if (cab.marketplace === 'ozon') {
    if (item.kind !== 'review') throw new Error('Ozon: ответы на вопросы не подключены');
    return {
      method: 'POST',
      url: `${urls.ozon}/v1/review/comment/create`,
      headers: { 'Client-Id': cab.clientId, 'Api-Key': cab.token },
      body: { review_id: item.id, text, mark_review_as_processed: true },
    };
  }
  const headers = { 'Api-Key': cab.token };
  return item.kind === 'review'
    ? { method: 'POST', url: `${urls.ym}/v2/businesses/${cab.businessId}/goods-feedback/comments/update`, headers, body: { feedbackId: Number(item.id), comment: { text } } }
    : {
        method: 'POST',
        url: `${urls.ym}/v1/businesses/${cab.businessId}/goods-questions/update`,
        headers,
        body: { operationType: 'CREATE', parentEntityId: { id: Number(item.id), type: 'QUESTION' }, text },
      };
}

/** Answer length limits we keep to (Market: up to 4096 for reviews, 5000 for questions; others are stricter in practice). */
export const MAX_ANSWER = 1000;

/** Text the marketplaces reject or punish: links, phone numbers, e-mails, messenger handles. */
export function forbiddenInAnswer(text) {
  const problems = [];
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(ru|com|рф|net|org)\b/i.test(text)) problems.push('ссылка');
  if (/(\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/.test(text)) problems.push('телефон');
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(text)) problems.push('e-mail');
  if (/(telegram|телеграм|whatsapp|ватсап|вотсап|t\.me)/i.test(text)) problems.push('мессенджер');
  if (text.length > MAX_ANSWER) problems.push(`длиннее ${MAX_ANSWER} символов`);
  return problems;
}

/** Retries the marketplace on 429 / 5xx; the n8n Code node passes its own http function in. */
export async function call(http, req, attempts = 3) {
  for (let i = 1; ; i++) {
    try {
      return await http({ method: req.method, url: req.url, qs: req.qs, headers: { 'Content-Type': 'application/json', ...req.headers }, body: req.body, json: true });
    } catch (e) {
      const status = e?.httpCode ?? e?.statusCode ?? e?.response?.status ?? e?.cause?.status;
      const retriable = Number(status) === 429 || Number(status) >= 500;
      if (!retriable || i >= attempts) {
        const msg = e?.description || e?.message || String(e);
        throw new Error(`${req.method} ${req.url.replace(/^https?:\/\/[^/]+/, '')}: ${status || ''} ${msg}`.trim());
      }
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
}
