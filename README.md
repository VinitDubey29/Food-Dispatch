# Food Dispatch Backend

Node.js and Express backend for food ordering, rider dispatch and live tracking.

## Run

    npm install
    ENABLE_EVAL=true npm start

API docs are at `/docs`.

    npm test
    npm run simulate

## Settings

| Name | Use |
|---|---|
| ENABLE_EVAL | `true` enables `/api/eval/actors` |
| WEBHOOK_SECRET | payment webhook secret |
| JWT_SECRET | token signing secret |
| ADMIN_EMAIL, ADMIN_PASSWORD | admin login |
| ANTHROPIC_API_KEY | enables AI answers with tool calls |

## Flow

PLACED → (payment) → ACCEPTED → READY → PICKED_UP → DELIVERED

Customers can cancel while PLACED, restaurants until ACCEPTED, admin until READY.

## Live tracking

`GET /api/orders/:id/track` is an SSE stream. Send the token as a Bearer header or `?token=`. Events are `status` and `location`.

## Design

- Dispatch runs in a background worker that reads a queue of READY orders.
- Accepting an offer is one synchronous step in a single Node process, so two requests cannot both take an order. Pending offers count towards rider capacity.
- An accept after 30 seconds gets `410 OFFER_EXPIRED`.
- Rider locations are kept in memory in a grid, so a nearby search only checks close cells. Riders silent for 60 seconds are ignored.
- Without an AI key, or if the AI call fails, support replies from a fixed template using real order data.

## Limits and next steps

Data is in memory, so it resets on restart and the app must run as one instance. Next step is Postgres for orders and Redis for locations and the queue.
