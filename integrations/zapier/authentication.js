'use strict';
const { baseUrl } = require('./lib/util');

// The API key goes in the Authorization header on every call (see addApiKeyHeader in index.js).
const test = async (z) => {
  const res = await z.request({ url: `${baseUrl()}/me` });
  return res.data; // {workspace: {id, name}, key: {...}}
};

module.exports = {
  type: 'custom',
  fields: [
    {
      key: 'api_key',
      label: 'API key',
      type: 'password',
      required: true,
      helpText:
        'Make a key in the app: Settings > Developers > New key. Give it the permissions this Zap needs: leads:read, leads:write, orders:read, orders:write and events:read.',
    },
  ],
  test,
  connectionLabel: '{{workspace.name}} ({{key.name}})',
};
