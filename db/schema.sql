-- Setup products table
CREATE TABLE IF NOT EXISTS products (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(100) NOT NULL,
  price NUMERIC(10, 2) NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Index for category-filtered keyset pagination
CREATE INDEX IF NOT EXISTS idx_products_category_created_at_id 
ON products (category, created_at DESC, id DESC);

-- Index for global keyset pagination (no category filter)
CREATE INDEX IF NOT EXISTS idx_products_created_at_id 
ON products (created_at DESC, id DESC);
