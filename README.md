# Argo-Bot Beta Hub

Small server for the Argo-Bot friends beta. It holds the shared OpenAI key and the Twitch app Client Secret in environment variables; no secrets live in this repository.

- `POST /api/ai/chat` - shared AI proxy for AI Pet
- `POST /api/twitch/start`, `GET /twitch/callback`, `POST /api/twitch/refresh` - Twitch login proxy
- `GET /` - download / help page
- `GET /health` - configuration check

Environment variables: `HUB_BASE_URL`, `BETA_SHARED_KEY`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `DOWNLOAD_URL`, `AI_MAX_PER_MINUTE`.
