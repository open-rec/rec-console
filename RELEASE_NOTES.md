# rec-console v0.2.3

Part of the OpenRec v0.2.3 source distribution.

- The Grafana proxy runs blocking network calls in a worker thread. The console remains responsive while the dashboard loads.
- Preview the Hot and New boards by scene from the recall index page. The preview uses the authenticated serving reader and leaves exposure history unchanged.
- Keep the live New index out of the release inventory and rollback targets. A published document count describes the offline snapshot. A Cluster preview also includes eligible live items.
- Deploy with the matching rec-server and configure the same serving graph token on both services. Keep that token on the server.

See the [component guide](README.md) for setup and configuration.
