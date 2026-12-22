'use strict';
// Plain `node --test integrations/zapier`: only the pure parts, no network and no Zapier packages needed.
const test = require('node:test');
const assert = require('node:assert/strict');

const util = require('../lib/util');
const samples = require('../samples/samples');
const app = require('../index');

test('baseUrl uses BASE_URL and drops trailing slashes', () => {
  assert.equal(util.baseUrl({ BASE_URL: 'https://api.example.com/api/public/v1/' }), 'https://api.example.com/api/public/v1');
  assert.equal(util.baseUrl({}), util.DEFAULT_BASE_URL);
});

test('unwrap takes the thing out of the signed envelope', () => {
  const env = { id: 'e1', type: 'order.status_changed', data: { order: { id: 'o1', status: 'ready' }, previous_status: 'new' } };
  assert.deepEqual(util.unwrap(env, 'order'), [{ id: 'o1', status: 'ready', previous_status: 'new' }]);
  assert.deepEqual(util.unwrap({ data: { lead: { id: 'l1' } } }, 'lead'), [{ id: 'l1' }]);
  assert.deepEqual(util.unwrap({ data: {} }, 'lead'), []);
  assert.deepEqual(util.unwrap(null, 'lead'), []);
});

test('listFrom accepts a page or a plain array', () => {
  assert.deepEqual(util.listFrom({ data: [1, 2], has_more: false }), [1, 2]);
  assert.deepEqual(util.listFrom([3]), [3]);
  assert.deepEqual(util.listFrom({}), []);
});

test('idempotencyKey is stable, ignores key order and differs for different inputs', () => {
  const a = util.idempotencyKey('zap-lead', { name: 'A', email: 'a@x.com' });
  assert.equal(a, util.idempotencyKey('zap-lead', { email: 'a@x.com', name: 'A' }));
  assert.notEqual(a, util.idempotencyKey('zap-lead', { name: 'B', email: 'a@x.com' }));
  assert.ok(a.startsWith('zap-lead-') && a.length <= 200);
});

test('compact drops empty values and trims text', () => {
  assert.deepEqual(util.compact({ name: ' Zed ', email: '', phone: undefined, note: null, n: 0 }), { name: 'Zed', n: 0 });
});

test('isHttps', () => {
  assert.equal(util.isHttps('https://hooks.zapier.com/x'), true);
  assert.equal(util.isHttps('http://hooks.zapier.com/x'), false);
  assert.equal(util.isHttps('nonsense'), false);
});

test('the app lists every trigger, create and search with the pieces Zapier needs', () => {
  assert.deepEqual(Object.keys(app.triggers).sort(), ['new_event_registration', 'new_lead', 'new_order', 'order_status_changed']);
  assert.deepEqual(Object.keys(app.creates).sort(), ['create_lead', 'update_order_status']);
  assert.deepEqual(Object.keys(app.searches).sort(), ['find_lead', 'find_order']);
  assert.equal(app.authentication.type, 'custom');
  assert.equal(app.authentication.fields[0].key, 'api_key');
  for (const t of Object.values(app.triggers)) {
    const op = t.operation;
    assert.equal(op.type, 'hook', t.key);
    for (const fn of ['performSubscribe', 'performUnsubscribe', 'perform', 'performList']) assert.equal(typeof op[fn], 'function', `${t.key}.${fn}`);
    assert.ok(op.sample && op.sample.id, t.key);
    assert.ok(t.display.label && t.display.description, t.key);
  }
  for (const c of Object.values(app.creates)) assert.ok(c.operation.perform && c.operation.inputFields.length && c.operation.sample, c.key);
});

test('a hook trigger turns the delivered envelope into one record', () => {
  const t = app.triggers.new_lead.operation;
  const out = t.perform({}, { cleanedRequest: { data: { lead: samples.lead } } });
  assert.deepEqual(out, [samples.lead]);
  const changed = app.triggers.order_status_changed.operation.perform({}, {
    cleanedRequest: { data: { order: samples.order, previous_status: 'new' } },
  });
  assert.equal(changed[0].previous_status, 'new');
});

test('subscribe sends the event and the target; unsubscribe deletes the saved id (fake z)', async () => {
  const calls = [];
  const z = {
    errors: { Error: class extends Error {} },
    request: async (req) => {
      calls.push(req);
      return { status: 200, data: { id: 'h1', event: 'order.created' } };
    },
  };
  const op = app.triggers.new_order.operation;
  const saved = await op.performSubscribe(z, { targetUrl: 'https://hooks.zapier.com/hooks/standard/1/abc' });
  assert.equal(saved.id, 'h1');
  assert.equal(calls[0].method, 'POST');
  assert.ok(calls[0].url.endsWith('/hooks'));
  assert.deepEqual(calls[0].body, { event: 'order.created', target_url: 'https://hooks.zapier.com/hooks/standard/1/abc' });
  await assert.rejects(() => op.performSubscribe(z, { targetUrl: 'http://insecure.example.com' }));
  await op.performUnsubscribe(z, { subscribeData: { id: 'h1' } });
  assert.equal(calls[1].method, 'DELETE');
  assert.ok(calls[1].url.endsWith('/hooks/h1'));
});

test('create_lead sends only filled fields with an idempotency key (fake z)', async () => {
  let seen;
  const z = { request: async (req) => { seen = req; return { data: { id: 'l1' } }; } };
  const out = await app.creates.create_lead.operation.perform(z, { inputData: { name: 'Zed', email: 'zed@example.com', phone: '' } });
  assert.deepEqual(seen.body, { name: 'Zed', email: 'zed@example.com' });
  assert.ok(seen.headers['Idempotency-Key'].startsWith('zap-lead-'));
  assert.equal(out.id, 'l1');
});

test('update_order_status posts to the order status path (fake z)', async () => {
  let seen;
  const z = { request: async (req) => { seen = req; return { data: { id: 'o1' } }; } };
  await app.creates.update_order_status.operation.perform(z, { inputData: { order_id: 'abc', status: 'ready' } });
  assert.ok(seen.url.endsWith('/orders/abc/status'));
  assert.deepEqual(seen.body, { status: 'ready' });
});

test('the auth header is added to every request and a 401 asks to reconnect', () => {
  const [addHeader] = app.beforeRequest;
  const req = addHeader({}, {}, { authData: { api_key: 'bnch_live_x' } });
  assert.equal(req.headers.Authorization, 'Bearer bnch_live_x');
  const [handle] = app.afterResponse;
  class Refresh extends Error {}
  class Plain extends Error {}
  const z = { errors: { RefreshAuthError: Refresh, Error: Plain } };
  assert.throws(() => handle({ status: 401 }, z), Refresh);
  assert.throws(() => handle({ status: 400, data: { error: { message: 'Bad' } } }, z), /Bad/);
  assert.equal(handle({ status: 200 }, z).status, 200);
});
