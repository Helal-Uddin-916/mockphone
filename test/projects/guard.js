// Safety for these tests: if MockPhone ever misses a message, the call stops here and never reaches a real service.
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';

const { lookup } = dns;
dns.lookup = (host, ...args) => {
  if (!/(^|\.)(twilio\.com|facebook\.com|msg91\.com)$/i.test(host)) return lookup(host, ...args);
  console.error(`STOPPED: a real call to ${host}`);
  process.nextTick(args.at(-1), Object.assign(new Error(`MockPhone missed a call to ${host}`), { code: 'ENOTFOUND' }));
};
syncBuiltinESMExports();
