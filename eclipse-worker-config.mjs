import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const file = '.worker.env';
let token;
if (fs.existsSync(file)) {
  token = fs.readFileSync(file,'utf8').match(/^SERIES_WORKER_TOKEN=([a-f0-9]{64})\s*$/m)?.[1];
  if (!token) throw Error('Existing worker configuration has an unexpected format.');
} else {
  token = randomBytes(32).toString('hex');
  fs.writeFileSync(file, 'ECLIPSE_SERIES_SERVER=https://drama.eclipsemuhendislik.com\nSERIES_WORKER_TOKEN='+token+'\n',{flag:'wx',mode:0o600});
}
execFileSync('ssh',['-o','BatchMode=yes','oracle-lab','umask 077; cat > /home/ubuntu/eclipse-series-stage/worker.env'],{
  input:'SERIES_WORKER_TOKEN='+token+'\n',stdio:['pipe','ignore','inherit'],
});
console.log('Worker credentials configured on both hosts.');

