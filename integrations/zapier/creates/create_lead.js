'use strict';
const { baseUrl, compact, idempotencyKey } = require('../lib/util');
const { lead } = require('../samples/samples');

const FIELDS = ['name', 'email', 'phone', 'company', 'note'];

const perform = async (z, bundle) => {
  const body = compact(FIELDS.reduce((acc, k) => Object.assign(acc, { [k]: bundle.inputData[k] }), {}));
  const res = await z.request({
    method: 'POST',
    url: `${baseUrl()}/leads`,
    headers: { 'Idempotency-Key': idempotencyKey('zap-lead', body) },
    body,
  });
  return res.data;
};

module.exports = {
  key: 'create_lead',
  noun: 'Contact',
  display: {
    label: 'Create Contact',
    description: 'Adds a contact to your company contacts (source: zapier).',
  },
  operation: {
    perform,
    inputFields: [
      { key: 'name', label: 'Name', required: true },
      { key: 'email', label: 'Email' },
      { key: 'phone', label: 'Phone' },
      { key: 'company', label: 'Company' },
      { key: 'note', label: 'Note', type: 'text' },
    ],
    sample: Object.assign({}, lead, { source: 'zapier' }),
  },
};
