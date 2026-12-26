const express = require('express');
const app = require('./server/index');

module.exports = app;

if (require.main === module) {
  app.startLocalServer();
}
