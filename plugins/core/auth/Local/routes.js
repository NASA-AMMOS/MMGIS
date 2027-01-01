// Username/password sign-in for local MMGIS accounts: signup, first signup, login and password reset.
// Mounted at /api/auth/local/* by the provider and, for existing clients, at /api/users/*.
const { Op } = require("sequelize");
const { authorize } = require("../../../../API/permissions/authorize");
const crypto = require("crypto");
const {
  userPrincipal,
  unusableLegacyToken,
} = require("../../../../API/permissions/principal");

// AUTH_LOCAL_LOGIN=admins: only accounts holding an admin role may log in locally. They get the
// wrong-password message, so a refusal doesn't confirm a guessed password.
const LOCAL_ADMINS_ONLY = "Invalid username or password.";
function sendRefusal(req, res, user, refusal) {
  if (refusal === LOCAL_ADMINS_ONLY)
    logger("warn", `Local sign-in refused for '${user.username}': AUTH_LOCAL_LOGIN=admins and the account holds no editing or admin role.`, "login", req);
  res.send({ status: "failure", message: refusal });
}
// Why this account may not sign in with a local password, or null if it may
async function localLoginRefusal(userId, models = { AuthIdentity }) {
  // Accounts linked to an enabled login provider sign in through it (e.g. a local account relinked to LDAP)
  if ((await models.AuthIdentity.count({ where: { user_id: userId, provider: { [Op.in]: providers.enabledProviders().map((p) => p.id) } } })) > 0)
    return "This account signs in through its login provider.";
  if (siteAccess.localAdminsOnly() && !policy.isAdministrator(await userPrincipal(userId)))
    return LOCAL_ADMINS_ONLY;
  return null;
}
const bcrypt = require("bcryptjs");
// Compared against when no account has the username, so an unknown name takes as long as a wrong password
const NO_ACCOUNT_HASH = bcrypt.hashSync("no account", bcrypt.genSaltSync());

const logger = require("../../../../API/logger");
const {
  authLimiter,
  accountLimiter,
  signupLimiter,
  resetLimiter,
} = require("../../../../scripts/rateLimiters");
const { sequelize } = require("../../../../API/connection");
const userModel = require("../../backend/Users/models/user");
const User = userModel.User;
const { getDefaultMissionsViewing } = require("../../backend/Users/models/userdefaults");
const siteAccess = require("../../../../API/permissions/siteAccess");
const providers = require("../../../../API/permissions/providers");
const policy = require("../../../../API/permissions/policy");
const bindings = require("../../../../API/permissions/bindings");
const setupCode = require("../../../../API/permissions/setupCode");
const { LongTermTokens } = require("../../backend/LongTermToken/models/longtermtokens");
const { AuthIdentity } = require("../../../../API/permissions/models");
// Required lazily: connections/routes loads the provider registry, which loads this file
const sameOriginOnly = (req, res, next) => require("../../../../API/connections/routes").sameOriginOnly(req, res, next);

// Same message whether the username or the email is taken
const SIGNUP_UNAVAILABLE =
  "Failed to sign up. The username or email may be invalid or already in use.";

// Ends every session of a user, e.g. after their password is reset
function endSessionsOf(userId) {
  return sequelize
    .query(`DELETE FROM "session" WHERE sess->>'uid' = :uid`, {
      replacements: { uid: String(userId) },
    })
    .then((res) => {
      require("../../../../API/permissions/principal").invalidate();
      return res;
    });
}

function isStrongPassword(password) {
  const minLength = 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  return (
    password.length >= minLength &&
    hasUpper &&
    hasLower &&
    hasNumber &&
    hasSymbol
  );
}

// Revokes the account's long-term tokens, e.g. after its password is reset
async function revokeTokensOf(userId) {
  await LongTermTokens.update(
    { revoked_at: new Date() },
    { where: { created_by_user_id: userId, revoked_at: null } }
  );
  const rows = await LongTermTokens.findAll({
    where: { created_by_user_id: userId, token: { [Op.notLike]: "unusable\\_%" } },
    attributes: ["id"],
  });
  for (const r of rows)
    await LongTermTokens.update({ token: unusableLegacyToken() }, { where: { id: r.id } });
}

