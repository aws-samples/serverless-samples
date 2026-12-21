// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0
const { DynamoDB } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocument } = require("@aws-sdk/lib-dynamodb");
const uuid = require("uuid");

let ddbClient;
if (process.env.NODE_ENV != 'test') {
    const AWSXRay = require("aws-xray-sdk");
    ddbClient = AWSXRay.captureAWSv3Client(new DynamoDB({}));;
}
else {
    ddbClient = new DynamoDB({});
}

const dynamo = DynamoDBDocument.from(ddbClient);
const tableName = process.env.BOOKINGS_TABLE;

class ItemNotFoundError extends Error {
    constructor(params) {
        super(params);
        this.name = 'ItemNotFoundError';
    }
};

exports.ItemNotFoundError = ItemNotFoundError;

exports.getBookingsByResource = async (resourceID) => {
    const response = await dynamo.query({
        TableName: tableName,
        IndexName: "bookingsByResourceByTimeGSI",
        KeyConditionExpression: "resourceID = :resourceID",
        ExpressionAttributeValues: {
          ':resourceID': resourceID
        }
      });

    return response.Items;
};

exports.getBookingsByUser = async (userID) => {
    const response = await dynamo.query({
        TableName: tableName,
        IndexName: "userIDGSI",
        KeyConditionExpression: "userID = :userID",
        ExpressionAttributeValues: {
          ':userID': userID
        }
      });

    return response.Items;
};

// Bookings that belong to another user are reported as not found, so callers cannot
// tell whether a bookingID exists.
const isConditionalCheckFailure = (err) => err && err.name === 'ConditionalCheckFailedException';

exports.getBooking = async (bookingID, userID) => {
    const response = await dynamo.get({ TableName: tableName, Key: { bookingID }});
    if (!response.Item || response.Item.userID !== userID) {
        throw new ItemNotFoundError('Item not found');
    }
    return response.Item;
};

exports.upsertBooking = async (bookingID, userID, resourceID, starttimeepochtime) => {
    const newitem = {
        // Random (v4) IDs, so bookingIDs cannot be predicted from one another
        bookingID: bookingID || uuid.v4(),
        userID,
        resourceID,
        starttimeepochtime,
        timestamp: new Date().toISOString()
    };

    try {
        await dynamo.put({
            TableName: tableName,
            Item: newitem,
            // Never overwrite a booking that belongs to another user
            ConditionExpression: 'attribute_not_exists(bookingID) OR userID = :userID',
            ExpressionAttributeValues: { ':userID': userID }
        });
    }
    catch (err) {
        if (isConditionalCheckFailure(err)) {
            throw new ItemNotFoundError('Item not found');
        }
        throw err;
    }

    return newitem;
};

exports.deleteBooking = async (bookingID, userID) => {
    try {
        return await dynamo.delete({
            TableName: tableName,
            Key: { bookingID },
            // Ownership is checked atomically with the delete. This also fails for
            // bookings that do not exist.
            ConditionExpression: 'userID = :userID',
            ExpressionAttributeValues: { ':userID': userID }
        });
    }
    catch (err) {
        if (isConditionalCheckFailure(err)) {
            throw new ItemNotFoundError('Item not found');
        }
        throw err;
    }
};