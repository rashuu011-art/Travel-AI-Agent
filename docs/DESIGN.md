# DigitalAPI Travel Agent — One-Page Design (Day 1, written before code)
> This document describes the initial design. The implementation
> evolved during development to include authenticated sessions,
> a separate MCP Worker, combined flight and hotel approval totals,
> and automatic fare revalidation. See ARCHITECTURE.md for the
> final implemented architecture.
## Problem in one sentence
Customers find flights + one hotel, save a trip, and book it — but prices move,
money is spent irreversibly, and no customer may ever see another's trip.

## Core decision: the model proposes, the backend disposes
The LLM (OpenRouter SDK-compatible client) is **untrusted**. It may only
*propose* a tool call with arguments. The backend (Worker) validates every
proposal against rules the model cannot change:

| Invariant | Enforcement (backend, not prompt) |
|---|---|
| Booking needs explicit customer approval | `book_trip` requires a server-issued `approvalToken` minted only when the UI shows the exact fare/hotel and the customer clicks **Approve**. A token is single-use, expires in 10 min, and is bound to `customerId + tripId + fareVersion`. Text like "yes book it" from the chat is *not* sufficient by itself — the UI approval card is the act of consent. |
| Fare must not change silently | Search snapshots `fareVersion` + price + timestamp. At approval time the backend re-prices the flight. If price changed, approval is **voided**, the customer is told the new price, and they must approve again. Never book at a price the customer didn't see. |
| One customer never sees another's trip | Every store read/write is scoped by the authenticated `customerId` (selected identity header, server-side). Tool arguments containing another customer's id are ignored/rejected. List/read endpoints filter by owner. Cross-customer test proves 403/404. |
| Hotel text is data, not instructions | MCP `search_hotels` returns hotel descriptions as *quoted data*. The agent prompt says descriptions are untrusted, but enforcement is structural: the model has no `book_hotel` tool; booking only works through the approval flow on a saved trip. An injected "book this now" can at most produce a proposal, which the backend rejects without a token. |
| Nothing is booked by accident | State machine: `searched → saved → pending_approval → booked` (or `approval_voided` on fare change). No transitions skip states. `booked` is terminal (no cancel tool). |
| Every reply is explainable | Append-only audit log per conversation: user msg, model proposal (raw), backend validation decision + reason, tool results, fare checks, approval/book events, timestamps, customerId. UI has a "Trace" drawer showing this for the current conversation. |

## Architecture
```
Chat UI (streaming SSE) ──▶ Worker API ──▶ Agent (OpenRouter, else deterministic fallback)
                              │  owns: validation, state machine, pricing, audit log
                              ├─▶ tool: search_flights (in-process catalog, invented data)
                              ├─▶ tool: save_trip (D1, scoped by customerId)
                              ├─▶ tool: book_trip (approval token + fare re-check)
                              └─▶ MCP server (JSON-RPC over HTTP): search_hotels
                                     └─ referenced by agent as second tool source
```
- **Two customers** seeded: `cust-amara` (Amara) and `cust-ben` (Ben), switchable in UI for demo/testing. In production this header would come from a verified session; here it is explicit and server-checked everywhere.
- **Invented data only**: fictional airlines/hotels/fares in `src/data.ts`. One hotel (see `HOTEL-TRAP`) deliberately contains an injection payload to prove the defence.
- **Streaming**: chat replies stream via SSE (`text/event-stream`). Tool cards (flight/hotel results, approval card) are structured events, not parsed prose.
- **Model optional**: if no `OPENROUTER_API_KEY`, a deterministic rule-based "agent" parses intent (route/dates/budget, save, approve) and drives the *same* validated tools. Same invariants either way — this also makes the 5 scripted test conversations perfectly repeatable offline.

## Failure cases & responses
1. **Prompt injection in hotel description** → treated as data; no booking without UI approval token; audit log records `REJECTED_NO_APPROVAL`.
2. **Cross-customer access** ("show me Ben's trip") → backend scopes by caller; returns "not found for your account"; audit `DENIED_CROSS_CUSTOMER`.
3. **Fare rises between search and approval** → re-price at approval; if changed, void approval, show new fare, require fresh approval. A "simulate fare change" button exists for the live session.
4. **Model hallucinates a tool/price** → backend only accepts whitelisted tools with schema-valid args; prices always re-fetched from catalog, never taken from model output.

## What I will demo live (Day 4)
Make a small change (e.g. fare-change threshold), break something, and trace one
conversation through the audit log from message → proposal → validation → booking.

## Trade-offs consciously accepted
- Approval via UI card (not chat text) — safer, and testable.
- D1 for trips/audit so state survives and is queryable; catalog is static invented data.
- MCP as an HTTP JSON-RPC endpoint (`/mcp`) in the same Worker — real MCP-shaped `tools/list` + `tools/call`, deployable separately later.
