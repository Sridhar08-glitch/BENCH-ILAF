'use strict';
const { baseUrl, listFrom } = require('../lib/util');
const { lead } = require('../samples/samples');

module.exports = {
  key: 'find_lead',
  noun: 'Contact',
  display: { label: 'Find Contact', description: 'Finds a contact by email address.' },
  operation: {
    perform: async (z, bundle) => {
      const res = await z.request({ url: `${baseUrl()}/leads`, params: { email: bundle.inputData.email, limit: 1 } });
      return listFrom(res.data);
    },
    inputFields: [{ key: 'email', label: 'Email', required: true }],
    sample: lead,
  },
};
