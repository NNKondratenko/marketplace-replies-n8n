// What goes out without a person: only clearly positive reviews. Everything else is approved in Telegram.

export function decide(cfg, item, draft) {
  if (!cfg.autoPublish) return { publish: false, why: 'автопубликация выключена' };
  if (item.kind === 'question') return { publish: false, why: 'вопрос — отвечает человек' };
  if (draft.needs_human) return { publish: false, why: draft.reason || 'ИИ просит проверить' };
  if (item.rating == null || item.rating < cfg.autoMinRating) return { publish: false, why: `оценка ${item.rating ?? '—'} ниже ${cfg.autoMinRating}` };
  if (draft.sentiment === 'negative') return { publish: false, why: 'в тексте недовольство' };
  if (item.cons && item.cons.length > 25 && !/^(нет|не обнаружено|нету|-|—|всё отлично)\.?$/i.test(item.cons.trim())) return { publish: false, why: 'есть недостатки — стоит ответить вручную' };
  return { publish: true, why: '' };
}

/** Remembers what was already handled so nothing is answered or sent for approval twice. */
export function seenStore(staticData, now = Date.now(), ttlDays = 45) {
  staticData.seen = staticData.seen || {};
  const ttl = ttlDays * 86400_000;
  for (const [k, t] of Object.entries(staticData.seen)) if (now - t > ttl) delete staticData.seen[k];
  return {
    has: (key) => key in staticData.seen,
    add: (key) => {
      staticData.seen[key] = now;
    },
  };
}
