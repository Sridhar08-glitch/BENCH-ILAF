'use strict';
const { makeTrigger } = require('../lib/trigger');
const { orderChanged } = require('../samples/samples');

module.exports = makeTrigger({
  key: 'order_status_changed',
  noun: 'Order',
  label: 'Order Status Changed',
  description: 'Triggers when an order moves to a new status (confirmed, ready, delivered or cancelled).',
  event: 'order.status_changed',
  name: 'order',
  listPath: '/orders',
  sample: orderChanged,
  outputFields: [
    { key: 'id', label: 'ID' },
    { key: 'number', label: 'Order number' },
    { key: 'status', label: 'New status' },
    { key: 'previous_status', label: 'Previous status' },
    { key: 'customer__name', label: 'Customer name' },
    { key: 'customer__email', label: 'Customer email' },
    { key: 'total', label: 'Total' },
    { key: 'currency', label: 'Currency' },
    { key: 'updated_at', label: 'Updated at', type: 'datetime' },
  ],
});
