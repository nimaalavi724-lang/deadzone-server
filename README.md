# DEAD ZONE - Multiplayer Server
Zero-dependency Node.js (>=18) authoritative WebSocket server (own RFC 6455 implementation, no npm install needed).
## Run locally
    node server.js        # PORT env var optional (default 3000)
    node test.js          # integration test with 4+ real WebSocket clients
## Host online (Render / Railway / Fly.io / any VPS)
1. Upload this folder to a Git repo or the host. Build: none. Start command: `node server.js`.
2. The host provides HTTPS; use the `wss://your-app.onrender.com` address in the client.
3. Open the server URL in a browser: it should print "DEAD ZONE server OK".
Env: see `.env.example` (PORT). Free hosts sleep when idle - the first connection may take ~30 s.
## Protocol summary
create / quick / join{code} / rejoin{room,tok} / ch / ready / map / start / leave / in{dx,dy,a,f,r,s,g,u}.
Server owns zombies, waves, damage, ammo, drops, revives and score; clients only send input.
