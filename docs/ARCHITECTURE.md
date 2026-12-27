# Current architecture (implementation review)

This is a retrospective description of the implemented system, not a claim that it was written before coding. The candidate's original Day 1 design should be retained separately and discussed honestly.

```mermaid
flowchart TD
 UI[Responsive chat UI] -->|JSON / SSE| API[Travel Worker]
 API --> AUTH[Session and owner checks]
 AUTH --> AGENT[OpenRouter Agent SDK / rule fallback]
 AGENT --> RULES[Validated domain actions]
 RULES --> D1[(D1 fares trips sessions audit)]
 RULES -->|MCP initialize + tools/list + tools/call| MCP[Separate hotel MCP Worker]
 MCP --> CAT[Invented hotel data]
 UI -->|Explicit approval token| RULES
```

## Decisions and invariants

- The model is a proposer. Zod checks shape; backend checks intent, lookup and ownership.
- The customer identity comes from the signed-in session (hashed random token persisted in D1), not the UI's claimed ID.
- Saving does not book. Review issues a short-lived token tied to the trip, its price/version and combined one-night amount. Booking verifies owner, pending status, token, expiry and current price/total in a conditional database update.
- A fare change invalidates the old token. The customer clicks Review updated fare, validates the current quote/version, and receives a new token for the same trip. Another price change sends a fresh warning. No search or duplicate trip is required.
- The MCP server is a separate Worker. It provides a single read-only tool, hotel search; suspicious partner data is never trusted as an instruction.
- General informational replies use the SDK text stream; backend owns all transaction confirmations. Structured UI events carry cards separately from chat text.
- Audit entries are scoped by customer and conversation, including message, tool proposal/results, denials, final reply and booking events. Login passwords and approval-token values are not logged by system actions.
- An offline deterministic fallback makes tests repeatable and preserves safety when the provider is unavailable.

Trade-offs: invented prices and one hotel night; no live inventory or payments; example credentials and manual simulator for a local demo, not production infrastructure; a minimal stateless MCP implementation supports the relevant protocol methods rather than all optional MCP capabilities.
