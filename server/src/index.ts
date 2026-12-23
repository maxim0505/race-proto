import { Server } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import express from "express";
import cors from "cors";
import { createServer } from "http";
import os from "os";
import { RaceRoom } from "./rooms/RaceRoom";

const port = Number(process.env.PORT || 2567);
const host = process.env.HOST || "0.0.0.0";

const app = express();
app.use(cors());

const httpServer = createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});

gameServer.define("race", RaceRoom);

function getLanIps(): string[] {
  const nets = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

gameServer.listen(port, host).then(() => {
  const lanIps = getLanIps();
  console.log(`Colyseus server listening on ws://localhost:${port}`);
  for (const ip of lanIps) {
    console.log(`LAN: ws://${ip}:${port}`);
  }
});
