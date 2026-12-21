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
    const values = ctx.args;
    var key = { bookingid: util.autoId() };
    if (ctx.args.bookingid) {
        key = { bookingid: ctx.args.bookingid };
        delete values.bookingid;
    }
    values.timestamp = util.time.nowISO8601();
    values.userid =  ctx.identity.sub;
    var putItem = {
        operation: 'PutItem',
        key: util.dynamodb.toMapValues(key),
        attributeValues: util.dynamodb.toMapValues(values)
    }
    // A caller-supplied bookingid may only create a new booking or update one the
    // caller already owns, never overwrite another user's booking. Administrators
    // have write access to all bookings.
    if (!isAdmin(ctx.identity)) {
        putItem.condition = {
            expression: "attribute_not_exists(bookingid) OR userid = :userid",
            expressionValues: util.dynamodb.toMapValues({ ":userid": ctx.identity.sub })
        }
    }
    return putItem
  }

  export function response(ctx) {
    const { error, result } = ctx;
    if (error) {
      // On a failed condition the result holds the other user's booking, never return it
      if (error.type == "DynamoDB:ConditionalCheckFailedException") {
        return util.appendError("User is not authorized to perform this action.", "Unauthorized", null);
      }
      return util.appendError(error.message, error.type, result);
    }
    return ctx.result;
  }
