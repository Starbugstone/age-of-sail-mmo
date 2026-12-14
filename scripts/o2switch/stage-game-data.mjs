import { cpSync } from 'node:fs';

// The installed controller moves only backend/ into each release. Keep its copy
// private and independent of the checkout and of other releases during rollback.
cpSync(new URL('../../shared/data/', import.meta.url), new URL('../../backend/var/game-data/', import.meta.url), {
  recursive: true,
});
