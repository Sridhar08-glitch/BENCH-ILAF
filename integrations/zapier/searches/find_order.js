'use strict';
const { baseUrl, listFrom } = require('../lib/util');
const { order } = require('../samples/samples');

module.exports = {
  key: 'find_order',
  noun: 'Order',
  display: { label: 'Find Order', description: 'Finds an order by its number, for example B-7K3MQ2.' },
  operation: {
    perform: async (z, bundle) => {
      const res = await z.request({ url: `${baseUrl()}/orders`, params: { number: bundle.inputData.number, limit: 1 } });
      return listFrom(res.data);
    },
    inputFields: [{ key: 'number', label: 'Order number', required: true }],
    sample: order,
  },
};
