# Smart Warehouse Management System — Design Spec

**Date:** 2026-06-26
**Status:** Design Approved
**Stack:** Supabase (Database + Auth + Realtime + Edge Functions) + React (Vite)

---

## 1. Overview

A closed-loop smart warehouse management prototype covering **Inbound → Inventory → Outbound**, with real-time dashboard. Built on Supabase managed infrastructure with Edge Functions providing a layered REST API.

**Core scope (v1):**
- Inbound: order creation, receiving, inventory auto-update
- Inventory: stock query, transaction audit trail, manual adjustment
- Outbound: order lifecycle (draft → pick → ship), stock deduction with atomicity
- Dashboard: real-time stats cards + activity feed via Supabase Realtime

**Out of scope for v1:** Quality inspection, batch/lot tracking, stock transfer between warehouses, barcode/RFID scanning, advanced analytics/forecasting.

---

## 2. System Architecture

```
┌──────────────────────────────────────────────┐
│  Frontend (React + Vite)                     │
│  Dashboard │ Inbound │ Inventory │ Outbound  │
└──────────┬────────────────────────┬──────────┘
           │  REST API              │  Realtime (WebSocket)
           ▼                        ▼
┌──────────────────────────────────────────────┐
│  Supabase Edge Functions (Deno)              │
│  /api/inbound  /api/inventory                │
│  /api/outbound /api/dashboard                │
└──────────┬───────────────────────────────────┘
           │  SQL
           ▼
┌──────────────────────────────────────────────┐
│  Supabase Core                               │
│  PostgreSQL │ Auth (JWT) │ Realtime │ RLS    │
└──────────────────────────────────────────────┘
```

**Key design decisions:**
- Auth: Supabase Auth (email/password) → JWT → Edge Functions verify claims
- Realtime: Frontend subscribes to Postgres changes via Supabase channel for dashboard live updates
- Business logic: Edge Functions handle validation (stock availability, status transitions)
- RLS: Warehouse operators see only their warehouse data; admins see all
- Inventory mutations use DB functions for atomicity (receive/ship/adjust)

---

## 3. Database Schema

### 3.1 Master Data

**products** — Product/物料 catalog
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| sku | text UNIQUE | Stock keeping unit |
| name | text | Product name |
| description | text | Optional |
| category | text | Optional category |
| unit | text | e.g. pcs, kg, box |
| created_at | timestamptz | |

**warehouses** — Warehouse definitions
| Column | Type |
|--------|------|
| id | uuid PK |
| name | text |
| location | text (optional) |
| created_at | timestamptz |

**locations** — Storage locations within a warehouse
| Column | Type |
|--------|------|
| id | uuid PK |
| warehouse_id | uuid FK → warehouses |
| code | text (e.g. "A-01-03") |
| created_at | timestamptz |

### 3.2 Inbound Domain

**inbound_orders**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| order_no | text UNIQUE | Auto-generated (IN-YYYY-NNNN) |
| warehouse_id | uuid FK → warehouses | |
| status | text | draft → pending → receiving → completed |
| notes | text | Optional |
| created_by | uuid FK → auth.users | |
| created_at | timestamptz | |
| updated_at | timestamptz | |

**inbound_items**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| inbound_order_id | uuid FK → inbound_orders | CASCADE delete |
| product_id | uuid FK → products | |
| expected_qty | integer | |
| received_qty | integer | Default 0, updated on receive |
| location_id | uuid FK → locations | Where items are placed |

### 3.3 Inventory Domain

**inventory** — Current stock snapshot (one row per product+warehouse+location)
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| product_id | uuid FK → products | |
| warehouse_id | uuid FK → warehouses | |
| location_id | uuid FK → locations | |
| quantity | integer | ≥ 0 |
| updated_at | timestamptz | |

Unique constraint: `(product_id, warehouse_id, location_id)`

**inventory_transactions** — Audit trail for all stock movements
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| product_id | uuid FK → products | |
| warehouse_id | uuid FK → warehouses | |
| type | text | inbound / outbound / adjustment |
| quantity_change | integer | Positive = in, negative = out |
| reference_type | text | inbound_order / outbound_order / manual |
| reference_id | uuid | ID of the related order |
| created_at | timestamptz | |
| created_by | uuid FK → auth.users | |

### 3.4 Outbound Domain ⭐ Priority

**outbound_orders**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| order_no | text UNIQUE | Auto-generated (OUT-YYYY-NNNN) |
| warehouse_id | uuid FK → warehouses | |
| customer_name | text | |
| status | text | draft → pending → picking → shipped → completed; cancellable from draft/pending |
| notes | text | Optional |
| created_by | uuid FK → auth.users | |
| created_at | timestamptz | |
| updated_at | timestamptz | |

**outbound_items**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| outbound_order_id | uuid FK → outbound_orders | CASCADE delete |
| product_id | uuid FK → products | |
| requested_qty | integer | |
| picked_qty | integer | Default 0 |
| shipped_qty | integer | Default 0 |

### 3.5 Users & Access Control

**profiles** — Extends `auth.users` via trigger on signup
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| auth_user_id | uuid FK → auth.users UNIQUE | |
| role | text | admin / operator / viewer |
| warehouse_id | uuid FK → warehouses | NULL for admin (all access) |
| display_name | text | |

---

## 4. API Design

