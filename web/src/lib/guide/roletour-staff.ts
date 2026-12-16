// The staff-area routes the platform staff tour walks through. They live in a file of their own so the customer app
// code never spells out a staff address (the route guard test keeps the customer app free of staff links).
export const STAFF_ROUTES = {
  home: "/staff",
  companies: "/staff/companies",
  support: "/staff/support",
  assistant: "/staff/support/assistant",
  requests: "/staff/design-requests",
  billing: "/staff/billing",
  health: "/staff/system",
} as const;
