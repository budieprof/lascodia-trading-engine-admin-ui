// HEAP track only. Same offline server as chart-static.cjs, on the private
// port 4390 so it never collides with other agents (4372, 4373). No proxy,
// upstream WebSocket or write route. The browser uses chartDenseEngine.
const express = require('express');
const path = require('node:path');

const root = path.resolve(__dirname, '../../tmp/chart-visual/browser');
const app = express();
app.use((req, res, next) => {
  if (req.method !== 'GET' || /^\/(api|bff|health|scim)(\/|$)/.test(req.path))
    return res.sendStatus(403);
  next();
});
app.use(express.static(root));
app.use((_req, res) => res.sendFile(path.join(root, 'index.html')));
app.listen(4390, '127.0.0.1');
