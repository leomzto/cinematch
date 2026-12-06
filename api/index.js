'use strict';

const serverlessModule = require('../apps/backend/dist/serverless');
const backendHandler = serverlessModule.default || serverlessModule;

async function handler(req, res) {
  return backendHandler(req, res);
}

handler.config = {
  maxDuration: 60,
  api: {
    bodyParser: false,
  },
};

module.exports = handler;
module.exports.default = handler;
module.exports.config = handler.config;
