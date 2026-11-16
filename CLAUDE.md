# marketplace-replies-n8n: working notes

Portfolio case 6 (wave 1, FL project «AI-система на n8n для Ozon, WB и Яндекс Маркета»). n8n workflows answer marketplace reviews and questions with Claude; managers approve the rest in Telegram. The repo stays PRIVATE until its publication day (at most one portfolio repo goes public per day).

## Commands
- `npm run build`: regenerates `workflows/*.json` from `workflows/src/**` + `lib/*.mjs`. Always rebuild after editing either; CI fails if they are out of date.
- `npm run check`: build check + `node --test test/*.test.mjs`.
- `test/integration/run.sh` runs only in CI: Docker n8n 2.47.7 + `test/integration/mock.mjs`. This box has no Docker.
- `scripts/n8n-screenshots.mjs` runs only in CI, after run.sh. Its PNGs come from the `n8n-run` artifact → docs/screenshots.

## Rules that matter (n8n 2.x)
- Code nodes: `this.helpers.httpRequest` works, `$helpers` does not (task runners). `$env` needs `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`.
- Inlined lib code goes BEFORE the node body (consts are not hoisted). build.mjs syntax-checks every node.
- `n8n execute` from the CLI next to a running server needs its own task broker port (`N8N_RUNNERS_BROKER_PORT`).
- Activating a workflow from the CLI: `n8n publish:workflow` (2.x), with fallback to `update:workflow --active`.
- Static data persists for CLI executions too (the second run in CI evaluates nothing).
- The approval workflow is stateless. Everything it needs is inside the Telegram message: the original text and draft between the markers, and the item reference in the last line «🔖 cabinet|kind|id|sku».

## API facts
- WB (verified 2026-11-16 in the dev.wildberries.ru spec): base feedbacks-api.wildberries.ru, header `Authorization: <token>`.
  - Lists: GET /api/v1/feedbacks and /api/v1/questions with isAnswered/take/skip/order.
  - Answers: POST /api/v1/feedbacks/answer {id,text}; PATCH /api/v1/questions {id, answer:{text}, state:"wbRu"}.
- Market (verified in yandex.ru/dev partner-api): Api-Key header.
  - Reviews: v2 goods-feedback (reactionStatus NEED_REACTION) + comments/update {feedbackId, comment:{text}}.
  - Questions: v1 goods-questions (needAnswer) + goods-questions/update {operationType CREATE, parentEntityId{id,type:QUESTION}, text}.
- Ozon: docs.ozon.ru was unreachable from here. Paths are taken from the open Go client diPhantxm/ozon-api-client: /v1/review/list {status UNPROCESSED, limit 20..100}, /v1/review/comment/create {review_id,text,mark_review_as_processed}, /v1/review/count.
  - Ozon questions are NOT implemented (unverified).
- Claude: raw HTTP, `anthropic-version: 2026-10-21` (no temperature), output_config {effort:low, format json_schema}, fallbacks "default" with the beta header.
