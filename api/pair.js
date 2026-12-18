import { createHmac, randomBytes } from 'node:crypto';

const PHONE_PATTERN = /^[1-9][0-9]{7,14}$/;
const REQUEST_ID_PATTERN = /^[a-f0-9-]{16,64}$/i;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/i;
const REQUEST_TTL_MS = 10 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT = 3;
const IP_RATE_LIMIT = 10;

function respond(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  return {};
}

function normalizePhone(value) {
  let phone = String(value || '').replace(/[^0-9]/g, '');
  if (phone.startsWith('00')) phone = phone.slice(2);
  if (phone.startsWith('0') && phone.length === 10) phone = `254${phone.slice(1)}`;
  return phone;
}

function supabaseHeaders() {
  return {
    apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
  };
}

async function supabaseRequest(path, options = {}) {
  const url = `${process.env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`;
  return fetch(url, { ...options, headers: { ...supabaseHeaders(), ...options.headers } });
}

async function supabaseError(operation, response) {
  let detail = '';
  try {
    const body = await response.json();
    detail = [body.code, body.message, body.details, body.hint]
      .filter(Boolean)
      .join(' — ')
      .slice(0, 400);
  } catch {
    detail = '';
  }
  const projectHost = new URL(process.env.SUPABASE_URL).host;
  return new Error(
    `Supabase ${operation} failed (${response.status}) at ${projectHost}${detail ? `: ${detail}` : ''}`,
  );
}

async function createRequest(req, res, body) {
  const phone = normalizePhone(body.phone);
  if (!PHONE_PATTERN.test(phone)) {
    respond(res, 400, { error: 'Enter a valid international phone number.' });
    return;
  }

  const ip = String(req.headers?.['x-real-ip'] || req.headers?.['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  if (!ip) {
    respond(res, 400, { error: 'Could not verify the request source. Try again.' });
    return;
  }
  const ipHash = createHmac('sha256', process.env.PAIRING_RATE_LIMIT_SECRET).update(ip).digest('hex');
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
  const ipRatePath = `pairing_requests?select=id&request_ip_hash=eq.${ipHash}&created_at=gte.${encodeURIComponent(since)}&limit=${IP_RATE_LIMIT}`;
  const ipRateResponse = await supabaseRequest(ipRatePath);
  if (!ipRateResponse.ok) throw await supabaseError('IP rate-limit query', ipRateResponse);
  const ipRequests = await ipRateResponse.json();
  if (ipRequests.length >= IP_RATE_LIMIT) {
    respond(res, 429, { error: 'Too many requests from this connection. Try again in 15 minutes.' });
    return;
  }

  const recentPath = `pairing_requests?select=id&phone_number=eq.${phone}&created_at=gte.${encodeURIComponent(since)}&limit=${RATE_LIMIT}`;
  const recentResponse = await supabaseRequest(recentPath);
  if (!recentResponse.ok) throw await supabaseError('phone rate-limit query', recentResponse);
  const recentRequests = await recentResponse.json();
  if (recentRequests.length >= RATE_LIMIT) {
    respond(res, 429, { error: 'Too many requests for this number. Try again in 15 minutes.' });
    return;
  }

  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + REQUEST_TTL_MS).toISOString();
  const insertResponse = await supabaseRequest('pairing_requests', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      phone_number: phone,
      access_token: token,
      request_ip_hash: ipHash,
      status: 'pending',
      expires_at: expiresAt,
    }),
  });
  if (!insertResponse.ok) throw await supabaseError('request insert', insertResponse);
  const [created] = await insertResponse.json();
  if (!created?.id) throw new Error('Supabase did not return a pairing request ID.');
  respond(res, 201, { id: String(created.id), token });
}

async function readStatus(res, body) {
  const id = String(body.id || '');
  const token = String(body.token || '');
  if (!REQUEST_ID_PATTERN.test(id) || !TOKEN_PATTERN.test(token)) {
    respond(res, 400, { error: 'Invalid pairing request.' });
    return;
  }

  const query = new URLSearchParams({
    select: 'status,pairing_code,error_message',
    id: `eq.${id}`,
    access_token: `eq.${token}`,
    limit: '1',
  });
  const response = await supabaseRequest(`pairing_requests?${query}`);
  if (!response.ok) throw await supabaseError('status query', response);
  const [request] = await response.json();
  if (!request) {
    respond(res, 404, { error: 'Pairing request not found.' });
    return;
  }

  const messages = {
    pending: 'Request received. Waiting for the pairing worker…',
    code_ready: 'Your pairing code is ready.',
    paired: 'WhatsApp linked successfully.',
    failed: request.error_message || 'WhatsApp could not create the pairing code.',
    expired: 'This pairing request expired. Please start again.',
  };
  respond(res, 200, {
    status: request.status,
    message: messages[request.status] || 'Pairing request is being processed.',
    code: ['code_ready', 'paired'].includes(request.status) ? request.pairing_code : null,
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    respond(res, 405, { error: 'Use POST for pairing requests.' });
    return;
  }
  if (
    !process.env.SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY ||
    (process.env.PAIRING_RATE_LIMIT_SECRET || '').length < 32
  ) {
    respond(res, 503, { error: 'Pairing service is not configured.' });
    return;
  }

  let body;
  try {
    body = parseBody(req);
  } catch {
    respond(res, 400, { error: 'Request body must be valid JSON.' });
    return;
  }

  try {
    if (body.action === 'create') {
      await createRequest(req, res, body);
    } else if (body.action === 'status') {
      await readStatus(res, body);
    } else {
      respond(res, 400, { error: 'Unknown pairing action.' });
    }
  } catch (error) {
    console.error('[portal] pairing request failed:', error.message);
    respond(res, 502, { error: 'Pairing service is temporarily unavailable.' });
  }
};
