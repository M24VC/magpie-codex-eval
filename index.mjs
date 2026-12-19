import { startServer } from './lib/server.mjs';
import { defaultConfigDir } from './lib/gateway.mjs';
import { refreshFingerprintData } from './lib/fingerprint.mjs';

let running;
let runningPort;

export default {
  id: 'magpie-codex-eval',
  server: async (_input, options = {}) => {
    const port = options?.port === undefined || options?.port === '' ? 3492 : Number(options.port);
    if (running && runningPort === port) return {};
    if (running) await running.close();
    const gatewayOptions = {
      configDir: defaultConfigDir(),
      requestMode: options?.requestMode,
      gatewayKeyName: options?.gatewayKeyName,
    };
    running = await startServer({ port, gatewayOptions });
    refreshFingerprintData().catch(() => {});
    runningPort = port;
    return {};
  },
};
