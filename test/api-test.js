process.env.NODE_ENV = 'development';
process.env.ALLOW_NO_DB = 'true';

const assert = require('assert');
const app = require('../server');

async function runTests() {
  await app.ensureDefaultAdmin();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  let passed = 0;

  async function check(name, fn) {
    try {
      await fn();
      console.log(`✓ ${name}`);
      passed++;
    } catch (err) {
      console.error(`✗ ${name}: ${err.message}`);
      process.exitCode = 1;
    }
  }

  try {
    // 1. Health & static pages
    await check('GET /health returns ok', async () => {
      const res = await fetch(`${baseUrl}/health`);
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.strictEqual(data.status, 'ok');
    });

    await check('GET /product.html and /info.html serve 200', async () => {
      const pRes = await fetch(`${baseUrl}/product.html`);
      const iRes = await fetch(`${baseUrl}/info.html`);
      const fRes = await fetch(`${baseUrl}/favicon.ico`);
      assert.strictEqual(pRes.status, 200);
      assert.strictEqual(iRes.status, 200);
      assert.strictEqual(fRes.status, 200);
    });

    // 2. Products fallback API
    await check('GET /api/products filters and returns catalog', async () => {
      const res = await fetch(`${baseUrl}/api/products?category=Hairs&limit=5`);
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert(Array.isArray(data.products));
      assert(data.products.length > 0 && data.products.length <= 5);
      assert(data.products.every(p => p.category === 'Hairs'));
    });

    await check('GET /api/products/:id returns product or 404 without CastError', async () => {
      const okRes = await fetch(`${baseUrl}/api/products/1`);
      assert.strictEqual(okRes.status, 200);
      const missRes = await fetch(`${baseUrl}/api/products/nonexistent-id`);
      assert.strictEqual(missRes.status, 404);
    });

    // 3. Payment config endpoint
    await check('GET /api/payments/config returns public flags only', async () => {
      const res = await fetch(`${baseUrl}/api/payments/config`);
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.strictEqual(data.currency, 'NGN');
      assert.strictEqual(data.paystackEnabled, false);
      assert.strictEqual(data.paypalEnabled, false);
    });

    // 4. Default admin login in memory mode preserves admin role
    let adminToken = '';
    await check('Admin login returns JWT with admin role', async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@shopaida.test', password: 'Admin123!' })
      });
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.strictEqual(data.user.role, 'admin');
      assert(data.token);
      adminToken = data.token;
    });

    // 5. Register user, update profile, change password
    let userToken = '';
    const testEmail = `test_${Date.now()}@example.com`;
    await check('User registration, profile update, and password change work', async () => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: testEmail,
          password: 'UserPass123!',
          firstName: 'Jane',
          lastName: 'Doe'
        })
      });
      assert.strictEqual(regRes.status, 201);
      const regData = await regRes.json();
      userToken = regData.token;
      assert.strictEqual(regData.user.role, 'user');

      const updRes = await fetch(`${baseUrl}/api/auth/me`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
        body: JSON.stringify({
          phone: '+2348012345678',
          address: { street: '12 Victoria Island', city: 'Lagos', state: 'Lagos', country: 'Nigeria', zipCode: '101241' }
        })
      });
      assert.strictEqual(updRes.status, 200);
      const updData = await updRes.json();
      assert.strictEqual(updData.user.address.city, 'Lagos');

      const cpRes = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
        body: JSON.stringify({ currentPassword: 'UserPass123!', newPassword: 'NewUserPass123!' })
      });
      assert.strictEqual(cpRes.status, 200);
    });

    // 6. Order creation, idempotency, admin status update, and cancellation
    let createdOrderId = '';
    await check('Order creation is idempotent on paymentReference and calculates server price', async () => {
      const payload = {
        items: [{ productId: 1, name: 'Tampered', price: 1, quantity: 2 }],
        amount: 2,
        paymentMethod: 'stripe',
        paymentReference: 'pi_test_idempotent_1',
        shippingAddress: {
          firstName: 'Jane',
          lastName: 'Doe',
          phone: '+2348012345678',
          street: '12 Victoria Island',
          city: 'Lagos',
          state: 'Lagos',
          country: 'Nigeria',
          zipCode: '101241'
        }
      };

      const res1 = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
        body: JSON.stringify(payload)
      });
      assert.strictEqual(res1.status, 201);
      const order1 = await res1.json();
      createdOrderId = order1._id || order1.id;
      assert.strictEqual(order1.totalAmount, 120); // Product 1 is ₦60 * 2 = 120

      const res2 = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
        body: JSON.stringify(payload)
      });
      assert.strictEqual(res2.status, 200);
      const order2 = await res2.json();
      assert.strictEqual(order2._id || order2.id, createdOrderId);
    });

    await check('Pending order can be cancelled by user and admin can update status', async () => {
      const pendingRes = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
        body: JSON.stringify({
          items: [{ productId: 1, name: 'Brazilian Body Wave', price: 60, quantity: 1 }],
          amount: 60,
          paymentMethod: 'card',
          shippingAddress: {
            firstName: 'Jane',
            lastName: 'Doe',
            phone: '+2348012345678',
            street: '12 Victoria Island',
            city: 'Lagos',
            state: 'Lagos',
            country: 'Nigeria',
            zipCode: '101241'
          }
        })
      });
      assert.strictEqual(pendingRes.status, 201);
      const pendingOrder = await pendingRes.json();
      const pid = pendingOrder._id || pendingOrder.id;

      const patchRes = await fetch(`${baseUrl}/api/orders/${createdOrderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'shipped' })
      });
      assert.strictEqual(patchRes.status, 200);
      const patched = await patchRes.json();
      assert.strictEqual(patched.status, 'shipped');

      const delRes = await fetch(`${baseUrl}/api/orders/${pid}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${userToken}` }
      });
      assert.strictEqual(delRes.status, 200);
    });

    // 7. Admin endpoints work in memory mode & reject non-admins
    await check('Admin endpoints enforce RBAC and work in memory mode', async () => {
      const denyRes = await fetch(`${baseUrl}/api/admin/overview`, {
        headers: { Authorization: `Bearer ${userToken}` }
      });
      assert.strictEqual(denyRes.status, 403);

      const ovRes = await fetch(`${baseUrl}/api/admin/overview`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.strictEqual(ovRes.status, 200);
      const ov = await ovRes.json();
      assert(ov.totalProducts > 0);

      const ordRes = await fetch(`${baseUrl}/api/admin/orders`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.strictEqual(ordRes.status, 200);

      const prodRes = await fetch(`${baseUrl}/api/admin/products`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.strictEqual(prodRes.status, 200);
    });

    // 8. Newsletter endpoint
    await check('POST /api/newsletter validates and accepts subscriptions', async () => {
      const bad = await fetch(`${baseUrl}/api/newsletter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-email' })
      });
      assert.strictEqual(bad.status, 400);

      const good = await fetch(`${baseUrl}/api/newsletter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'subscriber@example.com' })
      });
      assert.strictEqual(good.status, 200);
    });

    console.log(`\nAPI integration test suite complete (${passed} checks).`);
  } finally {
    server.close();
  }
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
