/* Run from /opt/fomo after merging origin. Reuses the main site's environment
   without printing it; the worker has the same auth/DB and owns no socket/jobs. */
const path = require('path');
const pm2 = require('/usr/lib/node_modules/pm2');
const invoke = (name, ...args) => new Promise((resolve, reject) => pm2[name](...args, (error, result) => error ? reject(error) : resolve(result)));
(async () => {
  await invoke('connect');
  try {
    const [main] = await invoke('describe', 'fomo');
    if (!main || path.resolve(main.pm2_env.pm_cwd) !== process.cwd()) throw Error('Run in the main FOMO checkout');
    const env = { ...main.pm2_env.env, NODE_ENV: 'production', PORT: '3101', FOMO_MARKET_API: '1' };
    if (env.SITE_MODE === 'terminal') throw Error('Main site only');
    const [existing] = await invoke('describe', 'fomo-market-api');
    if (existing) await invoke('restart', 'fomo-market-api', { env, updateEnv: true });
    else await invoke('start', {
      name: 'fomo-market-api', cwd: process.cwd(),
      script: path.join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'),
      args: ['server.ts'], interpreter: process.execPath, env,
      autorestart: true, min_uptime: 10000, max_restarts: 10,
      max_memory_restart: '2200M',
    });
    await invoke('dump');
    console.log('fomo-market-api started on loopback port 3101');
  } finally { pm2.disconnect(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
