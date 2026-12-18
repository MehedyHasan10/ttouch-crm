// PM2 process definitions for the server. `cwd` points at the `current`
// symlink, so a reload after a deployment starts the newly linked release.
const ROOT = process.env.DEPLOY_PATH || '/var/www/centralized-crm';

module.exports = {
  apps: [
    {
      name: 'crm-api',
      cwd: `${ROOT}/current/backend`,
      script: 'dist/server.js',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '1G',
      kill_timeout: 10000,
      time: true,
    },
    {
      name: 'crm-web',
      cwd: `${ROOT}/current/frontend`,
      script: 'node_modules/next/dist/bin/next',
      // Listen on localhost only; Nginx serves the public site.
      args: 'start -p 3000 -H 127.0.0.1',
      env: { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
      max_memory_restart: '1G',
      time: true,
    },
  ],
};
