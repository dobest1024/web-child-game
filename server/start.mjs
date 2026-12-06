import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { createGateway } from './gateway.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const rawPort = process.env.PORT;
const port = rawPort === undefined || rawPort === '' ? 8780 : Number(rawPort);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`Invalid port: ${rawPort}`);
  process.exit(1);
}

const server = createGateway({ root });
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  server.closeAllConnections?.();
  server.close();
  setTimeout(() => process.exit(code), 1200).unref();
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
server.on('error', (error) => {
  console.error(error.message);
  stop(1);
});
try {
  server.listen(port, process.env.HOST || '0.0.0.0', () => {
    const actualPort = server.address()?.port ?? port;
    console.log(`\n小小游乐岛已启动：http://localhost:${actualPort}`);
    if (!process.env.HOST || process.env.HOST === '0.0.0.0') {
      for (const entries of Object.values(networkInterfaces())) {
        for (const net of entries || [])
          if (net.family === 'IPv4' && !net.internal)
            console.log(`同一 Wi-Fi 访问：http://${net.address}:${actualPort}`);
      }
    }
  });
} catch (error) {
  console.error(error.message);
  stop(1);
}
