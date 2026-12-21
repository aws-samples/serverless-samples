import { util } from '@aws-appsync/utils';

// Keep in sync with the UserPoolAdminGroupName template parameter
const UserPoolAdminGroupName = "apiAdmins";

function isAdmin(identity) {
  var admin = false;
  if (identity.claims["cognito:groups"]) {
    for (var group in identity.claims["cognito:groups"]) {
      if (identity.claims["cognito:groups"][group] == UserPoolAdminGroupName) {
        admin = true;
      }
    }
  }
  return admin;
}

export function request(ctx) {
  const key = { bookingid: ctx.args.bookingid }
  return {
    operation: 'GetItem',
    key: util.dynamodb.toMapValues(key),
  };
}

export function response(ctx) {
  const { error, result } = ctx;
  if (error) {
    return util.appendError(error.message, error.type, result);
  }
  // bookingids are global. Only the owner and administrators can read a booking,
  // anyone else gets the same response as for a booking that does not exist.
  if (result && result.userid !== ctx.identity.sub && !isAdmin(ctx.identity)) {
    return null;
  }
  return ctx.result;
}
