'use strict';
// Pure helpers: no network, no Zapier objects. They are covered by `node --test integrations/zapier`.
const crypto = require('crypto');

const DEFAULT_BASE_URL = 'http://localhost:8000/api/public/v1';

// The base URL comes from the Zapier environment (BASE_URL). A trailing slash is removed.
function baseUrl(env) {
  const raw = ((env || process.env).BASE_URL || DEFAULT_BASE_URL).trim();
  return raw.replace(/\/+$/, '');
}

// Zapier posts the signed event envelope {id, type, created_at, workspace_id, data: {<name>: {...}}}.
// A trigger returns one object: the thing inside data (lead, order or registration).
function unwrap(payload, name) {
  if (!payload || typeof payload !== 'object') return [];
  const inner = payload.data && payload.data[name];
  if (!inner || typeof inner !== 'object') return [];
  const out = Object.assign({}, inner);
  if (name === 'order' && payload.data.previous_status !== undefined) {
    out.previous_status = payload.data.previous_status;
  }
  return [out];
}

// The list endpoints answer {data: [...], has_more, next_cursor}; polling wants the array, newest first.
function listFrom(body) {
  if (Array.isArray(body)) return body;
  return body && Array.isArray(body.data) ? body.data : [];
}

// The same inputs always give the same key, so a Zapier retry of one run cannot add a contact twice.
function idempotencyKey(prefix, inputs) {
  const keys = Object.keys(inputs || {}).sort();
  const stable = JSON.stringify(keys.map((k) => [k, inputs[k]]));
  return `${prefix}-${crypto.createHash('sha256').update(stable).digest('hex').slice(0, 40)}`;
}

// Only send the fields that were filled in.
function compact(obj) {
  const out = {};
  Object.keys(obj || {}).forEach((k) => {
    const v = obj[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') out[k] = typeof v === 'string' ? v.trim() : v;
  });
  return out;
}

// A target address Zapier gives us is always https, but we refuse anything else here too.
function isHttps(url) {
  try {
    return new URL(url).protocol === 'https:';
  } catch (e) {
    return false;
  }
}

module.exports = { DEFAULT_BASE_URL, baseUrl, unwrap, listFrom, idempotencyKey, compact, isHttps };
