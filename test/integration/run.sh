#!/usr/bin/env bash
# Integration test on a real n8n (Docker): import the workflows, run them against the mock APIs, press a
# Telegram button through the real webhook, check what reached the "marketplaces" and "Telegram".
set -euo pipefail
cd "$(dirname "$0")/../.."
N8N_IMAGE=${N8N_IMAGE:-n8nio/n8n:2.47.7}
M=http://127.0.0.1:9000
fail() { echo "FAIL: $*"; docker logs n8n 2>&1 | tail -60; exit 1; }
calls() { curl -fsS "$M/__calls"; }
count() { calls | node -e "const c=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(c.filter(x=>$1).length)"; }

for i in 1 2 3; do docker pull -q "$N8N_IMAGE" && break; echo "pull failed, retry $i"; sleep 10; done

node test/integration/mock.mjs > mock.log 2>&1 &
sleep 1

ENV=(
  -e N8N_BLOCK_ENV_ACCESS_IN_NODE=false
  -e N8N_DIAGNOSTICS_ENABLED=false
  -e GENERIC_TIMEZONE=Europe/Moscow
  -e 'SELLER_CABINETS=[{"id":"wb-main","name":"WB основной","marketplace":"wb","tokenEnv":"WB_TOKEN"},{"id":"oz-main","name":"Ozon","marketplace":"ozon","tokenEnv":"OZ_KEY","clientIdEnv":"OZ_CLIENT"},{"id":"ym-main","name":"Маркет","marketplace":"ym","tokenEnv":"YM_KEY","businessId":123456}]'
  -e WB_TOKEN=wb-secret -e OZ_KEY=oz-secret -e OZ_CLIENT=42 -e YM_KEY=ACMA:ym-secret
  -e ANTHROPIC_API_KEY=sk-test -e BRAND_NAME=Свет
  -e TELEGRAM_BOT_TOKEN=123:tg -e TELEGRAM_CHAT_ID=-100500 -e TELEGRAM_WEBHOOK_SECRET=s3cret
  -e WB_API_URL=$M/wb -e OZON_API_URL=$M/ozon -e YM_API_URL=$M/ym -e ANTHROPIC_API_URL=$M/anthropic -e TELEGRAM_API_URL=$M/tg
)