function mountLocalRoutes(router) {
// Setup stays open until a SuperAdmin exists, so an LDAP or proxy user signing in first can't close it
router.post("/has", authorize.public("login and account self-service"), function (req, res, next) {
  bindings
    .superAdminUserIds()
    .then((ids) => {
      res.send({ status: "success", has: ids.length !== 0 });
    })
    .catch((err) => {
      res.send({ status: "failure" });
    });
});

router.post("/first_signup", signupLimiter, authorize.public("login and account self-service"), function (req, res, next) {
  if (!req.body.password || !isStrongPassword(req.body.password)) {
    res.send({
      status: "failure",
      message:
        "Password is not strong enough. Must be at least 8 characters long and contain at least: 1 uppercase letter, 1 lowercase letter, 1 number and 1 symbol.",
    });
    return;
  }

  bindings
    .superAdminUserIds()
    .then((ids) => {
      if (ids.length === 0) {
        setupCode.ensure();
        if (!setupCode.consume(req.body.setup_code)) {
          logger("warn", "First account sign-up rejected: wrong or missing setup code.", req.originalUrl, req);
          res.send({
            status: "failure",
            message: "Invalid setup code (see the server log).",
          });
          return null;
        }
        // Define a new user
        let firstUser = {
          username: req.body.username,
          email: null,
          password: req.body.password,
          token: null,
        };

        User.create(firstUser)
          .then(async (created) => {
            await bindings.seedNewUser(created.id, { superadmin: true });
            res.send({ status: "success", message: "Successfully signed up" });
            return null;
          })
          .catch((err) => {
            // The code was consumed; issue a fresh one for the next attempt
            setupCode.ensure();
            res.send({ status: "failure", message: "Failed to sign up" });
            return null;
          });
      } else {
        setupCode.clear();
        res.send({ status: "failure", message: "Permission denied" });
        return null;
      }
      return null;
    })
    .catch((err) => {
      res.send({ status: "failure", message: "Validation error" });
      return null;
    });
});

router.post("/signup", sameOriginOnly, signupLimiter, authorize.public("login and account self-service"), async function (req, res, next) {
  const accountManager = policy.can(req.principal, "accounts.manage");
  // Another process may have linked the first provider account since this one started
  if (!accountManager)
    await providers.refreshProviderAccounts().catch((err) => {
      siteAccess.setProviderAccounts(true);
      logger("error", "Couldn't check for provider-linked accounts; visitor sign-up stays closed until a check succeeds (at the next sign-up attempt, account deletion or restart).", "signup", req, err);
    });
  const selfSignup = siteAccess.selfSignupAllowed();
  if (!accountManager && !selfSignup) {
    res.send({
      status: "failure",
      message: "Currently only administrators may create accounts.",
    });
    return;
  }
  if (req.body && Object.prototype.hasOwnProperty.call(req.body, "missions_viewing")) {
    res.send({ status: "failure", message: "missions_viewing is no longer accepted: send viewing." });
    return;
  }

  // With admins-only local login, only an admin reaches here and stays signed in as themselves
  // Account managers creating someone else's account stay signed in as themselves
  const skipLogin =
    req.body.skipLogin === true || siteAccess.localAdminsOnly() || accountManager;

  if (req.body.username == null || req.body.username == "") {
    res.send({
      status: "failure",
      message: "Username must be set.",
    });
    return;
  }

  if (providers.reservedUsername(req.body.username)) {
    res.send({
      status: "failure",
      message: "That username is reserved.",
    });
    return;
  }
  if (providers.unsafeUsername(req.body.username)) {
    res.send({ status: "failure", message: "Usernames can't contain commas, < > \" ` \\ or control characters." });
    return;
  }

  if (!isStrongPassword(req.body.password)) {
    res.send({
      status: "failure",
      message:
        "Password is not strong enough. Must be at least 8 characters long and contain at least: 1 uppercase letter, 1 lowercase letter, 1 number and 1 symbol.",
    });
    return;
  }

  // Define a new user
  let newUser = {
    username: req.body.username,
    email: req.body.email == "" ? null : req.body.email,
    password: req.body.password,
    token: null,
  };

  // Make sure no account has this username, in any case or Unicode form
  providers
    .usernameTaken(newUser.username)
    .then(async (user) => {
      if (user == null) {
        // SuperAdmins may override the site default for what the new account can view
        let missionsViewing;
        if (
          policy.isSuperAdmin(req.principal) &&
          req.body.hasOwnProperty("viewing") &&
          (req.body.viewing === null || Array.isArray(req.body.viewing))
        ) {
          missionsViewing =
            req.body.viewing == null ? null : req.body.viewing.filter((m) => typeof m === "string");
        } else {
          missionsViewing = await getDefaultMissionsViewing().catch((err) => {
            logger("error", "Failed to read the default viewing missions for a new account.", req.originalUrl, req, err);
            return null;
          });
        }
        User.create(newUser)
          .then(async (created) => {
            await bindings.seedNewUser(created.id, {
              missionsViewing,
            });
            // Just make the account -- don't also login
            if (skipLogin === true) {
              logger(
                "info",
                req.body.username + " signed up.",
                req.originalUrl,
                req
              );
              res.send({
                status: "success",
                username: req.body.username,
                token: null,
                groups: [],
              });
              return null;
            }

            // Otherwise login too
            clearLoginSession(req);
            req.session.regenerate((err) => {
              // Save the user's info in the session
              req.session.user = created.username;
              req.session.uid = created.id;
              req.session.token = crypto.randomBytes(128).toString("hex");

              User.update(
                {
                  token: req.session.token,
                },
                {
                  where: {
                    id: created.id,
                    username: created.username,
                  },
                }
              )
                .then(() => {
                  logger(
                    "info",
                    req.body.username + " signed up.",
                    req.originalUrl,
                    req
                  );
                  res.send({
                    status: "success",
                    username: created.username,
                    token: req.session.token,
                    groups: getUserGroups(created.username, req.leadGroupName),
                  });
                  return null;
                })
                .catch((err) => {
                  logger(
                    "error",
                    "Only partially signed up.",
                    req.originalUrl,
                    req,
                    err
                  );
                  res.send({
                    status: "failure",
                    message: "Only partially signed up. Try logging in.",
                  });
                  return null;
                });
              return null;
            });
            return null;
          })
          .catch((err) => {
            logger(
              "error",
              "Failed to sign up. Email might be invalid or already in use.",
              req.originalUrl,
              req,
              err
            );
            res.send({ status: "failure", message: SIGNUP_UNAVAILABLE });
            return null;
          });
      } else {
        res.send({ status: "failure", message: SIGNUP_UNAVAILABLE });
      }
      return null;
    })
    .catch((err) => {
      logger("error", "Failed to sign up.", req.originalUrl, req, err);
      res.send({ status: "failure", message: "Failed to sign up." });
    });
  return null;
});

/**
 * User login
 */
// Refuses posts from other sites (login CSRF), also at the /api/users/login alias the login forms use
// The account limiter counts the name the handler signs in with, so a saved login's (MMGISUser cookie) is
// resolved first; a non-string name (["admin"], username[]=) would match the account but skip the limiter
function loginUsername(req, res, next) {
  if (!req.body) req.body = {};
  if (req.body.username == null || req.body.username === "") {
    try {
      const saved = JSON.parse(String(req.cookies.MMGISUser || "").replace(/}undefined$/, "}"));
      if (saved && typeof saved.username === "string") req.body.username = saved.username;
    } catch (err) {}
  }
  if (req.body.username != null && typeof req.body.username !== "string")
    return res.status(400).send({ status: "failure", message: "Invalid username or password." });
  next();
}

