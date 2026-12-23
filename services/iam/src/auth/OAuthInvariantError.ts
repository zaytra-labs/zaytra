/** Internal contract violations must roll back issuance and never become invalid_grant. */
export class OAuthInvariantError extends Error {
  override readonly name = "OAuthInvariantError";
}