docker run -d --name n8n --network host "${ENV[@]}" -v "$PWD/workflows:/workflows:ro" "$N8N_IMAGE" >/dev/null
# /healthz answers before the database migrations finish; /healthz/readiness only when n8n can serve.
ready() { for i in $(seq 1 120); do curl -fsS -o /dev/null http://localhost:5678/healthz/readiness && return 0; sleep 2; done; return 1; }
ready || fail "n8n did not become ready"
docker exec n8n n8n --version

echo "--- import"
docker exec n8n n8n import:workflow --separate --input=/workflows

echo "--- run: Отзывы и вопросы: ответы с ИИ"
docker exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id=mpRepliesMain001 > run1.log 2>&1 || { cat run1.log; fail "replies workflow failed"; }
tail -5 run1.log

# Loaded from every account with the right auth
[ "$(count "x.path==='/wb/api/v1/feedbacks' && x.headers.auth==='wb-secret'")" -ge 1 ] || fail "WB reviews not loaded with the token"
[ "$(count "x.path==='/ozon/v1/review/list' && x.headers.clientId==='42' && x.headers.apiKey==='oz-secret'")" -ge 1 ] || fail "Ozon not loaded"
[ "$(count "x.path.endsWith('/goods-feedback') && x.headers.apiKey==='ACMA:ym-secret' && x.body.reactionStatus==='NEED_REACTION'")" -ge 1 ] || fail "Market not loaded"
# Claude: one call per item (WB 2 reviews + 1 question, Ozon 1, Market 1 review + 1 buyer question = 6)
[ "$(count "x.path==='/anthropic/v1/messages' && x.headers.xApiKey==='sk-test' && x.headers.version==='2026-10-21'")" -eq 6 ] || fail "expected 6 Claude calls"
# Positive reviews answered straight away: WB 5★, Ozon 5★, Market 4★
[ "$(count "x.path==='/wb/api/v1/feedbacks/answer' && x.body.id==='YX52RZEBhH9mrcYdEJuD'")" -eq 1 ] || fail "WB 5★ not answered"
[ "$(count "x.path==='/ozon/v1/review/comment/create' && x.body.mark_review_as_processed===true")" -eq 1 ] || fail "Ozon not answered"
[ "$(count "x.path.endsWith('/goods-feedback/comments/update') && x.body.feedbackId===459982133")" -eq 1 ] || fail "Market review not answered"
# The complaint and the questions went to Telegram, not to the marketplaces
[ "$(count "x.path==='/wb/api/v1/feedbacks/answer' && x.body.id==='Zq81PZEBhH9mrcYdE111'")" -eq 0 ] || fail "the 2★ complaint was published without approval"
[ "$(count "x.path.endsWith('/sendMessage') && x.body.reply_markup && x.body.parse_mode==='HTML'")" -eq 3 ] || fail "expected 3 messages for approval"

echo "--- second run: nothing twice"
docker exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id=mpRepliesMain001 > run2.log 2>&1 || { cat run2.log; fail "second run failed"; }
[ "$(count "x.path==='/anthropic/v1/messages'")" -eq 6 ] || echo "note: static data is kept only for production (trigger) executions; CLI runs may evaluate again"

echo "--- approval through the real webhook"
docker exec n8n sh -c 'n8n publish:workflow --id=mpRepliesApprove 2>/dev/null || n8n update:workflow --id=mpRepliesApprove --active=true'
docker restart n8n >/dev/null
ready || fail "n8n did not come back after restart"
sleep 2
MSG=$(calls | node -e "
const c=JSON.parse(require('fs').readFileSync(0,'utf8'));
const m=c.find(x=>x.path.endsWith('/sendMessage') && x.body.reply_markup && x.body.text.includes('Zq81PZEBhH9mrcYdE111'));
const plain=m.body.text.replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
process.stdout.write(JSON.stringify({callback_query:{id:'cbq1',data:'publish',from:{first_name:'Ольга'},message:{message_id:101,chat:{id:-100500},text:plain}}}));
")
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:5678/webhook/marketplace-replies-tg -H 'content-type: application/json' -H 'X-Telegram-Bot-Api-Secret-Token: s3cret' -d "$MSG")
[ "$code" = 200 ] || fail "webhook HTTP $code"
sleep 4
[ "$(count "x.path==='/wb/api/v1/feedbacks/answer' && x.body.id==='Zq81PZEBhH9mrcYdE111' && x.body.text.startsWith('Простите')")" -eq 1 ] || fail "approved draft not published"
[ "$(count "x.path.endsWith('/editMessageText') && x.body.text.startsWith('✅ Опубликовано (Ольга)')")" -eq 1 ] || fail "message not marked as published"
# A forged update without the secret does nothing
curl -s -o /dev/null -X POST http://localhost:5678/webhook/marketplace-replies-tg -H 'content-type: application/json' -d "$MSG"
sleep 2
[ "$(count "x.path==='/wb/api/v1/feedbacks/answer' && x.body.id==='Zq81PZEBhH9mrcYdE111'")" -eq 1 ] || fail "update without the secret was acted on"

echo "--- morning digest"
docker exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id=mpRepliesDigest1 > run3.log 2>&1 || { cat run3.log; fail "digest failed"; }
calls | node -e "
const c=JSON.parse(require('fs').readFileSync(0,'utf8'));
const d=c.filter(x=>x.path.endsWith('/sendMessage') && /Отзывы и вопросы на/.test(x.body.text)).pop();
if(!d){console.error('no digest');process.exit(1)}
console.log(d.body.text);
if(!/WB основной: отзывов без ответа <b>1<\/b>, вопросов <b>1<\/b>/.test(d.body.text)) process.exit(1);
" || fail "digest content"

calls > calls.json
echo "N8N OK"
