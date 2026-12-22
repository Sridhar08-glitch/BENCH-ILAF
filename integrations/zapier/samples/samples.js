'use strict';
// Test data shown in the Zap editor. It mirrors GET /hooks/sample/{event} of the API (the inside of `data`).
const ID = '0b6f4c1e-5a3d-4d52-9c11-7c2a9e4d8f10';
const TIME = '2026-12-01T09:30:00+00:00';

const lead = {
  id: ID,
  name: 'Sample Visitor',
  email: 'visitor@example.com',
  phone: '+974 5555 0000',
  company: 'Example Co',
  message: 'Please call me back.',
  source: 'exchange',
  channel: 'qr',
  status: 'new',
  meeting_times: [],
  card_id: ID,
  card_name: 'Sample card',
  assignee: null,
  consent: { given: true, at: TIME },
  created_at: TIME,
};

const order = {
  id: ID,
  number: 'B-7K3MQ2',
  status: 'new',
  payment_status: 'unpaid',
  payment_method: 'cod',
  customer: { name: 'Sara Al-Thani', phone: '+974 5555 0100', email: 'sara@example.com' },
  address: 'West Bay, Doha',
  note: 'Please call before delivery.',
  items: [{ product_id: ID, title: 'Gift box', unit_price: '120.00', currency: 'QAR', qty: 2 }],
  subtotal: '240.00',
  delivery_fee: '15.00',
  discount_code: '',
  discount_amount: '0.00',
  total: '255.00',
  currency: 'QAR',
  card_id: ID,
  card_name: 'Sample card',
  created_at: TIME,
  updated_at: TIME,
};

const orderChanged = Object.assign({}, order, { status: 'confirmed', previous_status: 'new' });

const registration = {
  id: ID,
  name: 'Omar Hassan',
  email: 'omar@example.com',
  phone: '+974 5555 0200',
  company: 'Example Co',
  note: '',
  consented: true,
  checked_in: false,
  lead_id: ID,
  event: { id: ID, title: 'Networking evening', starts_at: '2026-12-15T17:00:00+00:00', location: 'Doha' },
  created_at: TIME,
};

module.exports = { lead, order, orderChanged, registration };
