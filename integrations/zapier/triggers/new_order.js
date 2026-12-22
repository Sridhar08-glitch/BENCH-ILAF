'use strict';
const { makeTrigger } = require('../lib/trigger');
const { order } = require('../samples/samples');

const outputFields = [
  { key: 'id', label: 'ID' },
  { key: 'number', label: 'Order number' },
  { key: 'status', label: 'Status' },
  { key: 'payment_status', label: 'Payment status' },
  { key: 'customer__name', label: 'Customer name' },
  { key: 'customer__phone', label: 'Customer phone' },
  { key: 'customer__email', label: 'Customer email' },
  { key: 'address', label: 'Address' },
  { key: 'total', label: 'Total' },
  { key: 'currency', label: 'Currency' },
  { key: 'card_name', label: 'Card name' },
  { key: 'created_at', label: 'Created at', type: 'datetime' },
];

module.exports = makeTrigger({
  key: 'new_order',
  noun: 'Order',
  label: 'New Order',
  description: 'Triggers when a customer places an order from one of your cards.',
  event: 'order.created',
  name: 'order',
  listPath: '/orders',
  sample: order,
  outputFields,
});
