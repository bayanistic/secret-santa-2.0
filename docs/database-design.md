# Database design

The initial relational model contains 11 tables. UUIDs are used for internal identifiers; Telegram user IDs use BIGINT.

## Tables

1. `users`: Telegram identity and profile metadata.
2. `rooms`: room name, owner, join code, status, settings, timestamps.
3. `room_members`: room membership, display name, role, participation status.
4. `wish_items`: individual wish-list entries.
5. `room_exclusions`: excluded giver/recipient pairs identified by user IDs.
6. `draws`: draw history and processing status.
7. `draw_assignments`: giver-to-recipient assignments; private data.
8. `payments`: Telegram Stars orders and payment identifiers/status.
9. `processed_updates`: deduplication of incoming Telegram updates.
10. `room_events`: room audit events that do not disclose assignments.
11. `room_invites`: hashes of random invite tokens, expiry, creator, and revocation state.

## Important constraints

- Unique membership per room: `UNIQUE(room_id, user_id)`.
- Each giver and recipient appears at most once per draw.
- A user cannot be assigned to themselves.
- Exclusions are unique per room and user pair.
- Telegram payment charge identifiers are unique.
- Processed update identifiers are unique.
- Composite foreign keys should ensure that assignment participants, wish-list owners, and exclusion participants belong to the relevant room.

## State model

Room statuses: `waiting`, `started`, `finished`, `cancelled`.

Draw statuses: `processing`, `completed`, `failed`.

Completed draws are immutable. A subsequent game creates a new draw record.

## Security requirements

- Enable RLS on application tables.
- Do not grant clients direct access to the full assignment mapping.
- Do not expose payments or processed updates to clients.
- Backend functions must verify room membership and role for every operation.
- Organizers must not receive a query that returns all draw assignments.
- Store only a cryptographic hash of random invite tokens; apply expiry, revocation, and rate limiting.

This document describes the intended model. SQL migrations will define the authoritative schema and policies.
