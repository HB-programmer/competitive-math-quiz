# Competitive Math Quiz

A real-time, multiplayer math quiz where the first correct answer wins each round.

## Setup

1. Install dependencies:

```
npm install
```

2. Create your environment file:

```
cp .env.example .env
```

3. Run the database schema against your PostgreSQL database:

```
psql "$DATABASE_URL" -f schema.sql
```

4. Start the server:

```
npm run dev
```

Open `http://localhost:3333` in two browser tabs to test multiplayer behavior.

## How concurrency is handled

Winner selection uses an atomic SQL update:

```
UPDATE questions
SET winner_id = $1, status = 'closed', closed_at = NOW()
WHERE id = $2 AND status = 'active' AND winner_id IS NULL
```

Only the first correct answer can update the row. If the update affects exactly one row (`rowCount === 1`), that player won. Everyone else sees `rowCount === 0`, so they are told they were too slow.

## Corners cut (be honest)

- No authentication: username is trusted as-is. Production would use JWT.
- No Redis: single instance only. Production would add a Redis adapter for Socket.io to support horizontal scaling.
- No rate limiting: users can spam submissions. Production would use Redis INCR with TTL.
- Questions are pre-generated not AI generated. Production would use dynamic generation with difficulty tiers.
- No reconnection state: if user disconnects mid-round they lose context. Production would persist session.
- Frontend is vanilla JS single file. Production would use React with proper state management.

## Production scaling explanation

- Add Redis as Socket.io adapter for multi-instance broadcasting.
- Move winner claim to Redis SETNX for faster atomicity, async persist to PostgreSQL.
- Add Nginx load balancer with sticky sessions.
- Add connection pooling via PgBouncer.

## Deploy instructions for Railway

1. Push this repo to GitHub.
2. Create a Railway project.
3. Add a PostgreSQL service and copy its `DATABASE_URL`.
4. Add a Node.js service and set the `DATABASE_URL` env var.
5. Railway auto-detects and runs `npm start`.
