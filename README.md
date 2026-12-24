# Khodny Maak (خدني معاك)

Monorepo for the Khodny Maak platform: an Arabic-first admin dashboard and a Node.js backend.

| Folder | What | Status |
|---|---|---|
| [dashboard/](dashboard/README.md) | React admin console, runs on interconnected mock data (no backend needed) | Working |
| [backend/](backend/README.md) | Express + MySQL + Prisma modular monolith | Phase 01 foundation (health, readiness, OpenAPI); no business modules yet |
| [docs/](docs/) | Shared and dashboard documentation | `docs/architecture/` is the backend and shared set |
| `references/` | Confidential client material (SRS, ERD, Figma exports) | Git-ignored; never served, bundled or committed |

## Quick start (Windows PowerShell)
```powershell
# Dashboard (mock mode)
Set-Location dashboard; npm ci; npm run dev          # http://localhost:5173

# Backend
Set-Location ..\backend; npm ci
Copy-Item .env.example .env                          # then fill in your local MySQL credentials
npm run dev                                          # http://localhost:4000/api/v1/health
```
Full setup including Laragon MySQL: [docs/architecture/LOCAL_DEVELOPMENT.md](docs/architecture/LOCAL_DEVELOPMENT.md).

## Documentation map
- [Architecture](docs/architecture/ARCHITECTURE.md) · [Business rules (canonical)](docs/architecture/BUSINESS_RULES.md) · [Open decisions](docs/architecture/OPEN_DECISIONS.md)
- [ERD V3 review](docs/architecture/ERD_V3_REVIEW.md) · [ERD V3 delta (DBML)](docs/architecture/ERD_V3_DELTA.dbml)
- [Roadmap](docs/architecture/ROADMAP.md) · [Production checklist](docs/architecture/PRODUCTION_CHECKLIST.md)
- Dashboard docs (historical SRS basis): `docs/PROJECT_ANALYSIS.md`, `docs/BUSINESS_DECISIONS.md`, `docs/FRONTEND_ARCHITECTURE.md`, `docs/ADMIN_MODULES.md`, `docs/DESIGN_SYSTEM.md`, `docs/QA_CHECKLIST.md`, `docs/REQUIREMENTS_TRACEABILITY.md`

Where the approved backend rules differ from the dashboard's older mock rules (for example commissions, delivery verification), `docs/architecture/BUSINESS_RULES.md` wins.
