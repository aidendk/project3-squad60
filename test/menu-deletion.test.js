const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const { Client } = require('pg');

// Use a disposable PostgreSQL database. Each run creates and drops its own schema.
// PowerShell: $env:MENU_TEST_DATABASE_URL='postgres://user:password@localhost/test'; npm test
process.env.MANAGER_ALLOWED_EMAILS = 'menu-test@example.test';
const { initializeMenuSchema } = require('../server/database');
const { createMenuRouter } = require('../server/routes/menu');
const { createPagesRouter } = require('../server/routes/pages');
const { createKitchenRouter } = require('../server/routes/kitchen');
const { createKioskOrdersRouter } = require('../server/routes/kiosk-orders');
const { createCashierRouter } = require('../server/routes/cashier');
const { getItemSalesReport } = require('../server/services/sales');

describe('menu deletion with order history', { skip: !process.env.MENU_TEST_DATABASE_URL }, () => {
    const schema = `menu_delete_test_${process.pid}`;
    let client, server, baseUrl;
    before(async () => {
        client = new Client({ connectionString: process.env.MENU_TEST_DATABASE_URL });
        await client.connect();
        await client.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}`);
        await client.query(`
            CREATE TABLE menu_item (menu_item_id INTEGER PRIMARY KEY, name VARCHAR(100), price NUMERIC(10,2));
            CREATE TABLE inventory_item (inventory_item_id INTEGER PRIMARY KEY, name VARCHAR(100),
                current_fill_level INTEGER, reorder_threshold INTEGER);
            CREATE TABLE recipe (recipe_id INTEGER PRIMARY KEY, menu_item_id INTEGER REFERENCES menu_item,
                inventory_item_id INTEGER REFERENCES inventory_item, quantity_required INTEGER);
            CREATE TABLE orders (order_id INTEGER PRIMARY KEY, employee_id INTEGER,
                order_timestamp TIMESTAMP, total_price NUMERIC(10,2), tax NUMERIC(10,2), tip NUMERIC(10,2),
                payment_method VARCHAR(20), status VARCHAR(20), source VARCHAR(20), customer_name VARCHAR(80));
            CREATE TABLE order_item (order_item_id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders,
                menu_item_id INTEGER REFERENCES menu_item, quantity INTEGER, customizations JSONB DEFAULT '[]');
        `);
        const pool = { query: (...args) => client.query(...args), connect: async () => ({
            query: (...args) => client.query(...args), release() {}
        }) };
        // Verify the migration against the old schema and on repeated startup.
        await initializeMenuSchema(pool);
        await initializeMenuSchema(pool);
        const app = express();
        app.set('view engine', 'ejs');
        app.set('views', path.join(__dirname, '..', 'views'));
        app.use(express.json());
        app.use(session({
            secret: 'menu-deletion-test-session-secret', resave: false, saveUninitialized: false
        }));
        app.use((req, res, next) => {
            req.user = { email: 'menu-test@example.test' };
            req.isAuthenticated = () => req.get('x-test-anonymous') !== 'true';
            next();
        });
        const deps = { pool };
        app.use(createMenuRouter(deps));
        app.use(createPagesRouter(deps));
        app.use(createKitchenRouter(deps));
        app.use(createKioskOrdersRouter(deps));
        app.use(createCashierRouter(deps));
        server = await new Promise(resolve => {
            const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        });
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });
    beforeEach(async () => {
        await client.query(`
            TRUNCATE order_item, orders, recipe, inventory_item, menu_item;
            INSERT INTO menu_item (menu_item_id, name, price, category) VALUES
                (1, 'Classic Milk Tea', 5.00, 'Milk Tea'), (2, 'Mango Tea', 4.00, 'Fruit Tea'),
                (3, 'Boba', 0.50, 'Toppings');
            INSERT INTO inventory_item VALUES (1, 'Tea', 100, 20), (2, 'Boba', 100, 20);
            INSERT INTO recipe VALUES (1, 1, 1, 2), (2, 3, 2, 1);
            INSERT INTO orders VALUES
                (1, 1, '2026-11-30 12:00:00', 10.00, 0, 0, 'Card', 'completed', 'Cashier'),
                (2, 1, '2026-11-30 12:01:00', 5.00, 0, 0, 'Card', 'pending', 'Kiosk');
            INSERT INTO order_item (order_item_id, order_id, menu_item_id, quantity) VALUES (1, 1, 1, 2), (2, 2, 1, 1);
        `);
    });
    after(async () => {
        if (server) await new Promise(resolve => server.close(resolve));
        if (client) {
            try { await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
            finally { await client.end(); }
        }
    });

    async function request(url, method = 'GET', body) {
        return fetch(baseUrl + url, {
            method, headers: { 'Content-Type': 'application/json' },
            ...(body ? { body: JSON.stringify(body) } : {})
        });
    }
    async function remove(id) {
        const response = await request(`/api/menu/${id}`, 'DELETE');
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { menu_item_id: id });
    }

    it('deletes a previously ordered item and keeps its history and pending kitchen recipe', async () => {
        await remove(1);
        assert.deepEqual((await client.query('SELECT quantity FROM order_item ORDER BY order_item_id')).rows,
            [{ quantity: 2 }, { quantity: 1 }]);
        const kitchen = await (await request('/api/kitchen/orders')).json();
        assert.equal(kitchen[0].items[0].name, 'Classic Milk Tea');
        assert.deepEqual(kitchen[0].items[0].recipe, [{ ingredient: 'Tea', quantity_required: 2 }]);
        const report = await getItemSalesReport({ query: (...args) => client.query(...args) },
            { startDate: '2026-11-30', endDate: '2026-11-30' });
        assert.equal(report.buckets[0].name, 'Classic Milk Tea');
        assert.equal(report.totals.quantity, 2);
    });

    it('keeps removed items out of the menu API and a freshly rendered manager page', async () => {
        await remove(1);
        const menu = await (await request('/api/menu')).json();
        assert.deepEqual(menu.map(item => item.menu_item_id), [2, 3]);
        const page = await request('/manager');
        assert.equal(page.status, 200);
        assert.doesNotMatch(await page.text(), /Classic Milk Tea/);
    });

    it('deletes unused items too, and returns 404 for repeated deletion or edits', async () => {
        await remove(2);
        for (const [method, body] of [['DELETE'], ['GET'], ['PUT', { price: 8 }],
            ['PATCH', { name: 'Renamed', category: 'Milk Tea', price: 8 }]]) {
            assert.equal((await request('/api/menu/2', method, body)).status, 404);
        }
    });

    it('allows a replacement with the same name without changing the historical item', async () => {
        await remove(1);
        const response = await request('/api/menu', 'POST', { name: 'Classic Milk Tea', price: 6,
            ingredients: [{ inventory_item_id: 1, quantity_required: 3 }] });
        assert.equal(response.status, 201);
        const item = await response.json();
        assert.notEqual(item.menu_item_id, 1);
        assert.equal(item.price, 6);
        assert.equal((await client.query('SELECT price FROM menu_item WHERE menu_item_id = 1')).rows[0].price, '5.00');
    });

    it('rejects removed drinks in stale kiosk and cashier carts without saving an order', async () => {
        await remove(1);
        const items = [{ menu_item_id: 1, name: 'Classic Milk Tea', quantity: 1 }];
        assert.equal((await request('/api/orders', 'POST', {
            items, customer_name: 'Test', order_source: 'kiosk', total_price: 5.41
        })).status, 400);
        assert.equal((await request('/api/cashier/order', 'POST', { items, total: 5.41, customer_name: 'Test' })).status, 409);
        assert.equal((await client.query('SELECT COUNT(*) FROM orders')).rows[0].count, '2');
    });

    it('removes deleted toppings from the customer catalog', async () => {
        assert.equal((await (await request('/api/kiosk/toppings')).json()).length, 1);
        await remove(3);
        assert.deepEqual(await (await request('/api/kiosk/toppings')).json(), []);
    });

    it('rejects invalid IDs and unauthenticated deletion without removing anything', async () => {
        assert.equal((await request('/api/menu/invalid', 'DELETE')).status, 400);
        const unauthorized = await fetch(baseUrl + '/api/menu/1', {
            method: 'DELETE', headers: { 'x-test-anonymous': 'true' }
        });
        assert.equal(unauthorized.status, 401);
        assert.equal((await (await request('/api/menu')).json()).length, 3);
    });
});
