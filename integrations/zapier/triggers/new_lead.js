'use strict';
const { makeTrigger } = require('../lib/trigger');
const { lead } = require('../samples/samples');

module.exports = makeTrigger({
  key: 'new_lead',
  noun: 'Contact',
  label: 'New Contact',
  description: 'Triggers when someone shares their details with your company card, or a contact is added.',
  event: 'lead.created',
  name: 'lead',
  listPath: '/leads',
  sample: lead,
  outputFields: [
    { key: 'id', label: 'ID' },
    { key: 'name', label: 'Name' },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Phone' },
    { key: 'company', label: 'Company' },
    { key: 'message', label: 'Message' },
    { key: 'source', label: 'Source' },
    { key: 'status', label: 'Status' },
    { key: 'card_name', label: 'Card name' },
    { key: 'created_at', label: 'Created at', type: 'datetime' },
  ],
});
