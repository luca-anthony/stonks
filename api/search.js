// GET /api/search?q=apple  -> matching stocks by ticker or company name
const { handler } = require("./_lib");
const names = require("./_names");

module.exports = handler(async ({ q = "" }) => ({ results: await names.search(q) }), 3600);
