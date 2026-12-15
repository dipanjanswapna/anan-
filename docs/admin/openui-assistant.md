# Admin UI assistant (OpenUI Gateway)

The Admin console has an Admin-only generative UI assistant at `/admin/assistant`. Model calls go through OpenUI Gateway (`https://api.thesys.dev/v1`). Gateway checks the model's OpenUI Lang against the component library and runs Autofix while the answer streams. Reliability Monitoring is automatic for Gateway requests; open <https://console.thesys.dev/reliability>.

The assistant has no tools and no live ANAN data access. It generates layout cards, dashboards, checklists and planning forms; any sample values must be labelled as examples.

## Files

- `apps/web/src/app/admin/(console)/assistant/page.tsx` — Admin console page; passes the server default model and optional local Gateway override to the client.
- `apps/web/src/components/admin-openui-assistant.tsx` — `AgentInterface` chat UI with `ModelSwitcher` in the thread header (and mobile header). Threads use OpenUI Cloud storage.
- `apps/web/src/app/api/admin/assistant/chat/route.ts` — server route. It checks the Admin session, validates the request, checks thread ownership, loads history from the OpenUI Cloud conversation, sends the new user turn with one OpenUI system prompt to Gateway, streams the Chat Completions SSE back, and saves the completed turn to the conversation.
- `apps/web/src/app/api/admin/assistant/frontend-token/route.ts` — mints a short-lived frontend token for the signed-in Admin so the browser can list, read, rename and delete only that Admin's threads.
- `apps/web/src/lib/openui-server.ts` — server-only `OpenUIClient` (`THESYS_API_KEY`, optional `OPENUI_APP_ID`, fixed app id `anan-admin-assistant` when unset).
- `apps/web/src/lib/openui-admin.ts` — shared Admin session check, rate limiter factory and provider error mapping.
- `apps/web/src/lib/openui-config.ts` — Gateway and Cloud URL defaults; `OPENUI_GATEWAY_URL` overrides both.
- `apps/web/src/lib/openui-models.ts` — model choices, `DEFAULT_OPENUI_MODEL` and the server-side allowlist.
- `apps/web/src/lib/openui-gateway.ts` — body validation (`parseLatestUserMessage`, `parseThreadId`), history trimming, and the local rate limiter, with unit tests.
- `apps/web/src/lib/openui-stream-adapter.ts` — wraps `openAIAdapter()` and turns Gateway error chunks into `RUN_ERROR`, so mid-stream errors show in the chat. Unit tests cover normal, error-only and mid-stream error streams.
- `apps/web/src/lib/openui.tsx`, `openui.spec.json`, `prompt-options.ts`, `openui-prompt.ts` — component library, generated spec, built-in chat prompt options and the cached cloud system prompt.
- `apps/web/src/components/workspace/workspace-shell.tsx` — Admin "Platform" nav item "UI assistant".
- `apps/web/.env.example` — `THESYS_API_KEY`, optional `OPENUI_MODEL`, `OPENUI_GATEWAY_URL`, `OPENUI_APP_ID`.

## Setup

1. Create a Thesys Console API key at <https://console.thesys.dev/keys>. Only you create the key; never commit it or send it in chat.
2. Set these on the web server runtime (not in browser code, and never with a `NEXT_PUBLIC_` prefix):
   - `THESYS_API_KEY` — required secret key (`sk-th-…`). Chat and thread storage return 503 until it is set.
   - `OPENUI_MODEL` — optional `{provider}/{model}` id. Empty uses `deepseek/deepseek-v4.1-flash-1214` (billed to Thesys Gateway credits; check Console pricing). The picker also offers free and paid allowlisted models. A custom env model becomes the default and is allowed; other unknown ids are refused with 400.
   - `OPENUI_GATEWAY_URL` — optional endpoint override. Empty uses `https://api.thesys.dev/v1` for Gateway and `https://api.thesys.dev` for OpenUI Cloud. When set, Cloud API calls use the same origin (the trailing `/v1` is removed).
   - `OPENUI_APP_ID` — optional fixed app id for threads and frontend tokens. Empty uses `anan-admin-assistant`. Never derive it from the API key.
3. Locally, put the values in `apps/web/.env.local`. In hosting, add them to the web app's environment secrets, then restart or redeploy the web app.
4. Sign in to the Admin console and open **Platform → UI assistant** (`/admin/assistant`).

## Model picker

- The thread header (and mobile header) has a model picker. Choices come from `openui-models.ts`; when `OPENUI_MODEL` is set to a custom id, that id is shown first.
- The browser sends the chosen id as `model` in the chat request. The route checks it against the server allowlist (built-in choices plus the server default) before calling Gateway; an invalid id gets 400 and never reaches Gateway.
- Changing the model keeps the current thread and its history. The selected model is not saved per thread, so a reload starts from the server default.

## Threads and history

