import express, { Request, Response } from 'express';
import cors from 'cors';
import { pool, testConnection } from './db.js';

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// 1. Get distinct categories
app.get('/api/categories', async (req: Request, res: Response) => {
  try {
    // Uses the composite index idx_products_category_created_at_id (Index Only Scan)
    const result = await pool.query(
      'SELECT DISTINCT category FROM products ORDER BY category ASC'
    );
    const categories = result.rows.map((row) => row.category);
    res.json({ categories });
  } catch (error) {
    console.error('Error fetching categories:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

interface QueryCursor {
  created_at: string;
  id: number;
}

// 2. Get paginated products (newest first, optional category filter, keyset cursor pagination)
app.get('/api/products', async (req: Request, res: Response) => {
  try {
    const category = req.query.category as string | undefined;
    const limitInput = parseInt(req.query.limit as string, 10);
    const limit = isNaN(limitInput) ? 20 : Math.min(Math.max(limitInput, 1), 100);
    const cursorStr = req.query.cursor as string | undefined;

    let cursor: QueryCursor | null = null;
    if (cursorStr) {
      try {
        const decoded = Buffer.from(cursorStr, 'base64').toString('utf8');
        cursor = JSON.parse(decoded);
        if (!cursor || !cursor.created_at || typeof cursor.id !== 'number') {
          return res.status(400).json({ error: 'Invalid cursor data structure' });
        }
      } catch (err) {
        return res.status(400).json({ error: 'Invalid base64 cursor format' });
      }
    }

    const startTime = process.hrtime();

    let queryText = '';
    const queryParams: any[] = [];

    if (category) {
      queryText = `
        SELECT id, name, category, price, created_at, updated_at
        FROM products
        WHERE category = $1
      `;
      queryParams.push(category);

      if (cursor) {
        // Keyset comparison: (created_at, id) < (cursor_created_at, cursor_id)
        queryText += ` AND (created_at, id) < ($2::timestamp with time zone, $3::bigint)`;
        queryParams.push(cursor.created_at, cursor.id);
      }

      // Order by matching the composite index idx_products_category_created_at_id
      queryText += ` ORDER BY created_at DESC, id DESC LIMIT $${queryParams.length + 1}`;
      queryParams.push(limit + 1); // Fetch limit + 1 to determine if there is a next page
    } else {
      queryText = `
        SELECT id, name, category, price, created_at, updated_at
        FROM products
      `;

      if (cursor) {
        queryText += ` WHERE (created_at, id) < ($1::timestamp with time zone, $2::bigint)`;
        queryParams.push(cursor.created_at, cursor.id);
      }

      // Order by matching the index idx_products_created_at_id
      queryText += ` ORDER BY created_at DESC, id DESC LIMIT $${queryParams.length + 1}`;
      queryParams.push(limit + 1);
    }

    const result = await pool.query(queryText, queryParams);
    const rows = result.rows;

    const diff = process.hrtime(startTime);
    const executionTimeMs = (diff[0] * 1000 + diff[1] / 1000000).toFixed(2);

    const hasMore = rows.length > limit;
    // Keep only the limit items
    const products = hasMore ? rows.slice(0, limit) : rows;

    // Generate the next cursor
    let nextCursor: string | null = null;
    if (hasMore && products.length > 0) {
      const lastItem = products[products.length - 1];
      const nextCursorData: QueryCursor = {
        created_at: lastItem.created_at.toISOString(),
        id: Number(lastItem.id),
      };
      nextCursor = Buffer.from(JSON.stringify(nextCursorData)).toString('base64');
    }

    // Format output (convert numeric prices to numbers)
    const formattedProducts = products.map((row) => ({
      id: Number(row.id),
      name: row.name,
      category: row.category,
      price: parseFloat(row.price),
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    res.json({
      products: formattedProducts,
      next_cursor: nextCursor,
      has_more: hasMore,
      meta: {
        execution_time_ms: parseFloat(executionTimeMs),
        count: formattedProducts.length,
      },
    });
  } catch (error) {
    console.error('Error fetching products:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 3. Create a product (used for testing live additions/updates)
app.post('/api/products', async (req: Request, res: Response) => {
  try {
    const { name, category, price } = req.body;
    if (!name || !category || typeof price !== 'number') {
      return res.status(400).json({ error: 'Invalid input parameters' });
    }

    const result = await pool.query(
      'INSERT INTO products (name, category, price) VALUES ($1, $2, $3) RETURNING *',
      [name, category, price]
    );

    const row = result.rows[0];
    res.status(201).json({
      product: {
        id: Number(row.id),
        name: row.name,
        category: row.category,
        price: parseFloat(row.price),
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
    });
  } catch (error) {
    console.error('Error creating product:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 4. Batch create products (helper to simulate bulk new product arrivals)
app.post('/api/products/simulate', async (req: Request, res: Response) => {
  try {
    const count = parseInt(req.body.count as string, 10) || 50;
    const category = req.body.category as string || 'Electronics';

    console.log(`Simulating ${count} new products in category: ${category}`);

    // Insert multiple products using single batch query
    const insertQuery = `
      INSERT INTO products (name, category, price)
      SELECT 
        'New Product ' || i || ' (' || floor(random() * 1000) || ')',
        $1,
        (15.99 + (i * 1.5))::numeric(10, 2)
      FROM generate_series(1, $2) as i
      RETURNING *;
    `;

    const result = await pool.query(insertQuery, [category, count]);
    res.status(201).json({
      message: `Successfully simulated ${count} new products`,
      count: result.rowCount,
    });
  } catch (error) {
    console.error('Error simulating products:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Start the server
async function startServer() {
  await testConnection();
  app.listen(port, () => {
    console.log(`Server is running at http://localhost:${port}`);
  });
}

startServer();
