# Canopy — Pumpkin dashboard

A web control panel for the Pumpkin server in `../pumpkin-server`. See the [deployment guide](../README.md) for Altare and required Basic Auth credentials.

## Run

From the project root, with `DASHBOARD_USER` and `DASHBOARD_PASSWORD` set:

```sh
node dashboard/server.js
```

Open <http://127.0.0.1:4173> for local use (without `PORT`). Stop the dashboard with Ctrl+C. The **Start server** button launches Pumpkin; **Stop server** asks Pumpkin to save and stop normally.

## Implemented in this first pass

- Start/stop the local Pumpkin process and view its recent output.
- Edit supported world/server settings in `pumpkin.toml` while the server is stopped.
- Configure a new world name and numeric/random seed without overwriting an existing world folder; it becomes active at next start.
- List local `.wasm` plugin files.
- Poll the installed `map-bridge` plugin for live player positions and currently loaded chunk coordinates.
- Send console commands and styled `tellraw` announcements while the server runs.
- Responsive dashboard UI with honest empty states for features needing a plugin bridge.

## Live map

Click **Start server** in Canopy, then open [Live Map](http://127.0.0.1:4173/?view=map). The map is embedded in the dashboard. **Live telemetry** means the bridge has returned fresh world and player data. Player markers appear when players join; terrain appears after Pumpkin saves explored chunks.

The installed `../pumpkin-server/plugins/map-bridge.wasm` is adapted from Smashed Pumpkin's GPL-3.0-or-later bridge and built for Pumpkin `0.3.0+26.4-26.70` (revision `6f6321a824462476d958f854b29c11bf005e6993`, target `wasm32-wasip3`). It requests only `fs.write.data`. Canopy reads telemetry from the plugin's data directory and renders saved terrain by converting a temporary world copy to Anvil with the matching Pumpkin binary.

The live online-player count, player inventory inspector, and plugin marketplace are not connected yet. The bridge telemetry reports player locations when the dashboard's map page is open. Always back up worlds before upgrades. This is an early Pumpkin build; test world generation and announcements in-game before relying on them.
