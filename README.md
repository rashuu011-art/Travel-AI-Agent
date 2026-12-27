# Travel AI Agent

A fictional travel-booking assistant built for the DigitalAPI assignment. It searches flights and one hotel, saves a trip, displays the exact combined price for one hotel night, and confirms a **demo booking only** after explicit customer approval. There are no real bookings or payments.

## Technology stack

- HTML, CSS and JavaScript: responsive interface, accessible controls, Fetch API and SSE.
- Node.js 22.19+ and npm: developer tooling and automated tests.
- TypeScript, Cloudflare Workers and D1: API, authenticated customer sessions, persisted trips/fares and audit events.
- OpenRouter Agent SDK and Zod: model orchestration, typed tool arguments and server-validated actions.
- A separate read-only hotel MCP Worker: stateless JSON-RPC over an internal Worker service binding. The MCP interface is a small implementation, not the official MCP SDK.
- Four API test scripts and a mocked SDK streaming test.

## Run locally (Windows / VS Code)

1. Open the folder containing `package.json`.
2. `npm install`
3. If `.dev.vars` does not exist, copy `.dev.vars.example` to `.dev.vars`. Set two different private demo passwords (each at least 12 characters). Add your own OpenRouter key and select a model. Never commit the populated file.
4. `npm run dev` starts the primary Worker and separate hotel MCP Worker together. Open the URL shown by Wrangler (usually http://127.0.0.1:8787).
5. Visit `/api/health` to check configuration. Search London to Paris and sign in as one of the fictional customers. If the SDK is configured, look for MODEL_TOOL_CALL in the Activity log. Health configuration alone does not prove provider connectivity.

The example defaults to automatic fare demo mode. For repeatable rule-only API tests use `AUTO_FARE_DEMO=off` and `DEMO_RULES_ONLY=on` in .dev.vars and restart. Leave the key private; this flag disables model calls without deleting credentials. Restore `DEMO_RULES_ONLY=off` after testing.

## Tests

With the local server running, use a second terminal:

```powershell
npm test
npm run test:fare-review
npm run test:final
npm run typecheck
npm run test:sdk
```

The first three run against the configured local server; the SDK test bundles the actual application and mocks the provider in a disposable SQLite compatibility harness, so it does not consume API credits. They create only fictional trips. Expected counts: 28, 15, 9, and 3 SDK checks; the typecheck should exit successfully.

For automatic fare tests, use **a fresh isolated database** (not the normal demo database). Stop the regular server, set `AUTO_FARE_DEMO=on`, keep `DEMO_RULES_ONLY=on`, and start:

```powershell
npm run dev -- --persist-to .wrangler/auto-test-fresh
```

Run `npm run test:auto-fare` in a second terminal (13 checks); that script expects the first automatic change per flight. Use a new persistence directory each run. Stop the isolated server; restore normal settings and restart with `npm run dev`.

## Demonstration

See [five repeatable test conversations](docs/TEST-CONVERSATIONS.md). To enable the ordinary AI demo, set `AUTO_FARE_DEMO=on`, `DEMO_RULES_ONLY=off` and restart. For a clean demo after prior simulations, stop the server and reset only the automatic flags:

```powershell
npx wrangler d1 execute travel-agent-db --local --command "UPDATE demo_fares SET auto_applied=0;"
```

Prices are persisted. The flag reset does not restore original prices. Existing trips and logs are not deleted. Each flight changes only once until reset. Customers do not need to use the manual simulator.

## Architecture and limitations

- `src/index.ts`: owns all rules, uses the authenticated session, scopes data by customer, validates model tool proposals, generates expiring single-use tokens, verifies current fare and combined approval amount atomically at booking, and stores audit events.
- `src/hotel-mcp.ts`: separate read-only MCP Worker. The primary Worker initializes the protocol, lists tools and calls hotel search over a service binding.
- `src/data.ts`: invented catalogue. Flight prices and versions are persisted in D1; hotel walk-up price is fixed for a one-night demo.
- General informational model replies stream SDK text deltas directly. Transactional replies are authoritative backend messages and tool events, not uncontrolled model text.
- The model can request a booking review, but cannot consent or consume the approval token. All approval happens in the UI.
- Demo accounts use environment passwords and hashed session tokens, not a production identity provider. Simulator is a demo tool. No external inventory, payment, or real reservations.
- Existing pre-upgrade pending bookings may require a new full-price review. The migration adds an approval total column without deleting old records.
- This is a local prototype, not a deployed production service. The original design notes are historical; see [current architecture](docs/ARCHITECTURE.md) and [verification notes](docs/REVIEW-NOTES.md).

## GitHub hygiene

Commit source, configuration examples, lockfile, docs and tests. Do not commit `.dev.vars`, actual credentials, `node_modules`, local D1 storage or backup files. Make genuine small PRs for review; don't fabricate a past commit/PR timeline.