router.post("/login", sameOriginOnly, loginUsername, authLimiter, accountLimiter, authorize.public("login and account self-service"), function (req, res) {
  let MMGISUser;
  try {
    let userCookie = req.cookies.MMGISUser;
    if (typeof userCookie === "string" && userCookie.endsWith("}undefined"))
      userCookie = userCookie.substring(0, userCookie.length - 9);

    MMGISUser = userCookie ? JSON.parse(userCookie) : false;
  } catch (err) {
    res.send({ status: "failure", message: "Malformed MMGISUser cookie." });
    return null;
  }

  // Page-load check from a browser already signed in through another provider:
  // report that sign-in rather than looking for a saved local login
  if (req.body.useToken) {
    const provider = req.session.provider || (req.identity && req.identity.provider);
    const p = req.principal;
    if (provider && provider !== "local" && p && p.authenticated && p.kind !== "token") {
      res.send({
        status: "success",
        username: p.username || req.user,
        provider,
        perRequest: !req.session.provider,
        logoutUrl: providers.logoutUrl(provider),
        groups: req.groups ? Object.keys(req.groups) : [],
      });
      return null;
    }
  }

  // Password and saved logins are only for sites that use the local provider
  if (!siteAccess.hasProvider("local")) {
    res.send({ status: "failure", message: "Local login is not enabled on this site." });
    return null;
  }

  // Token-based re-authentication (page reload): verify the token in the DB
  // and refresh session data in-place. Session regeneration and token rotation
  // are intentionally skipped to preserve multi-tab compatibility.
  if (req.body.useToken && MMGISUser) {
    if (MMGISUser.token == null) {
      res.send({ status: "failure", message: "Bad token." });
      return null;
    }
    User.findOne({
      where: {
        username: MMGISUser.username,
        token: MMGISUser.token,
      },
      attributes: ["id", "username", "email"],
    })
      .then((user) => {
        if (!user) {
          res.send({ status: "failure", message: "Bad token." });
        } else {
          const signIn = () => {
            req.session.user = user.username;
            req.session.uid = user.id;
            // A saved local login is a local login, whatever signed this session in before
            delete req.session.provider;
            if (!req.session.token) {
              req.session.token = MMGISUser.token;
            }
            req.session.save(() => {
              res.send({
                status: "success",
                username: user.username,
                token: req.session.token,
                groups: getUserGroups(user.username, req.leadGroupName),
                additional:
                  process.env.THIRD_PARTY_COOKIES === "true"
                    ? `; SameSite=None;${
                        process.env.NODE_ENV === "production" ? " Secure" : ""
                      }`
                    : "",
              });
            });
          };
          return localLoginRefusal(user.id).then((refusal) => {
            if (refusal) return sendRefusal(req, res, user, refusal);
            // A session that is not already this user's gets a new id
            if (String(req.session.uid) === String(user.id)) signIn();
            else
              req.session.regenerate((err) => {
                if (err) res.send({ status: "failure", message: "Bad token." });
                else signIn();
              });
          });
        }
        return null;
      })
      .catch((err) => {
        res.send({ status: "failure", message: "Bad token." });
      });
    return null;
  }

  // Credential-based login: regenerate the session to prevent session fixation
  clearLoginSession(req);

  req.session.regenerate((err) => {
    let username = req.body.username || (MMGISUser ? MMGISUser.username : null);

    if (username == null) {
      res.send({ status: "failure", message: "No username provided." });
      return;
    }

    User.findOne({
      where: {
        username: username,
      },
      attributes: ["id", "username", "email", "password"],
    })
      .then((user) => {
        if (!user) {
          res.locals.loginFailed = true;
          bcrypt.compare(String(req.body.password || ""), NO_ACCOUNT_HASH, () =>
            res.send({
              status: "failure",
              message: "Invalid username or password.",
            })
          );
        } else {
          function pass(err, result, again) {
            if (result) {
              // Save the user's info in the session
              req.session.user = user.username;
              req.session.uid = user.id;
              req.session.token = crypto.randomBytes(128).toString("hex");

              User.update(
                {
                  token: req.session.token,
                },
                {
                  where: {
                    id: user.id,
                    username: user.username,
                  },
                }
              )
                .then(() => {
                  req.session.save(() => {
                    res.send({
                      status: "success",
                      username: user.username,
                      token: req.session.token,
                      groups: getUserGroups(user.username, req.leadGroupName),
                      additional:
                        process.env.THIRD_PARTY_COOKIES === "true"
                          ? `; SameSite=None;${
                              process.env.NODE_ENV === "production"
                                ? " Secure"
                                : ""
                            }`
                          : "",
                    });
                  });
                  return;
                })
                .catch((err) => {
                  res.send({ status: "failure", message: "Login failed." });
                  return;
                });
              return;
            } else {
              res.locals.loginFailed = true;
              res.send({
                status: "failure",
                message: "Invalid username or password.",
              });
              return;
            }
          }

          bcrypt.compare(req.body.password, user.password, (err, result, again) => {
            if (!result) return pass(err, result, again);
            localLoginRefusal(user.id)
              .then((refusal) =>
                refusal ? sendRefusal(req, res, user, refusal) : pass(err, result, again)
              )
              .catch(() => res.send({ status: "failure", message: "Login failed." }));
          });
          return null;
        }
        return null;
      })
      .catch((err) => {
        res.send({ status: "failure", message: "Login failed." });
      });
  });
  return null;
});

