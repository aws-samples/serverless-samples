// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

// Implementation of the API backend for locations

const handlers = require('./handlers');
const express = require('express');
const bodyParser = require('body-parser');
const { metricScope, createMetricsLogger } = require("aws-embedded-metrics");
const AWSXRay = require("aws-xray-sdk");

// App
const app = express();
const jsonParser = bodyParser.json()

const logBusinessMetric = metricScope(metrics => function (req, res, next) {
    metrics.putMetric("ProcessedBookings", 1, "Count");
    metrics.setProperty("requestId", req.get('requestId'));
    metrics.setProperty('method', req.method);
    metrics.setProperty("routeKey", req.originalUrl);
    next();
});

// API Gateway sets this header from the Lambda authorizer's principalId, which is the
// caller's verified Cognito 'sub' (see swagger.yaml). The load balancer is internal and
// only reachable through the API Gateway VPC link.
const CALLER_ID_HEADER = 'x-authenticated-user-id';

// Resolves the authenticated caller for /users/:userID/... routes. The caller must be
// present and must match the userID in the path. Handlers use res.locals.callerID,
// never the path, as the identity for ownership checks.
const requireCaller = function (req, res, next) {
    const callerID = req.get(CALLER_ID_HEADER);
    if (!callerID || callerID !== req.params.userID) {
        res.status(403).send('Forbidden');
        return;
    }
    res.locals.callerID = callerID;
    next();
};

app.use(AWSXRay.express.openSegment('bookings-service'));

app.get('/health', (req, res) => {
    res.status(200).send('Ok');
});

app.get('/locations/:locationID/resources/:resourceID/bookings', logBusinessMetric, async (req, res, next) => {
    try {
        const { locationID, resourceID } = req.params;

        // Get bookings
        const bookings = await handlers.getBookingsByResource(resourceID);

        res.json(bookings);
    }
    catch (err) {
        next(err)
    }
});

app.get('/users/:userID/bookings', requireCaller, logBusinessMetric, async (req, res, next) => {
    try {
        const { callerID } = res.locals;

        // Get bookings
        const bookings = await handlers.getBookingsByUser(callerID);

        res.json(bookings);
    }
    catch (err) {
        next(err)
    }
});

app.get('/users/:userID/bookings/:bookingID', requireCaller, logBusinessMetric, async (req, res, next) => {
    try {
        const { bookingID } = req.params;
        const { callerID } = res.locals;

        // Get booking, only if it belongs to the caller
        const resource = await handlers.getBooking(bookingID, callerID);

        res.json(resource);
    }
    catch (err) {
        next(err)
    }
});

app.put('/users/:userID/bookings/:bookingID?', requireCaller, logBusinessMetric, jsonParser, async (req, res, next) => {
    try {
        const { bookingID } = req.params;
        const { callerID } = res.locals;
        const { resourceID, starttimeepochtime} = req.body;

        // Create booking, or update it only if it belongs to the caller
        const booking = await handlers.upsertBooking(bookingID, callerID, resourceID, starttimeepochtime);

        res.status(201).json(booking);
    }
    catch (err) {
        next(err)
    }
});

app.delete('/users/:userID/bookings/:bookingID', requireCaller, logBusinessMetric, async (req, res, next) => {
    try {
        const { bookingID } = req.params;
        const { callerID } = res.locals;

        // Delete booking, only if it belongs to the caller
        await handlers.deleteBooking(bookingID, callerID);

        res.status(200).send();
    }
    catch (err) {
        next(err)
    }
});

app.use(AWSXRay.express.closeSegment());

app.use(function (err, req, res, next) {
    const metricsLogger = createMetricsLogger();
    metricsLogger.putMetric("BookingsErrors", 1, "Count");
    metricsLogger.setProperty("requestId", req.get('requestId'));
    metricsLogger.setProperty('method', req.method);
    metricsLogger.setProperty("routeKey", req.originalUrl);
    metricsLogger.flush();

    console.error(err.stack)
    if (err instanceof handlers.ItemNotFoundError) {
        res.status(404).send(err.message);
    }
    else {
        res.status(500).send('Something broke!')
    }
  })

exports.app = app;