- Threads are stored as OpenUI Cloud Gateway conversations. The browser's `useOpenuiCloudStorage` lists, creates, renames and deletes threads using a short-lived frontend token from `POST /api/admin/assistant/frontend-token`. The browser never holds `THESYS_API_KEY`.
- The chat route uses only the browser's **last** user message. Earlier browser messages are ignored; history is loaded from `openui.chat.conversations.items.list(threadId)` on every turn and trimmed on the server (`normalizeGatewayHistory`: user/assistant text only, at most 38 history turns, 8,000 chars per message and 60,000 total including the new message).
- Before reading history, the route gets the conversation by id and checks `userId` equals the signed-in Admin's Nest user id and, when present, `appId` equals the configured app id. Missing, other-user and other-app threads return 404.
- After the stream finishes with no error and non-empty assistant text, the route saves only the new turn (`user`, `assistant`) with `openui.chat.conversations.items.create(threadId, …)`. Cancelled, failed and mid-stream-error turns are not saved.
- If saving fails, the chat shows a save error telling the Admin to copy the answer before reloading.

## Mid-stream errors

- Gateway can send `data: {"error": …}` inside a 200 SSE stream after text has started. The route forwards that error chunk as-is and does not save the turn.
- The browser uses `openUIErrorAdapter()`, which strips the error chunk from the normal stream and yields `RUN_ERROR` with the provider's message, so `AgentInterface` shows the provider message in its error area (for example a plan or spend limit with reset time and Console link).
- An error in the first chunk still returns a real HTTP error with the provider's status and message as-is. Transport errors during the stream are also forwarded as an error chunk; network drops are not retried automatically.

## Security and limits

- Both API routes read the HttpOnly `anan_session` cookie and check it with the NestJS API `GET /auth/session`. Only `role: "ADMIN"` is allowed; sellers and customers get `403`, signed-out callers get `401`.
- Chat requests are limited to 20/minute per Admin in process memory; the token route has a separate 20/minute limiter. This is per web instance, not shared across replicas.
- Chat requests must be JSON, at most 256 KiB, with an array of 1–2,000 user/assistant messages. The last message must be from the user and contain text only (string or text parts), 1–8,000 characters. `system`, `developer`, `tool`, `image_url` and other roles or parts are refused.
- The server adds exactly one system prompt (the OpenUI cloud config block plus trusted app instructions). Browser input never becomes system prompt text.
- `threadId` must be 1–200 characters of `[A-Za-z0-9._:-]`. Gateway conversations are read and written only after the owner and app check.
- The frontend token route returns only `{ token, expires_at }` with `Cache-Control: private, no-store`. Frontend tokens reach only that Admin's threads.
- `THESYS_API_KEY` is read only in server files. Provider error messages are returned and shown as-is. Request message contents and keys are never logged; only a generic save-failure message is logged.

## Regenerate the library spec

Run this whenever `apps/web/src/lib/openui.tsx` changes, so the server prompt and browser renderer use the same library:

```bash
cd apps/web
npx @openuidev/cli@latest generate src/lib/openui.tsx --spec --out src/lib/openui.spec.json
```

## Reliability Monitoring

- Gateway requests (including Autofix corrections) appear in the Reliability dashboard automatically at <https://console.thesys.dev/reliability>. No browser SDK is needed for this path.
- DevTools (`@openuidev/devtools`) helps inspect broken renders during development. It loads from `cdn.jsdelivr.net` and must stay off in production unless enabled explicitly.
- Error messages from Gateway are shown in the chat as received. Do not rewrite them into guesses.

## Verification (2026-12-15)

Run in `apps/web`:

- `npx tsc --noEmit` — 0.
- `npx vitest run` — 41/41 tests pass across 5 files, including new gateway, model-allowlist and stream-adapter tests.
- `npx eslint` on the new and changed files — 0.
- `npx next build` — exit 0; `/admin/assistant`, `/api/admin/assistant/chat`, `/api/admin/assistant/frontend-token` built.

Local checks with production `next start`, a stub NestJS auth endpoint, a stub OpenAI-compatible Gateway and a stub OpenUI Cloud conversations API (not the live Thesys service):

- Frontend token route: no cookie 401, seller 403, Admin 200 with `{ token, expires_at }`; `app_id` sent as `anan-admin-assistant`. With `THESYS_API_KEY` empty, both the token route and the chat route returned 503 `not_configured`.
- Thread checks: missing/unknown thread 400/404, another Admin's thread 404; invalid model 400.
- Persistence: Admin created a browser-style thread via the stub; turn 1 sent `[system,user]` with no history and saved `[user,assistant]`; turn 2 loaded those 2 items and sent `[system,user,assistant,user]`; spoofed browser history was ignored; the second turn used the chosen model.
- Mid-stream error: stub sent a text chunk then an `error` chunk with code 429. The route forwarded the error chunk and `[DONE]`; the stub log showed no `items.create` for that turn. In the browser, the chat showed `Mid-stream limit reached. Resets at 00:00 UTC.` as-is.
- Early stream error: first-chunk error returned HTTP 429 with the provider message.
- Browser UI against a mocked Cloud conversation route: model picker opened with DeepSeek, Gemini, GPT and Claude choices; selecting `GPT-6.2 Sol` changed the trigger text and the Gateway request/card used `openai/gpt-6.2-sol`; the streamed `Card` rendered and the new thread appeared in the sidebar.

Not verified: a live request with a real `THESYS_API_KEY`, real Gateway/Autofix correction, Thesys Reliability dashboard data, real OpenUI Cloud thread persistence across a browser reload, hosted environment configuration, multi-replica rate limiting, and mobile layout in a real viewport (the hosted Playwright preview blocks `127.0.0.1`, and mixed-content rules block the local stub Cloud origin from the HTTPS preview host).
