// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

const lambda = require('../../../src/api/bookings.js');
const { DynamoDBDocument } = require('@aws-sdk/lib-dynamodb');
const mockdate = require('mockdate');

// Mock uuid
const uuidvalue = 'f8216640-91a2-11eb-8ab9-57aa454facef'
jest.mock('uuid', () => ({ v4: () =>  uuidvalue}));

// requestContext.authorizer as set by the Lambda authorizer's context for HTTP APIs
const authorizerFor = (userId) => ({ lambda: { userId } });

const conditionalCheckFailed = () => Object.assign(new Error('The conditional request failed'), { name: 'ConditionalCheckFailedException' });

// This includes all tests for locations handler 
describe('Test bookings handler', () => {
    let scanSpy, getSpy, deleteSpy, querySpy, putSpy;

    // Test one-time setup and teardown, see more in https://jestjs.io/docs/en/setup-teardown 
    beforeAll(() => {
        // Mock dynamodb methods
        // https://jestjs.io/docs/en/jest-object.html#jestspyonobject-methodname 
        scanSpy = jest.spyOn( DynamoDBDocument.prototype, 'scan');
        querySpy = jest.spyOn(DynamoDBDocument.prototype, 'query');
        getSpy = jest.spyOn(DynamoDBDocument.prototype, 'get');
        putSpy = jest.spyOn(DynamoDBDocument.prototype, 'put');
        deleteSpy = jest.spyOn(DynamoDBDocument.prototype, 'delete');

        // Mock other functions
        mockdate.set(1600000000000)
       
    });

    // Clean up mocks 
    afterAll(() => {
        scanSpy.mockRestore();
        getSpy.mockRestore();
        putSpy.mockRestore();
        deleteSpy.mockRestore();
        querySpy.mockRestore();
        mockdate.reset();
    });

    it('should return list of bookings for the user', async () => {
        const items = {
            "Items": [
                {
                    "bookingid": "15f5c040-933c-11eb-ae5f-13d2a94dc9c8",
                    "resourceid": "f8216640-91a2-11eb-8ab9-57aa454facef",
                    "userid": "123456",
                    "timestamp": "2021-04-01T22:46:24.068Z"
                }
            ],
            "Count": 1,
            "ScannedCount": 1
        };

        // Return the specified value whenever the spied function is called 
        querySpy.mockReturnValue(items);

        const event = {
            "routeKey": "GET /users/{userid}/bookings",
            "rawPath": "/users/123456/bookings",
            "requestContext": {
                "requestId":"e0GDshQXoAMEJug=",
                "authorizer": authorizerFor("f8216640-91a2-11eb-8ab9-57aa454facef")
            },
            "pathParameters": {
                "userid": "f8216640-91a2-11eb-8ab9-57aa454facef"
            }
        }

        // Invoke Lambda handler 
        const result = await lambda.handler(event);

        const expectedResult = {
            statusCode: 200,
            body: JSON.stringify(items),
            headers: {
                "Content-Type": "application/json"
            }
        };

        // Compare the result with the expected result 
        expect(result).toEqual(expectedResult);
    });

    it('should return list of bookings for the resource', async () => {
        const items = {
            "Items": [
                {
                    "bookingid": "b4c755b0-933e-11eb-bbca-998fedd8816f",
                    "starttimeepochtime": 1617278400,
                    "resourceid": "f8216640-91a2-11eb-8ab9-57aa454facef",
                    "userid": "123456",
                    "timestamp": "2021-04-01T23:05:09.515Z"
                }
            ],
            "Count": 1,
            "ScannedCount": 1
        };

        // Return the specified value whenever the spied function is called 
        querySpy.mockReturnValue(items);

        const event = {
            "routeKey": "GET /locations/{locationid}/resources/{resourceid}/bookings",
            "rawPath": "/locations/31a9f940-917b-11eb-9054-67837e2c40b0/resources/f8216640-91a2-11eb-8ab9-57aa454facef/bookings",
            "requestContext": {
                "requestId":"e0GDshQXoAMEJug="
            },
            "pathParameters": {
                "locationid": "31a9f940-917b-11eb-9054-67837e2c40b0",
                "resourceid":"f8216640-91a2-11eb-8ab9-57aa454facef"
            }
        }

        // Invoke Lambda handler 
        const result = await lambda.handler(event);

        const expectedResult = {
            statusCode: 200,
            body: JSON.stringify(items),
            headers: {
                "Content-Type": "application/json"
            }
        };

        // Compare the result with the expected result 
        expect(result).toEqual(expectedResult);
    });

    it('should return single booking for valid ID', async () => {
        const item = {
            "Item": {
                "bookingid": "15f5c040-933c-11eb-ae5f-13d2a94dc9c8",
                "resourceid": "f8216640-91a2-11eb-8ab9-57aa454facef",
                "userid": "123456",
                "timestamp": "2021-04-01T22:46:24.068Z"
            }
        };

        // Return the specified value whenever the spied function is called 
        getSpy.mockReturnValue(item);

        const event = {
            "routeKey": "GET /users/{userid}/bookings/{bookingid}",
            "rawPath": "/users/123456/bookings/15f5c040-933c-11eb-ae5f-13d2a94dc9c8",
            "requestContext": {
                "requestId":"e0GDshQXoAMEJug=",
                "authorizer": authorizerFor("123456")
            },
            "pathParameters": {
                "userid": "123456",
                "bookingid": "15f5c040-933c-11eb-ae5f-13d2a94dc9c8"
            }
        }

        // Invoke Lambda handler 
        const result = await lambda.handler(event);

        const expectedResult = {
            statusCode: 200,
            body: JSON.stringify(item),
            headers: {
                "Content-Type": "application/json"
            }
        };

        // Compare the result with the expected result 
        expect(result).toEqual(expectedResult);
    });

    it('should return empty result for invalid booking ID', async () => {
        const item = {};

        // Return the specified value whenever the spied function is called 
        getSpy.mockReturnValue(item);

        const event = {
            "routeKey": "GET /users/{userid}/bookings/{bookingid}",
            "rawPath": "/users/123456/bookings/246396e0-9308-11eb-87e3-8f538c287000",
            "requestContext": {
                "requestId":"e0GDshQXoAMEJug=",
                "authorizer": authorizerFor("123456")
            },
            "pathParameters": {
                "userid": "123456",
                "bookingid": "246396e0-9308-11eb-87e3-8f538c287000"
            }
        }

        // Invoke Lambda handler 
        const result = await lambda.handler(event);

        const expectedResult = {
            statusCode: 200,
            body: JSON.stringify(item),
            headers: {
                "Content-Type": "application/json"
            }
        };

        // Compare the result with the expected result 
        expect(result).toEqual(expectedResult);
    });

    it('should add new booking for the user', async () => {
        const item = {};

        // Return the specified value whenever the spied function is called 
        putSpy.mockReturnValue(item);

        const event = {
            "routeKey": "PUT /users/{userid}/bookings",
            "rawPath": "/users/123456/bookings",
            "body": "{\"resourceid\":\"f8216640-91a2-11eb-8ab9-57aa454facef\",\"starttimeepochtime\":1617278400}",
            "requestContext": {
                "requestId":"e0GDshQXoAMEJug=",
                "authorizer": authorizerFor("123456")
            },
            "pathParameters": {
                "userid": "123456"
            }
        }

        requestJSON = JSON.parse(event.body);
        const newItem = {
            bookingid: uuidvalue,
            userid: event.pathParameters.userid,
            resourceid: requestJSON.resourceid,
            starttimeepochtime: requestJSON.starttimeepochtime,
            timestamp: new Date().toISOString()
        }

        // Invoke Lambda handler 
        const result = await lambda.handler(event);
        const expectedNewItemResult = {
            statusCode: 200,
            body: JSON.stringify(newItem),
            headers: {
                "Content-Type": "application/json"
            }
        };

        // Compare the result with the expected result 
        expect(result).toEqual(expectedNewItemResult);
        expect(putSpy).toHaveBeenLastCalledWith(expect.objectContaining({
            ConditionExpression: "attribute_not_exists(bookingid) OR userid = :userid",
            ExpressionAttributeValues: { ':userid': '123456' }
        }));
    });

    it('should delete booking by ID', async () => {
        const deleteItem = {};

        // Return the specified value whenever the spied function is called 
        deleteSpy.mockReturnValue(deleteItem);

        const event = {
            "routeKey": "DELETE /users/{userid}/bookings/{bookingid}",
            "rawPath": "/users/123456/resources/246396e0-9308-11eb-87e3-8f538c287000",
            "requestContext": {
                "requestId":"e0GDshQXoAMEJug=",
                "authorizer": authorizerFor("123456")
            },
            "pathParameters": {
                "userid": "123456",
                "bookingid": "246396e0-9308-11eb-87e3-8f538c287000"
            }
        }

        // Invoke Lambda handler 
        const result = await lambda.handler(event);

        const expectedDeletionResult = {
            statusCode: 200,
            body: JSON.stringify(deleteItem),
            headers: {
                "Content-Type": "application/json"
            }
        };

        // Compare the result with the expected result 
        expect(result).toEqual(expectedDeletionResult);
        expect(deleteSpy).toHaveBeenLastCalledWith(expect.objectContaining({
            Key: { bookingid: '246396e0-9308-11eb-87e3-8f538c287000' },
            ConditionExpression: "userid = :userid",
            ExpressionAttributeValues: { ':userid': '123456' }
        }));
    });

    describe('object level authorization', () => {
        const bookingid = '15f5c040-933c-11eb-ae5f-13d2a94dc9c8';
        const userEvent = (routeKey, userid, authorizer, extra = {}) => ({
            routeKey,
            requestContext: { requestId: 'e0GDshQXoAMEJug=', ...(authorizer ? { authorizer } : {}) },
            pathParameters: { userid, ...(routeKey.includes('{bookingid}') ? { bookingid } : {}) },
            ...extra
        });

        it('should not return another user\'s booking through your own path', async () => {
            getSpy.mockReturnValue({
                Item: { bookingid, resourceid: 'f8216640-91a2-11eb-8ab9-57aa454facef', userid: 'victim-user', timestamp: '2021-04-01T22:46:24.068Z' }
            });

            const result = await lambda.handler(userEvent('GET /users/{userid}/bookings/{bookingid}', 'attacker-user', authorizerFor('attacker-user')));

            // Same response as a booking that does not exist
            expect(result.statusCode).toBe(200);
            expect(JSON.parse(result.body)).toEqual({});
            expect(result.body).not.toContain('victim-user');
        });

        it('should return 404 when deleting another user\'s booking through your own path', async () => {
            deleteSpy.mockRejectedValueOnce(conditionalCheckFailed());

            const result = await lambda.handler(userEvent('DELETE /users/{userid}/bookings/{bookingid}', 'attacker-user', authorizerFor('attacker-user')));

            expect(result.statusCode).toBe(404);
            expect(deleteSpy).toHaveBeenLastCalledWith(expect.objectContaining({
                ConditionExpression: "userid = :userid",
                ExpressionAttributeValues: { ':userid': 'attacker-user' }
            }));
        });

        it('should return 404 when overwriting another user\'s booking with a bookingid in the body', async () => {
            putSpy.mockRejectedValueOnce(conditionalCheckFailed());

            const result = await lambda.handler(userEvent('PUT /users/{userid}/bookings', 'attacker-user', authorizerFor('attacker-user'), {
                body: JSON.stringify({ bookingid, resourceid: 'f8216640-91a2-11eb-8ab9-57aa454facef', starttimeepochtime: 1617278400 })
            }));

            expect(result.statusCode).toBe(404);
            expect(putSpy).toHaveBeenLastCalledWith(expect.objectContaining({
                Item: expect.objectContaining({ bookingid, userid: 'attacker-user' }),
                ConditionExpression: "attribute_not_exists(bookingid) OR userid = :userid"
            }));
        });

        it('should return 400 when DynamoDB fails for another reason', async () => {
            deleteSpy.mockRejectedValueOnce(new Error('Service unavailable'));

            const result = await lambda.handler(userEvent('DELETE /users/{userid}/bookings/{bookingid}', '123456', authorizerFor('123456')));

            expect(result.statusCode).toBe(400);
        });

        const userRoutes = [
            'GET /users/{userid}/bookings',
            'GET /users/{userid}/bookings/{bookingid}',
            'PUT /users/{userid}/bookings',
            'DELETE /users/{userid}/bookings/{bookingid}',
        ];

        it.each(userRoutes)('should return 403 for %s without an authenticated caller', async (routeKey) => {
            [getSpy, querySpy, putSpy, deleteSpy].forEach(spy => spy.mockClear());

            const result = await lambda.handler(userEvent(routeKey, '123456', undefined, { body: '{}' }));

            expect(result.statusCode).toBe(403);
            [getSpy, querySpy, putSpy, deleteSpy].forEach(spy => expect(spy).not.toHaveBeenCalled());
        });

        it.each(userRoutes)('should return 403 for %s when the caller does not match the path', async (routeKey) => {
            [getSpy, querySpy, putSpy, deleteSpy].forEach(spy => spy.mockClear());

            const result = await lambda.handler(userEvent(routeKey, 'victim-user', authorizerFor('attacker-user'), { body: '{}' }));

            expect(result.statusCode).toBe(403);
            [getSpy, querySpy, putSpy, deleteSpy].forEach(spy => expect(spy).not.toHaveBeenCalled());
        });
    });

});
