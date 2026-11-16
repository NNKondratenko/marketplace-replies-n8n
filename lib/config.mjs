// Settings come from environment variables of the n8n instance (Settings are not stored in the workflows,
// so the same workflows serve any number of seller accounts). See .env.example.

export const DEFAULT_URLS = {
  wb: 'https://feedbacks-api.wildberries.ru',
  ozon: 'https://api-seller.ozon.ru',
  ym: 'https://api.partner.market.yandex.ru',
  anthropic: 'https://api.anthropic.com',
  telegram: 'https://api.telegram.org',
};

export const MARKETPLACE_NAMES = { wb: 'Wildberries', ozon: 'Ozon', ym: 'Яндекс Маркет' };

function bool(v, dflt) {
  if (v == null || v === '') return dflt;
  return /^(1|true|yes|да)$/i.test(String(v).trim());
}

/**
 * SELLER_CABINETS: JSON array, one entry per seller account:
 *   {"id":"wb-main","name":"WB · основной","marketplace":"wb","tokenEnv":"WB_TOKEN_MAIN"}
 *   {"id":"oz-main","name":"Ozon","marketplace":"ozon","tokenEnv":"OZON_KEY_MAIN","clientIdEnv":"OZON_CLIENT_MAIN"}
 *   {"id":"ym-main","name":"Маркет","marketplace":"ym","tokenEnv":"YM_KEY_MAIN","businessId":123456}
 * Secrets stay in their own variables; the list only names them.
 */
export function readConfig(env) {
  let cabinets;
  try {
    cabinets = JSON.parse(env.SELLER_CABINETS || '[]');
  } catch (e) {
    throw new Error('SELLER_CABINETS: не JSON — ' + e.message);
  }
  if (!Array.isArray(cabinets) || !cabinets.length) throw new Error('SELLER_CABINETS: укажите хотя бы один кабинет');
  const seen = new Set();
  const out = cabinets.map((c, i) => {
    const where = `SELLER_CABINETS[${i}]`;
    if (!c || typeof c !== 'object') throw new Error(`${where}: ожидается объект`);
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(c.id || '')) throw new Error(`${where}.id: латиница/цифры, до 20 символов`);
    if (seen.has(c.id)) throw new Error(`${where}.id «${c.id}» повторяется`);
    seen.add(c.id);
    if (!['wb', 'ozon', 'ym'].includes(c.marketplace)) throw new Error(`${where}.marketplace: wb, ozon или ym`);
    const token = env[c.tokenEnv || ''];
    if (!token) throw new Error(`${where}: нет токена в переменной ${c.tokenEnv || '(tokenEnv не задан)'}`);
    const cab = { id: c.id, name: c.name || c.id, marketplace: c.marketplace, token, questions: c.questions !== false };
    if (c.marketplace === 'ozon') {
      cab.clientId = env[c.clientIdEnv || ''];
      if (!cab.clientId) throw new Error(`${where}: нет Client-Id в переменной ${c.clientIdEnv || '(clientIdEnv не задан)'}`);
    }
    if (c.marketplace === 'ym') {
      cab.businessId = Number(c.businessId);
      if (!Number.isInteger(cab.businessId) || cab.businessId < 1) throw new Error(`${where}.businessId: число из кабинета Маркета`);
    }
    return cab;
  });
  return {
    cabinets: out,
    urls: {
      wb: env.WB_API_URL || DEFAULT_URLS.wb,
      ozon: env.OZON_API_URL || DEFAULT_URLS.ozon,
      ym: env.YM_API_URL || DEFAULT_URLS.ym,
      anthropic: env.ANTHROPIC_API_URL || DEFAULT_URLS.anthropic,
      telegram: env.TELEGRAM_API_URL || DEFAULT_URLS.telegram,
    },
    anthropicKey: env.ANTHROPIC_API_KEY || '',
    model: env.CLAUDE_MODEL || 'claude-opus-5-5',
    brand: env.BRAND_NAME || '',
    tone: env.BRAND_TONE || 'вежливо, тепло и по делу, без канцелярита',
    signature: env.REPLY_SIGNATURE || '',
    autoPublish: bool(env.AUTO_PUBLISH, true),
    autoMinRating: Number(env.AUTO_PUBLISH_MIN_RATING || 4),
    maxPerRun: Number(env.MAX_ITEMS_PER_RUN || 40),
    telegram: { token: env.TELEGRAM_BOT_TOKEN || '', chatId: env.TELEGRAM_CHAT_ID || '', secret: env.TELEGRAM_WEBHOOK_SECRET || '' },
  };
}

export function cabinetById(cfg, id) {
  return cfg.cabinets.find((c) => c.id === id) || null;
}
