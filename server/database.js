const { Pool } = require('pg');
const fs = require('node:fs');
const path = require('node:path');
const { BUSINESS_TIME_ZONE } = require('./services/sales');
const { databaseQueryTimeout, requiredDbEnv } = require('./config');

function createDatabase() {
    const missingDbEnv = requiredDbEnv.filter((key) => !process.env[key]);

    if (missingDbEnv.length > 0) {
        console.error(
            `Missing database environment variables: ${missingDbEnv.join(', ')}. ` +
            'Configure them in your local .env file or Render environment settings.'
        );
    }

    // Create pool
    const databaseHost = (process.env.PSQL_HOST || '').toLowerCase();
    const isLocalDatabase = ['localhost', '127.0.0.1', '::1'].includes(databaseHost);
    const sslSetting = process.env.PSQL_SSL === 'false'
        ? false
        : process.env.PSQL_SSL === 'true' || !isLocalDatabase
            ? { rejectUnauthorized: false }
            : false;

    const pool = new Pool({
        user: process.env.PSQL_USER,
        host: process.env.PSQL_HOST,
        database: process.env.PSQL_DATABASE,
        password: process.env.PSQL_PASSWORD,
        port: process.env.PSQL_PORT,
        ssl: sslSetting,
        connectionTimeoutMillis: 5000,
        query_timeout: 5000
    });

    pool.on('error', (err) => {
        console.error('Unexpected database pool error:', err);
    });

    return { pool, missingDbEnv };
}

