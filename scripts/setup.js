'use strict';
if (require('node:fs').existsSync('.env')) process.loadEnvFile('.env');
const { openStore, dataPath, initAdmin, token } = require('../db');

async function setup(){
  const store = openStore(dataPath());
  try {
    const exists = store.get('SELECT id FROM users WHERE admin=1');
    if (exists && !process.argv.includes('--reset')) {
      console.log('Already set up. To rotate the administrator password, run npm run setup -- --reset');
      return;
    }
    const supplied = process.env.INITIAL_ADMIN_PASSWORD;
    const password = supplied || token().slice(0,24);
    await initAdmin(store,password);
    console.log('Administrator: Webadmin');
    if (!supplied) console.log('One-time display. Save this password securely: ' + password);
  } finally { store.db.close(); }
}
setup().catch(e => { console.error(e.message); process.exitCode=1; });
