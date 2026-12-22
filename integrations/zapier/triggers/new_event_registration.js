'use strict';
const { makeTrigger } = require('../lib/trigger');
const { registration } = require('../samples/samples');

module.exports = makeTrigger({
  key: 'new_event_registration',
  noun: 'Event registration',
  label: 'New Event Registration',
  description: 'Triggers when someone registers for one of your events.',
  event: 'event.registered',
  name: 'registration',
  listPath: '/event-registrations',
  sample: registration,
  outputFields: [
    { key: 'id', label: 'ID' },
    { key: 'name', label: 'Name' },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Phone' },
    { key: 'company', label: 'Company' },
    { key: 'event__title', label: 'Event title' },
    { key: 'event__starts_at', label: 'Event starts at', type: 'datetime' },
    { key: 'created_at', label: 'Registered at', type: 'datetime' },
  ],
});