router.post("/resetPassword", resetLimiter, authorize.public("login and account self-service"), function (req, res) {
  let username = req.body.username;
  let password = req.body.password;
  let resetToken = req.body.resetToken;

  if (username == null || username == "") {
    res.send({ status: "failure", message: "Missing username." });
  } else if (password == null || password == "") {
    res.send({ status: "failure", message: "Missing password." });
  } else if (resetToken == null || resetToken == "") {
    res.send({ status: "failure", message: "Missing resetToken." });
  } else if (!isStrongPassword(password)) {
    res.send({
      status: "failure",
      message:
        "Password is not strong enough. Must be at least 8 characters long and contain at least: 1 uppercase letter, 1 lowercase letter, 1 number and 1 symbol.",
    });
  } else {
    User.findOne({
      where: {
        username: username,
        reset_token: resetToken,
      },
      attributes: [
        "id",
        "username",
        "email",
        "password",
        "reset_token",
        "reset_token_expiration",
        "token",
      ],
    })
      .then(async (user) => {
        // Accounts created by a login provider sign in through it, never with a local password
        if (user && (await AuthIdentity.count({ where: { user_id: user.id, provider: { [Op.in]: providers.enabledProviders().map((p) => p.id) } } })) > 0) {
          res.send({ status: "failure", message: "This account signs in through its login provider." });
          return null;
        }
        if (user) {
          if (
            user.reset_token_expiration == null ||
            Date.now() >= user.reset_token_expiration
          ) {
            res.send({
              status: "failure",
              message: `Password reset time expired.`,
            });
          } else {
            user.password = password;
            user.reset_token = null;
            user.reset_token_expiration = null;
            // Signs out saved logins (MMGISUser cookie) along with open sessions below
            user.token = null;

            // A reset revokes the account's long-term tokens first, so a failure changes nothing.
            // using user.save() so that the beforeUpdate hook gets triggered (User.update() doesn't trigger it)
            revokeTokensOf(user.id)
              .then(() => user.save())
              .then(() =>
                endSessionsOf(user.id).catch((err) =>
                  logger(
                    "error",
                    `Failed to end sessions after password reset for user: ${username}`,
                    req.originalUrl,
                    req,
                    err
                  )
                )
              )
              .then(() => {
                res.send({
                  status: "success",
                  message: `Successfully reset password for user: ${username}`,
                });
              })
              .catch((err) => {
                logger(
                  "error",
                  `Failed to reset password for user: ${username}`,
                  req.originalUrl,
                  req,
                  err
                );
                res.send({
                  status: "failure",
                  message: `Failed to reset password for user: ${username}`,
                });
              });
          }
        } else {
          res.send({
            status: "failure",
            message: `Invalid username or reset token.`,
          });
        }
        return null;
      })
      .catch((err) => {
        logger("error", "Password reset failed.", req.originalUrl, req, err);
        res.send({ status: "failure", message: "Password reset failed." });
        return null;
      });
  }
});

}

const getUserGroups = (user, leadGroupName) => providers.leadGroups(user, leadGroupName);

function clearLoginSession(req) {
  req.session.user = "guest";
  req.session.uid = null;
  req.session.token = null;
  delete req.session.provider;
  // The proxy identity websocket upgrades fall back to; the next proxied request saves it again
  delete req.session.proxyIdentity;
}

module.exports = { mountLocalRoutes, getUserGroups, clearLoginSession, localLoginRefusal };