function initializeDatabase(pool) {
    const orderSchemaReady = pool.query({
        text: `
            ALTER TABLE orders
                ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'pending';
            ALTER TABLE orders
                ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'Cashier';
            ALTER TABLE orders
                ADD COLUMN IF NOT EXISTS customer_name VARCHAR(80);
            CREATE INDEX IF NOT EXISTS orders_status_timestamp_idx
                ON orders (status, order_timestamp);
            CREATE INDEX IF NOT EXISTS order_item_order_id_idx
                ON order_item (order_id);
            ALTER TABLE order_item
                ADD COLUMN IF NOT EXISTS customizations JSONB;
            UPDATE orders
            SET status = 'completed'
            WHERE status = 'pending'
              AND order_timestamp < (
                  (CURRENT_TIMESTAMP AT TIME ZONE '${BUSINESS_TIME_ZONE}')::date::timestamp
                  AT TIME ZONE '${BUSINESS_TIME_ZONE}' AT TIME ZONE 'UTC'
              );
        `,
        query_timeout: databaseQueryTimeout
    }).catch((err) => {
        console.error('Error preparing order status schema', err);
        throw err;
    });

    async function initOrderTables() {
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS orders (
                    order_id SERIAL PRIMARY KEY,
                    cashier_id VARCHAR(50),
                    payment_method VARCHAR(20),
                    subtotal NUMERIC(10, 2),
                    tax NUMERIC(10, 2),
                    total NUMERIC(10, 2),
                    order_status VARCHAR(20) DEFAULT 'Pending',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS order_items (
                    item_id SERIAL PRIMARY KEY,
                    order_id INT REFERENCES orders(order_id) ON DELETE CASCADE,
                    code VARCHAR(20),
                    name VARCHAR(100),
                    size VARCHAR(20),
                    sugar VARCHAR(20),
                    ice VARCHAR(20),
                    quantity INT,
                    unit_price NUMERIC(10, 2),
                    line_total NUMERIC(10, 2)
                );
                CREATE TABLE IF NOT EXISTS inventory_item (
                    inventory_item_id SERIAL PRIMARY KEY,
                    name VARCHAR(100),
                    current_fill_level INT DEFAULT 100,
                    reorder_threshold INT DEFAULT 20
                );
                CREATE TABLE IF NOT EXISTS "CustomerPoints" (
                    id SERIAL PRIMARY KEY,
                    "customerId" VARCHAR(4) NOT NULL UNIQUE,
                    "customerName" VARCHAR(80) NOT NULL,
                    points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0)
                );
                INSERT INTO "CustomerPoints" ("customerId", "customerName", points)
                VALUES ('1234', 'aiden', 250)
                ON CONFLICT ("customerId") DO NOTHING;
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS loyalty_customers (
                    customer_id SERIAL PRIMARY KEY,
                    phone_number VARCHAR(20) UNIQUE NOT NULL,
                    full_name VARCHAR(100),
                    points_balance INT NOT NULL DEFAULT 50,
                    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS loyalty_transactions (
                    transaction_id SERIAL PRIMARY KEY,
                    customer_id INT NOT NULL REFERENCES loyalty_customers(customer_id) ON DELETE CASCADE,
                    order_id INT REFERENCES orders(order_id) ON DELETE SET NULL,
                    points_delta INT NOT NULL,
                    reason VARCHAR(100) NOT NULL,
                    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                );
            `);
            console.log('Order and inventory tables verified/initialized.');
        } catch (err) {
            console.warn('Could not initialize tables (TAMU DB may be offline/unreachable):', err.message);
        }
    }
    initOrderTables();

    return orderSchemaReady;
}

function initializeMenuSchema(pool) {
    const ready = pool.query({
        text: `ALTER TABLE menu_item ADD COLUMN IF NOT EXISTS category VARCHAR(20);
            ALTER TABLE menu_item DROP CONSTRAINT IF EXISTS menu_item_category_check;
            ALTER TABLE menu_item ADD CONSTRAINT menu_item_category_check
                CHECK (category IN ('Milk Tea', 'Fruit Tea', 'Specialty', 'Seasonal', 'Food', 'Water', 'Toppings'));
            ALTER TABLE menu_item ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;

            DO $$
            DECLARE
                jelly_inventory_id INTEGER;
                jelly_menu_id INTEGER;
            BEGIN
                SELECT inventory_item_id INTO jelly_inventory_id
                FROM inventory_item
                WHERE LOWER(BTRIM(name)) = 'jelly'
                LIMIT 1;

                IF jelly_inventory_id IS NULL THEN
                    INSERT INTO inventory_item (inventory_item_id, name, current_fill_level, reorder_threshold)
                    VALUES ((SELECT COALESCE(MAX(inventory_item_id), 0) + 1 FROM inventory_item), 'Jelly', 4000, 1000)
                    RETURNING inventory_item_id INTO jelly_inventory_id;
                END IF;

                SELECT menu_item_id INTO jelly_menu_id
                FROM menu_item
                WHERE LOWER(BTRIM(name)) = 'jelly'
                LIMIT 1;

                IF jelly_menu_id IS NULL THEN
                    INSERT INTO menu_item (menu_item_id, name, price, category)
                    VALUES ((SELECT COALESCE(MAX(menu_item_id), 0) + 1 FROM menu_item), 'Jelly', 0.85, 'Toppings')
                    RETURNING menu_item_id INTO jelly_menu_id;
                ELSE
                    UPDATE menu_item
                    SET name = 'Jelly', price = COALESCE(price, 0.85), category = 'Toppings', deleted_at = NULL
                    WHERE menu_item_id = jelly_menu_id;
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM recipe
                    WHERE menu_item_id = jelly_menu_id AND inventory_item_id = jelly_inventory_id
                ) THEN
                    INSERT INTO recipe (recipe_id, menu_item_id, inventory_item_id, quantity_required)
                    VALUES ((SELECT COALESCE(MAX(recipe_id), 0) + 1 FROM recipe), jelly_menu_id, jelly_inventory_id, 45);
                END IF;
            END $$;`,
        query_timeout: databaseQueryTimeout
    });
    // Readers await the same promise; log startup failures without an unhandled rejection.
    ready.catch(error => console.error('Error preparing menu schema:', error.message));
    return ready;
}

function initializePromotionsSchema(pool) {
    const ready = pool.query({
        text: fs.readFileSync(path.join(__dirname, 'schema', 'promotions.sql'), 'utf8'),
        query_timeout: databaseQueryTimeout
    });
    ready.catch(error => console.error('Error preparing promotions schema:', error.message));
    return ready;
}

module.exports = { createDatabase, initializeDatabase, initializeMenuSchema, initializePromotionsSchema };
