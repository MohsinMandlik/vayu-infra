# SETUP_GUIDE.md — Local Setup Guide (Windows + Docker Desktop)

## Prerequisites
- **Node.js `>= 20`** (tested on `v22.21.1`)
- **Docker Desktop** running
- Zero paid accounts or cloud services required

## Quick Start

1. **Install sole npm dependency (`pg`):**
   ```powershell
   npm install
   ```
2. **Create `.env` from template (optional; defaults run `SIMULATION` mode):**
   ```powershell
   Copy-Item .env.example .env
   ```
3. **Start lightweight PostgreSQL (`256MB` cap, Redis stays disabled):**
   ```powershell
   docker compose up -d postgres
   ```
4. **Apply migrations and synthetic seed data:**
   ```powershell
   npm run db:migrate
   npm run db:seed
   node -e "const fs=require('fs');const {getPool,closePool}=require('./lib/db');(async()=>{await getPool().query(fs.readFileSync('db/seed_phase4.sql','utf8'));await getPool().query(fs.readFileSync('db/seed_phase7.sql','utf8'));await closePool();})();"
   ```
5. **Run the complete automated test suite:**
   ```powershell
   npm test
   ```
6. **Start the Platform & Performance Intelligence Dashboard:**
   ```powershell
   npm start
   # Open http://localhost:3000/
   ```
7. **Optional — start Voice Studio backend (port `3001`, blocked from paid APIs in `SIMULATION`):**
   ```powershell
   npm run start:voice
   ```

## Stopping Services
- Stop Node servers: `Ctrl+C`.
- Stop PostgreSQL container (preserves data volume): `docker compose down`.
- Optional Redis cache (disabled by default): `docker compose --profile cache up -d redis`.