### 4.1 Conventions
- **Auth:** Bearer JWT in Authorization header
- **Response:** `{ data, error, pagination? }` — error is null on success
- **Validation:** Edge Function validates → 422 with field errors on failure
- **Atomic mutations:** Inventory changes use DB functions within transactions

### 4.2 /api/inbound — Inbound Order Management

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/inbound/orders` | List orders (paginated, filter: status, warehouse) |
| POST | `/api/inbound/orders` | Create draft order |
| GET | `/api/inbound/orders/:id` | Order detail + items |
| PUT | `/api/inbound/orders/:id` | Update order (draft only) |
| POST | `/api/inbound/orders/:id/receive` | Confirm receipt → creates inventory + transaction |

### 4.3 /api/inventory — Inventory Query & Adjust

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/inventory` | Query stock (filter: product, warehouse, location, low-stock) |
| GET | `/api/inventory/transactions` | Audit trail (paginated, filter: type/date/product) |
| POST | `/api/inventory/adjust` | Manual adjustment → creates transaction log |

### 4.4 /api/outbound — Outbound Order Management ⭐

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/outbound/orders` | List orders (paginated, filter: status, warehouse) |
| POST | `/api/outbound/orders` | Create draft → **validates stock availability** |
| GET | `/api/outbound/orders/:id` | Order detail + items |
| PUT | `/api/outbound/orders/:id` | Update order (draft only) |
| POST | `/api/outbound/orders/:id/pick` | Start picking → status: pending→picking |
| POST | `/api/outbound/orders/:id/ship` | Confirm ship → **deducts inventory atomically** |
| POST | `/api/outbound/orders/:id/cancel` | Cancel order (draft/pending only) |

### 4.5 /api/dashboard — Real-time Dashboard

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/dashboard/stats` | Aggregate: total SKUs, today inbound/outbound, pending orders, low stock count |
| GET | `/api/dashboard/activities` | Recent 20 inventory transactions |

---

## 5. Frontend Design

**Tech:** React + Vite, `@supabase/supabase-js` client, React Router v6, react-hot-toast

### 5.1 Layout Shell
- Left sidebar (180px): nav links with active highlight, warehouse context indicator
- Top bar: warehouse selector dropdown + user display name
- Content area: React Router `<Outlet />`

### 5.2 Pages

**Dashboard (`/`)**
- 4 stat cards: Total SKUs, Inbound Today, Outbound Today, Low Stock Alerts
- Activity feed: latest 20 transactions, auto-updating via Supabase Realtime subscription
- Quick-action buttons: "New Outbound", "New Inbound"

**Outbound Orders (`/outbound`) — Priority**
- Table with columns: Order No, Customer, Items count, Status badge, Created date, Action button
- Status filter dropdown + search by order number
- "New Outbound" button → form modal with product lines and quantity validation
- Action button adapts to status: "→ Pick" for pending, "→ Ship" for picking
- Status badges color-coded: yellow=pending, blue=picking, green=shipped, gray=completed

**Inbound Orders (`/inbound`)**
- Same table pattern as Outbound
- Status: draft → pending → receiving → completed
- "Receive" action → confirm received quantities → triggers inventory update

**Inventory Browser (`/inventory`)**
- Searchable, filterable table: SKU, Product Name, Location, Quantity, Status
- "Low stock only" checkbox filter
- Low-stock rows highlighted in red
- Click row → transaction history for that product

### 5.3 Realtime Integration
- Dashboard page subscribes to `inventory_transactions` channel on mount
- New transactions appear at top of activity feed without page refresh
- Stat card numbers update on relevant DB changes
- Connection status indicator in top bar (connected / reconnecting / disconnected)

---

## 6. Error Handling

| Layer | Strategy |
|-------|----------|
| **Frontend API** | Unified interceptor → toast notifications; form-level inline errors |
| **Frontend Realtime** | Connection status indicator + automatic reconnection |
| **Edge Functions** | 422 (validation), 409 (business conflict, e.g. insufficient stock), 404, 403; 500 with request_id |
| **Database** | RLS violations → 401/403 (Supabase auto); constraint violations → 409; transaction failures → rollback + 409 |
| **Logging** | All Edge Function errors logged to Supabase logs for debugging |

---

## 7. Testing Strategy

| Layer | Tool | Scope |
|-------|------|-------|
| DB Functions | `pgTAP` via Supabase CLI | Atomic stock deduction, transaction rollback, constraint enforcement |
| Edge Functions | Deno `std/testing` | Input validation, status machine transitions, auth/permission boundaries |
| Frontend | Vitest + React Testing Library | Component rendering, form validation, status-based button availability |
| E2E | Playwright (future) | Full outbound flow: create → pick → ship → verify inventory + transaction log |

---

## 8. Implementation Order

1. **Database** — Schema migration + seed data + DB functions for inventory mutations
2. **Edge Functions** — Outbound first, then Inbound, Inventory, Dashboard
3. **Frontend** — Layout shell → Dashboard → Outbound → Inbound → Inventory
4. **Integration** — Wire up Realtime, end-to-end smoke test of the closed loop

---

## 9. Future Extensions (Out of v1 Scope)

- Quality inspection workflow
- Batch/lot number + expiry date tracking
- Inter-warehouse transfers
- Barcode/RFID scanning integration
- Low-stock rule engine with automatic purchase suggestions
- Role-based dashboard customization
- CSV import/export for master data
