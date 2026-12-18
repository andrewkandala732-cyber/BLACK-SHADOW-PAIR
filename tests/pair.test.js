import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/pair.js';

function createResponse() {
  return {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(value) {
      this.body = JSON.parse(value);
    },
  };
}

test('rejects methods other than POST', async () => {
  const res = createResponse();
  await handler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, 'POST');
});

test('rejects invalid phone numbers without contacting Supabase', async () => {
  const originalFetch = global.fetch;
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.PAIRING_RATE_LIMIT_SECRET = 'a'.repeat(32);
  global.fetch = () => assert.fail('fetch should not be called');
  const res = createResponse();
  try {
    await handler({ method: 'POST', body: { action: 'create', phone: '123' } }, res);
  } finally {
    global.fetch = originalFetch;
  }
  assert.equal(res.statusCode, 400);
});

test('creates a pending request and returns its private status token', async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (!options.method) return { ok: true, json: async () => [] };
    return { ok: true, json: async () => [{ id: 'b6f69a47-5d87-46a2-bcce-6a468ac109bd' }] };
  };
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.PAIRING_RATE_LIMIT_SECRET = 'a'.repeat(32);
  const res = createResponse();
  try {
    await handler({
      method: 'POST',
      headers: { 'x-real-ip': '127.0.0.1' },
      body: { action: 'create', phone: '+254 712 345 678' },
    }, res);
  } finally {
    global.fetch = originalFetch;
  }
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.id, 'b6f69a47-5d87-46a2-bcce-6a468ac109bd');
  assert.match(res.body.token, /^[a-f0-9]{64}$/);
  assert.equal(calls.length, 3);
  assert.equal(JSON.parse(calls[2].options.body).phone_number, '254712345678');
});

test('returns a pairing code only for a matching request token', async () => {
  const originalFetch = global.fetch;
  let requestedUrl;
  global.fetch = async (url) => {
    requestedUrl = String(url);
    return {
      ok: true,
      json: async () => [{ status: 'code_ready', pairing_code: '1234-5678' }],
    };
  };
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.PAIRING_RATE_LIMIT_SECRET = 'a'.repeat(32);
  const res = createResponse();
  const token = 'a'.repeat(64);
  try {
    await handler({
      method: 'POST',
      body: {
        action: 'status',
        id: 'b6f69a47-5d87-46a2-bcce-6a468ac109bd',
        token,
      },
    }, res);
  } finally {
    global.fetch = originalFetch;
  }
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.code, '1234-5678');
  assert.match(requestedUrl, /access_token=eq\.[a]{64}/);
});

test('logs Supabase error details without returning them to portal visitors', async () => {
  const originalFetch = global.fetch;
  const originalError = console.error;
  const log = [];
  global.fetch = async () => ({
    ok: false,
    status: 404,
    json: async () => ({
      code: 'PGRST205',
      message: 'Table not found in schema cache',
      details: 'Checked schema public',
      hint: 'Reload schema',
    }),
  });
  console.error = (...args) => log.push(args.join(' '));
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.PAIRING_RATE_LIMIT_SECRET = 'a'.repeat(32);
  const res = createResponse();
  try {
    await handler({
      method: 'POST',
      headers: { 'x-real-ip': '127.0.0.1' },
      body: { action: 'create', phone: '254712345678' },
    }, res);
  } finally {
    global.fetch = originalFetch;
    console.error = originalError;
  }
  assert.equal(res.statusCode, 502);
  assert.match(res.body.error, /temporarily unavailable/);
  assert.match(log[0], /PGRST205/);
  assert.match(log[0], /example\.supabase\.co/);
});
