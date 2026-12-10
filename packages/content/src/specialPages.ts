// Special pages the game turns away (ADR-024, amendment 1): their content is an
// account or settings form. By canonical name (`wgCanonicalSpecialPageName`),
// compared without case; every other special page plays, with no page identity
// (listings and search). MediaWiki's own spellings are listed beside the
// amendment's where they differ: Userlogin, Userlogout, PasswordReset,
// ChangeCredentials (Special:ChangePassword's target).
export const CLOSED_SPECIAL_PAGES: readonly string[] = [
  "UserLogin",
  "Userlogin",
  "CreateAccount",
  "UserLogout",
  "Userlogout",
  "Preferences",
  "ChangePassword",
  "ChangeCredentials",
  "ChangeEmail",
  "ResetPassword",
  "PasswordReset",
  "BotPasswords",
  "OAuthManageMyGrants",
  "Confirmemail",
];
