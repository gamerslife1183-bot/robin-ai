// Robin.ai - local server. Run `npm start` (or `node server.js`), then open http://localhost:4477
// Restore data from Firebase (if a key is set up) before any other part of Robin reads data/,
// then start the real server in robin-server.js.
await import("./lib/cloud.js");
await import("./robin-server.js");
