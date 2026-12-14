import type { ApiFailure } from '@aos/game-api';

export interface Feedback {
  /** The backend's error code, or the failure kind, so a form can offer the next step. */
  readonly code: string;
  readonly message: string;
  /** Problems by input name: email, displayName, password. */
  readonly fields: Readonly<Record<string, string>>;
}

const BY_CODE: Readonly<Record<string, string>> = {
  invalid_credentials: 'That email and password do not match a captain’s account.',
  email_not_verified: 'Confirm your email address first. Check your inbox or send the confirmation again.',
  account_suspended: 'This account is suspended. Contact the harbour master if you think this is a mistake.',
  too_many_attempts: 'Too many sign-in attempts. Wait a minute, then try again.',
  display_name_taken: 'Another captain already sails under that name.',
  invalid_input: 'Check the highlighted fields.',
  unauthenticated: 'Your session has ended. Sign in again.',
  json_required: 'The game could not talk to its server. Reload the page.',
  cross_origin: 'The game could not talk to its server. Reload the page.',
  rules_changed: 'A new version of Maestrale is ready. Reload the page to continue.',
};

function waitText(seconds: number | null): string {
  if (seconds === null) return 'Try again later.';
  if (seconds < 60) return `Try again in ${Math.max(1, seconds)} s.`;
  return `Try again in ${Math.ceil(seconds / 60)} min.`;
}

/** Player-facing text for a failed call. Never echoes passwords; field text comes from the server. */
export function describeFailure(error: ApiFailure): Feedback {
  switch (error.kind) {
    case 'network':
      return {
        code: 'network',
        message: 'No answer from the server. Check your connection and try again.',
        fields: {},
      };
    case 'timeout':
      return { code: 'timeout', message: 'The server took too long to answer. Try again.', fields: {} };
    case 'invalid-response':
      return {
        code: 'invalid_response',
        message: 'The server sent an unexpected answer. Try again shortly.',
        fields: {},
      };
    case 'http':
      break;
  }
  const fields: Record<string, string> = { ...error.fields };
  if (error.code === 'display_name_taken') fields.displayName = 'Taken. Choose another captain name.';
  let message = BY_CODE[error.code];
  if (error.code === 'rate_limited') message = `Too many requests. ${waitText(error.retryAfterSec)}`;
  else if (message === undefined) {
    message =
      error.status >= 500
        ? 'The server had a problem. Try again shortly.'
        : error.message || 'Something went wrong. Try again.';
  }
  return { code: error.code, message, fields };
}
