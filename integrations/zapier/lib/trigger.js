'use strict';
const { baseUrl, unwrap, listFrom, isHttps } = require('./util');

// One REST-hook trigger. `event` is what we subscribe to, `name` is the key inside the event data,
// `listPath` is the polling list used for the editor's test step and as fallback.
function makeTrigger({ key, noun, label, description, event, name, listPath, sample, outputFields }) {
  return {
    key,
    noun,
    display: { label, description },
    operation: {
      type: 'hook',
      performSubscribe: async (z, bundle) => {
        if (!isHttps(bundle.targetUrl)) throw new z.errors.Error('Zapier gave an address that is not https.');
        const res = await z.request({
          method: 'POST',
          url: `${baseUrl()}/hooks`,
          body: { event, target_url: bundle.targetUrl },
        });
        return res.data; // {id, event, target_url, secret, ...}: kept by Zapier as bundle.subscribeData
      },
      performUnsubscribe: async (z, bundle) => {
        const id = bundle.subscribeData && bundle.subscribeData.id;
        if (!id) return {};
        const res = await z.request({ method: 'DELETE', url: `${baseUrl()}/hooks/${id}`, skipThrowForStatus: true });
        return { status: res.status };
      },
      perform: (z, bundle) => unwrap(bundle.cleanedRequest, name),
      performList: async (z) => {
        const res = await z.request({ url: `${baseUrl()}${listPath}`, params: { limit: 100 } });
        return listFrom(res.data);
      },
      sample,
      outputFields,
    },
  };
}

module.exports = { makeTrigger };
