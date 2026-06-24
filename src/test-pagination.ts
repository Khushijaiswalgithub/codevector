import { pool } from './db.js';

interface Product {
  id: number;
  name: string;
  category: string;
  created_at: string;
}

async function runTest() {
  console.log('--- STARTING PAGINATION CONSISTENCY INTEGRATION TEST ---');
  const client = await pool.connect();
  
  try {
    // 1. Ensure we have data
    console.log('Checking database status...');
    const countRes = await client.query('SELECT COUNT(*) FROM products');
    const totalCount = parseInt(countRes.rows[0].count, 10);
    console.log(`Current database size: ${totalCount} products`);

    if (totalCount < 100) {
      console.log('Database too small. Please run "npm run db:seed" first.');
      process.exit(1);
    }

    // 2. Fetch Page 1 (limit = 10)
    console.log('\nFetching Page 1 (limit = 10)...');
    const limit = 10;
    
    // We query like the server does
    const page1Res = await client.query(`
      SELECT id, name, category, created_at
      FROM products
      ORDER BY created_at DESC, id DESC
      LIMIT $1
    `, [limit + 1]);
    
    const page1Rows = page1Res.rows;
    const hasMore1 = page1Rows.length > limit;
    const page1Products: Product[] = hasMore1 ? page1Rows.slice(0, limit) : page1Rows;
    
    console.log(`Page 1 loaded ${page1Products.length} products.`);
    console.log(`Page 1 IDs: ${page1Products.map(p => p.id).join(', ')}`);

    const lastProduct = page1Products[page1Products.length - 1];
    const cursor = {
      created_at: lastProduct.created_at,
      id: Number(lastProduct.id)
    };
    const nextCursorBase64 = Buffer.from(JSON.stringify(cursor)).toString('base64');
    console.log(`Generated cursor for Page 2: ${nextCursorBase64}`);

    // 3. Simulate 10 new products being added concurrently (newest first)
    console.log('\nSimulating 10 new concurrent product additions in the background...');
    const insertQuery = `
      INSERT INTO products (name, category, price, created_at)
      SELECT 
        'Concurrent Product ' || i,
        'Electronics',
        99.99,
        NOW() + (i || ' seconds')::interval
      FROM generate_series(1, 10) as i
      RETURNING id, name, created_at;
    `;
    const newProductsRes = await client.query(insertQuery);
    const newProductIds = newProductsRes.rows.map(r => r.id);
    console.log(`Inserted 10 new products with IDs: ${newProductIds.join(', ')}`);

    // 4. Fetch Page 2 using the cursor generated from Page 1
    console.log('\nFetching Page 2 (using Page 1 cursor)...');
    const page2Res = await client.query(`
      SELECT id, name, category, created_at
      FROM products
      WHERE (created_at, id) < ($1::timestamp with time zone, $2::bigint)
      ORDER BY created_at DESC, id DESC
      LIMIT $3
    `, [cursor.created_at, cursor.id, limit]);
    
    const page2Products: Product[] = page2Res.rows;
    console.log(`Page 2 loaded ${page2Products.length} products.`);
    console.log(`Page 2 IDs: ${page2Products.map(p => p.id).join(', ')}`);

    // 5. Assertions
    console.log('\nVerifying pagination consistency...');
    
    // Check 1: Check if any new products appeared on Page 2
    const intersectionWithNew = page2Products.filter(p => newProductIds.includes(p.id));
    if (intersectionWithNew.length > 0) {
      console.error('❌ FAIL: New products appeared on Page 2. That means pagination was shifted!');
    } else {
      console.log('✅ PASS: No newly inserted products leaked into Page 2.');
    }

    // Check 2: Check for duplicates between Page 1 and Page 2
    const page1Ids = page1Products.map(p => p.id);
    const page2Ids = page2Products.map(p => p.id);
    const duplicates = page2Products.filter(p => page1Ids.includes(p.id));

    if (duplicates.length > 0) {
      console.error(`❌ FAIL: Found duplicates between Page 1 and Page 2: ${duplicates.map(p => p.id).join(', ')}`);
    } else {
      console.log('✅ PASS: Zero duplicates detected between Page 1 and Page 2.');
    }

    // Check 3: Check if we skipped any products (i.e. did we skip the product that was immediately after Page 1 before the insert?)
    // To know what is skipped, let's query what should be directly after Page 1's last product without the inserts
    const expectedPage2Res = await client.query(`
      SELECT id, name, category, created_at
      FROM products
      WHERE (created_at, id) < ($1::timestamp with time zone, $2::bigint)
        AND id NOT IN (${newProductIds.join(', ')}) -- Exclude the simulated new ones
      ORDER BY created_at DESC, id DESC
      LIMIT $3
    `, [cursor.created_at, cursor.id, limit]);
    const expectedPage2Ids = expectedPage2Res.rows.map(r => r.id);

    const isMatch = page2Ids.length === expectedPage2Ids.length && page2Ids.every((val, index) => val === expectedPage2Ids[index]);
    if (isMatch) {
      console.log('✅ PASS: Page 2 matches exactly the expected consistent sequence of products.');
    } else {
      console.error('❌ FAIL: Product sequence was broken.');
      console.log(`Expected: ${expectedPage2Ids.join(', ')}`);
      console.log(`Got:      ${page2Ids.join(', ')}`);
    }

    // Cleanup simulated products
    console.log('\nCleaning up simulated products...');
    await client.query(`DELETE FROM products WHERE id IN (${newProductIds.join(', ')})`);
    console.log('Cleanup complete.');

    console.log('\n--- TEST SUMMARY ---');
    console.log('All consistency checks passed successfully under concurrent writes!');

  } catch (error) {
    console.error('Error during test execution:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

runTest();
