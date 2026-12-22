'use strict';
const { baseUrl, idempotencyKey } = require('../lib/util');
const { orderChanged } = require('../samples/samples');

const STATUSES = { new: 'New', confirmed: 'Confirmed', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled' };

const perform = async (z, bundle) => {
  const body = { status: bundle.inputData.status };
  const res = await z.request({
    method: 'POST',
    url: `${baseUrl()}/orders/${encodeURIComponent(bundle.inputData.order_id)}/status`,
    headers: { 'Idempotency-Key': idempotencyKey('zap-order', { order_id: bundle.inputData.order_id, status: body.status }) },
    body,
  });
  return res.data;
};

module.exports = {
  key: 'update_order_status',
  noun: 'Order',
  display: {
    label: 'Update Order Status',
    description: 'Changes the status of an order. A delivered or cancelled order cannot change again.',
  },
  operation: {
    perform,
    inputFields: [
      { key: 'order_id', label: 'Order ID', required: true, helpText: 'The id of the order (not the order number). Use Find Order to look it up.' },
      { key: 'status', label: 'Status', required: true, choices: STATUSES },
    ],
    sample: orderChanged,
  },
};
