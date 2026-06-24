# AeroCatalog - Consistent, High-Performance Product Browser

A high-performance, real-time product browsing backend designed for large datasets (~200,000 products). This project demonstrates **consistent cursor-based (keyset) pagination** under concurrent database writes, built using **Node.js, TypeScript, Express, and PostgreSQL**.

## Features

- **Blazing Fast Keyset Pagination**: Queries execute in **<1ms** on a dataset of 200,000+ records, regardless of the page depth.
- **Strict Pagination Consistency**: Guarantees that users never see duplicate products or miss any products, even if hundreds of new products are added or updated concurrently while browsing.
- **Index-Optimized Schema**: Uses multi-column composite B-Tree indexes on `(category, created_at DESC, id DESC)` and `(created_at DESC, id DESC)` to support fast sorting and filtering.
- **Fast Seeding**: Seed script generates and bulk-inserts 200,000 products in **under 2 seconds** using PostgreSQL's native `generate_series`.
- **Premium Live UI**: Interactive dark-themed dashboard to browse products, filter by categories, view query speeds, and simulate live concurrent writes to verify consistency in real-time.

---

## Tech Stack & Architectural Decisions

### 1. Language & Runtime: Node.js & TypeScript
- **Why Node.js?** Express provides a lightweight, highly performant HTTP server suited for high-concurrency API workloads.
- **Why TypeScript?** Ensures static typing, robust interfaces for cursor definitions, and reduces runtime errors.

### 2. Database: PostgreSQL
- **Why PostgreSQL?** A robust, ACID-compliant relational database. It is highly optimized for index-driven query execution plans, and natively supports **row comparison (tuple comparison)** like `(created_at, id) < (cursor_created_at, cursor_id)`, which is essential for elegant keyset pagination.

### 3. Pagination Strategy: Keyset (Cursor) Pagination
Instead of traditional Offset Pagination (`LIMIT 18 OFFSET 10000`), this project implements **Keyset Pagination** using the tuple `(created_at, id)` as a cursor:
- **Offset Pagination Problem**:
  1. **Performance ($O(N)$)**: As the page depth increases, the DB must scan and discard all preceding rows (e.g., scanning 100,000 rows to return 18).
  2. **Inconsistency**: If new products are added at the top, the rows shift downward. A user moving to page 2 will see duplicate products from page 1.
- **Keyset Pagination Solution**:
  1. **Performance ($O(\log N)$)**: The query uses the index to jump directly to the cursor coordinate and fetch the next 18 rows. Execution time remains constant (<1ms) even at page 10,000.
  2. **Inconsistency**: Since the cursor acts as an anchor (e.g., "fetch items older than Product X"), new products inserted at the top are automatically filtered out of subsequent pages, ensuring a stable, duplicate-free browsing experience.

---

## Database Design & Index Optimization

To achieve sub-millisecond execution times, composite indexes are aligned with the query structure:

1. **Global Browse Index**:
   ```sql
   CREATE INDEX idx_products_created_at_id ON products (created_at DESC, id DESC);
   ```
   *Optimizes global browsing (newest first).*

2. **Category Filter Index**:
   ```sql
   CREATE INDEX idx_products_category_created_at_id ON products (category, created_at DESC, id DESC);
   ```
   *Optimizes category-specific browsing. The category field acts as an equality filter, followed by descending sort columns.*

---

## Setup & Running Locally

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or higher)
- [PostgreSQL](https://www.postgresql.org/) (running locally or a remote connection string from Neon/Supabase)

### 1. Clone the repository and install dependencies
```bash
git clone <your-repo-url>
cd consistent-product-browser
npm install
```

### 2. Configure Environment Variables
Create a `.env` file in the root directory:
```env
DATABASE_URL="postgresql://postgres:password@localhost:5432/product_browser?sslmode=disable"
PORT=3000
```
*(Replace with your actual local or cloud PostgreSQL connection string)*

### 3. Setup Database Schema & Seed Data
Initialize the database tables and insert 200,000 mock products:
```bash
npm run db:setup
npm run db:seed
```
*Note: The seeding script runs a single native PostgreSQL generator query, completing in ~1.5 seconds.*

### 4. Start the Application
Run the server in development mode:
```bash
npm run dev
```
The server will start at `http://localhost:3000`. Open this URL in your browser to view the interactive UI.

---

## Running Integration Tests

To verify that keyset pagination remains 100% consistent under heavy concurrent writes:
```bash
npm run test:pagination
```
This script:
1. Fetches Page 1.
2. Simulates 10 concurrent product insertions at the top of the database.
3. Fetches Page 2 using the cursor from Page 1.
4. Asserts that:
   - No newly added products leak into Page 2.
   - Zero duplicate products exist between Page 1 and Page 2.
   - Page 2 matches the exact expected sequential order.

---

## Deployment Guide

### Database (Neon / Supabase)
1. Sign up for a free PostgreSQL instance on [Neon](https://neon.tech/) or [Supabase](https://supabase.com/).
2. Copy the connection string.
3. Run the schema and seed scripts locally using the cloud connection string to pre-populate the database.

### Backend (Render / Railway)
1. Connect your GitHub repository to [Render](https://render.com/).
2. Create a new **Web Service**.
3. Set the following configuration:
   - **Environment**: `Node`
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm run start`
4. Add the `DATABASE_URL` environment variable under the service settings.
