/** What the page tells itself about the session, on `window`. The account layer and the game load apart. */

/** The server answered 401: the account layer checks the session and, if it is gone, asks a captain to sign in again. */
export const SESSION_ENDED = 'aos:unauthorized';
/** The same account is signed in after a 401, so the ship may take her helm back. */
export const SIGNED_IN_AGAIN = 'aos:signed-in-again';
