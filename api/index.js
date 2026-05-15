const { app, dbInit } = require('../app');

module.exports = async (req, res) => {
  await dbInit;
  return app(req, res);
};