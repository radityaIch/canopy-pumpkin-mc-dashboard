# Pumpkin test server

This is a local test install of [Pumpkin](https://github.com/Pumpkin-MC/Pumpkin), pinned to **0.3.0+26.4-26.70** (Java protocol 778). It is intended for testing with vanilla Minecraft Java 26.4. Forge 26.1/modded clients are not supported by this setup.

## Start and connect

From this directory, run:

```sh
./start.sh
```

In the Minecraft launcher, select vanilla **26.4**, then Multiplayer → Direct Connection and use `localhost:25565`. Java is in offline mode for local testing. Stop it with Ctrl+C so it can save the world cleanly.

Offline mode does not authenticate player identities. The Java listener is bound to `127.0.0.1:25565`, so only clients on this computer can connect. Do not change the bind address, port-forward it, or expose it to the internet. The generated test world and configuration are in this directory. Back up `world/` before experimenting; Pumpkin is under active development and its world storage/behavior may change.

## Version and license

Binary: `pumpkin` from the [official Pumpkin GitHub release](https://github.com/Pumpkin-MC/Pumpkin/releases/tag/0.3.0%2B26.4-26.70). Check the release page for its license and updates. No Forge mods or compatibility plugins are installed.
