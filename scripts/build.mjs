// Builds the n8n workflow JSON files (workflows/*.json) from the node code in workflows/src and the shared
// modules in lib/. A Code node can't import files, so each one gets the modules it needs inlined.
//   node scripts/build.mjs           — write workflows/*.json
//   node scripts/build.mjs --check   — fail if the committed JSON is out of date (CI)
import { readFileSync, writeFileSync } from 'node:fs';

const LIB_ORDER = ['config', 'marketplaces', 'ai', 'rules', 'telegram', 'digest'];
const DEPS = { marketplaces: [], config: [], ai: ['config', 'marketplaces'], rules: [], telegram: ['config'], digest: ['config', 'marketplaces'] };

function libSource(name) {
  return readFileSync(`lib/${name}.mjs`, 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export (async function|function|const|let)/gm, '$1')
    .trim();
}

function withLibs(file) {
  const src = readFileSync(`workflows/src/${file}`, 'utf8');
  const m = /^\/\/@lib (.+)$/m.exec(src);
  const want = new Set();
  const add = (n) => {
    if (!LIB_ORDER.includes(n)) throw new Error(`${file}: unknown lib ${n}`);
    DEPS[n].forEach(add);
    want.add(n);
  };
  (m ? m[1].trim().split(/\s+/) : []).forEach(add);
  const libs = LIB_ORDER.filter((n) => want.has(n))
    .map((n) => `// ── lib/${n}.mjs ──\n${libSource(n)}`)
    .join('\n\n');
  const body = src.replace(/^\/\/@lib .+\n/m, '');
  // Shared code first: its constants must be initialised before the node logic runs.
  const code = `// ─────────── shared code (lib/, inlined by scripts/build.mjs) ───────────\n${libs}\n\n// ─────────── this node ───────────\n${body.trim()}\n`;
  new Function(`return (async function () {\n${code}\n})`); // syntax check
  return code;
}

const code = (name, file, position, notes) => ({
  parameters: { jsCode: withLibs(file) },
  name,
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position,
  ...(notes ? { notes, notesInFlow: true } : {}),
});

const manual = (position) => ({ parameters: {}, name: 'Запустить вручную', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position });

const link = (...names) => {
  const c = {};
  for (let i = 0; i < names.length - 1; i++) {
    c[names[i]] = { main: [[{ node: names[i + 1], type: 'main', index: 0 }]] };
  }
  return c;
};

const settings = { executionOrder: 'v1', timezone: 'Europe/Moscow', saveManualExecutions: true, callerPolicy: 'workflowsFromSameOwner' };

const replies = {
  id: 'mpRepliesMain001',
  name: 'Отзывы и вопросы: ответы с ИИ',
  nodes: [
    { parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 30 }] } }, name: 'Каждые 30 минут', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [0, 0] },
    manual([0, 200]),
    code('Кабинеты', 'replies/1-cabinets.js', [240, 100], 'Аккаунты продавца из SELLER_CABINETS'),
    code('Новые отзывы и вопросы', 'replies/2-load.js', [480, 100], 'WB · Ozon · Маркет, без ответа'),
    code('Только новые', 'replies/3-fresh.js', [720, 100], 'Без повторов, не больше MAX_ITEMS_PER_RUN'),
    code('Черновик от Claude', 'replies/4-claude.js', [960, 100], 'Ответ + нужна ли проверка'),
    {
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
          conditions: [{ id: 'b7c1a2d4-0001-4c1e-9a52-3e3f1d1a0001', leftValue: '={{ $json.publish }}', rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }],
          combinator: 'and',
        },
        options: {},
      },
      name: 'Публиковать сразу?',
      type: 'n8n-nodes-base.if',
      typeVersion: 2.2,
      position: [1200, 100],
    },
    code('Опубликовать ответ', 'replies/5-publish.js', [1460, 0], 'Позитивные отзывы — сразу на маркетплейс'),
    code('На согласование в Telegram', 'replies/6-approval.js', [1460, 220], 'Кнопки: опубликовать / другой вариант / не отвечать'),
  ],
  connections: {
    ...link('Каждые 30 минут', 'Кабинеты'),
    ...link('Запустить вручную', 'Кабинеты'),
    ...link('Кабинеты', 'Новые отзывы и вопросы', 'Только новые', 'Черновик от Claude', 'Публиковать сразу?'),
    'Публиковать сразу?': {
      main: [[{ node: 'Опубликовать ответ', type: 'main', index: 0 }], [{ node: 'На согласование в Telegram', type: 'main', index: 0 }]],
    },
  },
  settings,
};

const approval = {
  id: 'mpRepliesApprove',
  name: 'Отзывы и вопросы: согласование в Telegram',
  nodes: [
    {
      parameters: { httpMethod: 'POST', path: 'marketplace-replies-tg', options: {} },
      name: 'Telegram',
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [0, 0],
      webhookId: '6f0c1d2e-6a3b-4f6e-9d1c-7e2b8a4c5d10',
    },
    code('Обработать нажатие', 'approval/1-handle.js', [260, 0], '✅ / 🔁 / 🗑 или свой текст в ответ'),
  ],
  connections: link('Telegram', 'Обработать нажатие'),
  settings,
};

const digest = {
  id: 'mpRepliesDigest1',
  name: 'Отзывы и вопросы: утренняя сводка',
  nodes: [
    { parameters: { rule: { interval: [{ field: 'cronExpression', expression: '0 9 * * *' }] } }, name: 'Каждый день в 9:00', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [0, 0] },
    manual([0, 200]),
    code('Сводка в Telegram', 'digest/1-digest.js', [260, 100], 'Сколько ждёт ответа в каждом кабинете'),
  ],
  connections: { ...link('Каждый день в 9:00', 'Сводка в Telegram'), ...link('Запустить вручную', 'Сводка в Telegram') },
  settings,
};

const setup = {
  id: 'mpRepliesSetupTg',
  name: 'Отзывы и вопросы: подключить Telegram (один раз)',
  nodes: [manual([0, 0]), code('Подключить вебхук', 'setup/1-webhook.js', [260, 0], 'setWebhook на согласование')],
  connections: link('Запустить вручную', 'Подключить вебхук'),
  settings,
};

const files = { 'workflows/1-replies.json': replies, 'workflows/2-approval.json': approval, 'workflows/3-digest.json': digest, 'workflows/0-setup-telegram.json': setup };
let stale = false;
for (const [path, wf] of Object.entries(files)) {
  const json = JSON.stringify({ ...wf, active: false, pinData: {}, tags: [] }, null, 2) + '\n';
  if (process.argv.includes('--check')) {
    let current = '';
    try {
      current = readFileSync(path, 'utf8');
    } catch {}
    if (current.replace(/\r\n/g, '\n') !== json) {
      console.error(`${path} is out of date: run npm run build`);
      stale = true;
    }
  } else {
    writeFileSync(path, json);
    console.log(path);
  }
}
if (stale) process.exit(1);
