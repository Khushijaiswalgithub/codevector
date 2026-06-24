import { pool } from '../src/db.js';

async function seedDatabase() {
  console.log('Starting database seeding...');
  const startTime = Date.now();

  try {
    console.log('Clearing existing products...');
    await pool.query('TRUNCATE TABLE products RESTART IDENTITY CASCADE');

    console.log('Seeding 200,000 products (this will take ~1-2 seconds)...');
    
    // We run a single query using generate_series to generate the products.
    // Each product will have:
    // - Unique name: Product 1, Product 2, ...
    // - Distributed categories: Electronics, Clothing, Home, Books, Sports, Beauty
    // - Varying prices
    // - Sequentially decreasing created_at timestamps (i = 1 is newest, i = 200000 is oldest)
    const seedQuery = `
      INSERT INTO products (name, category, price, created_at, updated_at)
      SELECT
        'Product ' || i,
        (ARRAY['Electronics', 'Clothing', 'Home', 'Books', 'Sports', 'Beauty'])[1 + mod(i, 6)],
        (10.00 + (i % 1000) * 0.15)::numeric(10,2),
        NOW() - (i || ' seconds')::interval,
        NOW() - (i || ' seconds')::interval
      FROM generate_series(1, 200000) as i;
    `;

    await pool.query(seedQuery);
    
    const countRes = await pool.query('SELECT COUNT(*) FROM products');
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    
    console.log(`Successfully seeded ${countRes.rows[0].count} products in ${duration} seconds.`);
  } catch (error) {
    console.error('Error seeding database:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

seedDatabase();
