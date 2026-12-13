// Trial accounts: confirmed users created through the php container's console when sign-in fails.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Captain } from './captain.mjs';
import { sleep } from './http.mjs';

const run = promisify(execFile);
const REPO = fileURLToPath(new URL('../../', import.meta.url));

export const accountFor = (index) => {
  const nn = String(index + 1).padStart(2, '0');
  return { email: `trial-captain-${nn}@example.test`, name: `Trial Captain ${nn}` };
};

async function createAccount({ email, name }, password, composeProject) {
  const args = ['compose', '-p', composeProject, '-f', `${REPO}.docker/compose.yaml`, '--env-file', `${REPO}.docker/.env`];
  // AOS_PASSWORD is forwarded from this process's environment, so it never appears in an argument list.
  args.push('exec', '-T', '-u', 'app', '-e', 'AOS_PASSWORD', 'php', 'php', 'bin/console', 'app:user:create', email, name);
  try {
    await run('docker', args, { env: { ...process.env, AOS_PASSWORD: password }, timeout: 60000 });
  } catch (error) {
    throw new Error(`could not create ${email}: ${String(error.stdout ?? '').trim() || error.message}`);
  }
}

/** Signs a captain in, creating the account first when it does not exist. Waits out login throttling. */
export async function signIn(captain, { create, composeProject }) {
  let created = false;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const response = await captain.login();
    if (response.ok) return { created };
    if (response.status === 429) {
      await sleep((response.retryAfterSec ?? 15) * 1000);
    } else if (response.status === 401 && response.code === 'invalid_credentials' && create && !created) {
      await createAccount(captain, captain.password, composeProject);
      created = true;
    } else {
      throw new Error(`sign-in failed for ${captain.email}: ${response.status} ${response.code}`);
    }
  }
  throw new Error(`sign-in kept being throttled for ${captain.email}`);
}

export async function signInCaptains(count, options) {
  const captains = Array.from({ length: count }, (_, index) => new Captain({ label: `c${String(index + 1).padStart(2, '0')}`, ...accountFor(index), ...options.captain }));
  let created = 0;
  // Sequential: account creation and the login limiter are both per source address.
  for (const captain of captains) created += (await signIn(captain, options)).created ? 1 : 0;
  return { captains, created };
}
