// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

// Implementation of the API backend for bookings

const { DynamoDB } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocument } = require("@aws-sdk/lib-dynamodb");
const { metricScope } = require("aws-embedded-metrics");
const uuid = require("uuid");
ddbClient = new DynamoDB({});

// Check if code is running in SAM Local environment and disable X-Ray in such case
if (!process.env.AWS_SAM_LOCAL) {
  const AWSXRay = require("aws-xray-sdk-core");
  ddbClient = AWSXRay.captureAWSv3Client(new DynamoDB({}));
}

const dynamo = DynamoDBDocument.from(ddbClient);
const tableName = process.env.BOOKINGS_TABLE;

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
  }
}

const isConditionalCheckFailure = (err) => err && err.name === 'ConditionalCheckFailedException';

// Returns the caller's verified Cognito 'sub', set by the Lambda authorizer in its
// context (see authorizer.js). It must match the userid in the path. Handlers use the
// returned value, never the path, as the identity for ownership checks.
const requireCaller = (event) => {
  const authorizer = event.requestContext && event.requestContext.authorizer;
  const callerId = authorizer && authorizer.lambda && authorizer.lambda.userId;
  if (!callerId || callerId !== (event.pathParameters && event.pathParameters.userid)) {
    throw new HttpError(403, 'Forbidden');
  }
  return callerId;
};

exports.handler = metricScope(metrics => async (event, context) => {
  let body;
  let statusCode = 200;
  const headers = {
    "Content-Type": "application/json"
  };

  // Initialize putting common business metrics using EMF
  var metricPayload = {}
  metrics.putDimensions({ Service: "Bookings" });
  metrics.putMetric("ProcessedBookings", 1, "Count");
  metrics.setProperty("requestId", event.requestContext.requestId);
  metrics.setProperty("routeKey", event.routeKey);

  try {
    let callerId;
    switch (event.routeKey) {
      // Get bookings for resource
      case "GET /locations/{locationid}/resources/{resourceid}/bookings":
        // add business metrics for the route
        metricPayload.operation = "GET";
        metricPayload.locationid = event.pathParameters.locationid;
        metricPayload.resourceid = event.pathParameters.resourceid;
        // get data from the database
        body = await dynamo.query({
          TableName: tableName,
          IndexName: "bookingsByResourceByTimeGSI",
          KeyConditionExpression: "resourceid = :resourceid",
          ExpressionAttributeValues: {
            ':resourceid': event.pathParameters.resourceid
          }
        });
        break;
      // Get bookings for user
      case "GET /users/{userid}/bookings":
        callerId = requireCaller(event);
        // add business metrics for the route
        metricPayload.operation = "GET";
        metricPayload.userid = callerId;
        // get data from the database
        body = await dynamo.query({
          TableName: tableName,
          IndexName: "useridGSI",
          KeyConditionExpression: "userid = :userid",
          ExpressionAttributeValues: {
            ':userid': callerId
          }
        });
        break;
      // Booking CRUD operations
      case "GET /users/{userid}/bookings/{bookingid}":
        callerId = requireCaller(event);
        // add business metrics for the route
        metricPayload.operation = "GET";
        metricPayload.bookingid = event.pathParameters.bookingid;
        metricPayload.userid = callerId;
        // get data from the database
        body = await dynamo
          .get({
            TableName: tableName,
            Key: {
              bookingid: event.pathParameters.bookingid
            }
          });
        // Another user's booking gets the same response as a booking that does not
        // exist, so callers cannot tell whether a bookingid is in use.
        if (body.Item && body.Item.userid !== callerId) {
          delete body.Item;
        }
        break;
      case "DELETE /users/{userid}/bookings/{bookingid}":
        callerId = requireCaller(event);
        // add business metrics for the route
        metricPayload.operation = "DELETE";
        metricPayload.bookingid = event.pathParameters.bookingid;
        metricPayload.userid = callerId;
        // delete item in the database, only if it belongs to the caller. This also
        // fails for bookings that do not exist.
        try {
          await dynamo
            .delete({
              TableName: tableName,
              Key: {
                bookingid: event.pathParameters.bookingid
              },
              ConditionExpression: "userid = :userid",
              ExpressionAttributeValues: {
                ':userid': callerId
              }
            });
        } catch (err) {
          if (isConditionalCheckFailure(err)) {
            throw new HttpError(404, 'Item not found');
          }
          throw err;
        }
        body = {};
        break;
      case "PUT /users/{userid}/bookings":
        callerId = requireCaller(event);
        let requestJSON = JSON.parse(event.body);
        // generate unique random (v4) id if it isn't present in the request
        let id = requestJSON.bookingid || uuid.v4();
        let newitem = {
          bookingid: id,
          userid: callerId,
          resourceid: requestJSON.resourceid,
          starttimeepochtime: requestJSON.starttimeepochtime,
          timestamp: new Date().toISOString()
        }
        // add business metrics for the route
        metricPayload.operation = "PUT";
        metricPayload.bookingid = id;
        metricPayload.userid = callerId;
        // update the database. A caller-supplied bookingid may only create a new
        // booking or update one the caller already owns, never overwrite another
        // user's booking.
        try {
          await dynamo
            .put({
              TableName: tableName,
              Item: newitem,
              ConditionExpression: "attribute_not_exists(bookingid) OR userid = :userid",
              ExpressionAttributeValues: {
                ':userid': callerId
              }
            });
        } catch (err) {
          if (isConditionalCheckFailure(err)) {
            throw new HttpError(404, 'Item not found');
          }
          throw err;
        }
        body = newitem;
        break;
      default:
        throw new Error(`Unsupported route: "${event.routeKey}"`);
    }
  } catch (err) {
    statusCode = err instanceof HttpError ? err.statusCode : 400;
    body = err.message;
    console.error(err.message);
  } finally {
    // Add route specific business metrics
    metrics.setProperty("Payload", metricPayload);
    body = JSON.stringify(body);
  }

  return {
    statusCode,
    body,
    headers
  };
});
