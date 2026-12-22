'use strict';
const pkg = require('./package.json');
const authentication = require('./authentication');

let platformVersion = '15.19.0';
try {
  platformVersion = require('zapier-platform-core/package.json').version;
} catch (e) {
  // zapier-platform-core is not installed (for example when only running the plain node tests).
}

const newLead = require('./triggers/new_lead');
const newOrder = require('./triggers/new_order');
const orderStatusChanged = require('./triggers/order_status_changed');
const newEventRegistration = require('./triggers/new_event_registration');
const createLead = require('./creates/create_lead');
const updateOrderStatus = require('./creates/update_order_status');
const findLead = require('./searches/find_lead');
const findOrder = require('./searches/find_order');

// Every request carries the API key.
const addApiKeyHeader = (request, z, bundle) => {
  request.headers = request.headers || {};
  if (bundle.authData && bundle.authData.api_key) {
    request.headers.Authorization = `Bearer ${bundle.authData.api_key}`;
  }
  request.headers.Accept = 'application/json';
  return request;
};

// A wrong key (401) must make Zapier ask the user to reconnect.
const handleErrors = (response, z) => {
  if (response.status === 401) {
    throw new z.errors.RefreshAuthError('The API key was not accepted. Reconnect the account with a valid key.');
  }
  if (response.status >= 400) {
    let message = `The API answered ${response.status}.`;
    try {
      const body = response.data || (response.content ? JSON.parse(response.content) : {});
      if (body && body.error && body.error.message) message = body.error.message;
    } catch (e) {
      // keep the default message
    }
    throw new z.errors.Error(message, 'ApiError', response.status);
  }
  return response;
};

module.exports = {
  version: pkg.version,
  platformVersion,
  authentication,
  beforeRequest: [addApiKeyHeader],
  afterResponse: [handleErrors],
  triggers: {
    [newLead.key]: newLead,
    [newOrder.key]: newOrder,
    [orderStatusChanged.key]: orderStatusChanged,
    [newEventRegistration.key]: newEventRegistration,
  },
  creates: {
    [createLead.key]: createLead,
    [updateOrderStatus.key]: updateOrderStatus,
  },
  searches: {
    [findLead.key]: findLead,
    [findOrder.key]: findOrder,
  },
};

// `node --test integrations/zapier` runs this folder's index.js as the test file (a folder is not searched),
// so under the test runner this file also loads the tests. Zapier never sets NODE_TEST_CONTEXT.
if (process.env.NODE_TEST_CONTEXT) {
  require('./test/app.test.js');
}
