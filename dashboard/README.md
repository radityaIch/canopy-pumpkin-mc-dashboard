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

Open [Live map](http://127.0.0.1:4173/?view=map). BlueMap CLI 5.31 renders a saved world copy converted to Anvil; rendering requires Java 25+ (`BLUEMAP_JAVA` can point to its executable). Set `BLUEMAP_CLIENT_JAR` to your local Minecraft Java 26.4 client JAR, or review `bluemap/core.conf` and explicitly accept the Mojang download there. Client assets, converted worlds and tiles stay in `dashboard/cache/` outside Git. The last render remains available offline.

Start Pumpkin via Canopy for live positions. Click a name under **Center on a player** to move the viewer to that dimension and XYZ. Overview, Players and Live map all read the same bridge sample. `—` means offline or no fresh sample; `0` means the bridge reported an empty roster. Centering becomes available when the player's dimension has rendered.

`pumpkin-server/plugins/map-bridge.wasm` targets Pumpkin `0.3.0+26.4-26.70` and requires `fs.write.data`. Sources: [Pumpkin plugin configuration](https://docs.pumpkinmc.org/config/plugins), [world configuration](https://docs.pumpkinmc.org/config/world), [BlueMap 5.31](https://github.com/BlueMap-Minecraft/BlueMap/releases/tag/v5.31).
