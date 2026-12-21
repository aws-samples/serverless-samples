# Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
# SPDX-License-Identifier: MIT-0

import json
import os
from contextlib import contextmanager
from unittest.mock import patch
import boto3
import pytest
from moto import mock_dynamodb

BOOKINGS_MOCK_TABLE_NAME = 'Locations'
UUID_MOCK_VALUE = '13245678-1234-5678-1234-123456789012'


def mock_uuid():
    return UUID_MOCK_VALUE


# Booking owned by the user in the event fixtures
VICTIM_USER_ID = 'bf6dbddc-db2e-4f70-a892-1b165556dede'
VICTIM_BOOKING_ID = '1f290bf0-9be2-11eb-9326-b188c945553f'
VICTIM_RESOURCE_ID = 'f8216640-91a2-11eb-8ab9-57aa454facef'
ATTACKER_USER_ID = 'attacker-user'
USER_ROUTE_EVENTS = [
    'event-get-bookings-by-user.json',
    'event-get-booking-by-id.json',
    'event-put-booking.json',
    'event-delete-booking.json',
]


def load_event(name):
    with open(f'./events/{name}', 'r') as f:
        return json.load(f)


def set_authorizer(apigw_event, user_id):
    """Set the caller the way API Gateway passes the Lambda authorizer context."""
    apigw_event['requestContext']['authorizer'] = {'principalId': user_id, 'userId': user_id}
    return apigw_event


def as_caller(apigw_event, user_id):
    """Make the request as user_id, through user_id's own path."""
    apigw_event['pathParameters']['userid'] = user_id
    return set_authorizer(apigw_event, user_id)


@contextmanager
def setup_test_environment():
    with mock_dynamodb():
        set_up_dynamodb()
        put_data_dynamodb()
        yield


def set_up_dynamodb():
    conn = boto3.client(
        'dynamodb',
        region_name='us-east-1',
        aws_access_key_id='mock',
        aws_secret_access_key='mock',
    )
    conn.create_table(
        TableName=BOOKINGS_MOCK_TABLE_NAME,
        KeySchema=[
            {'AttributeName': 'bookingid', 'KeyType': 'HASH'},
        ],
        AttributeDefinitions=[
            {'AttributeName': 'bookingid', 'AttributeType': 'S'},
            {'AttributeName': 'userid', 'AttributeType': 'S'},
            {'AttributeName': 'resourceid', 'AttributeType': 'S'},
            {'AttributeName': 'starttimeepochtime', 'AttributeType': 'N'}
        ],
        GlobalSecondaryIndexes=[
            {
                'IndexName': 'useridGSI',
                'KeySchema': [
                    {
                        'AttributeName': 'userid',
                        'KeyType': 'HASH'
                    },
                ],
                'Projection': {
                    'ProjectionType': 'ALL'
                },
                'ProvisionedThroughput': {
                    'ReadCapacityUnits': 2,
                    'WriteCapacityUnits': 2
                }
            },
            {
                'IndexName': 'bookingsByResourceByTimeGSI',
                'KeySchema': [
                    {
                        'AttributeName': 'resourceid',
                        'KeyType': 'HASH'
                    },
                    {
                        'AttributeName': 'starttimeepochtime',
                        'KeyType': 'RANGE'
                    },
                ],
                'Projection': {
                    'ProjectionType': 'ALL'
                },
                'ProvisionedThroughput': {
                    'ReadCapacityUnits': 2,
                    'WriteCapacityUnits': 2
                }
            },
            {
                'IndexName': 'bookingsByUserByTimeGSI',
                'KeySchema': [
                    {
                        'AttributeName': 'userid',
                        'KeyType': 'HASH'
                    },
                    {
                        'AttributeName': 'starttimeepochtime',
                        'KeyType': 'RANGE'
                    },
                ],
                'Projection': {
                    'ProjectionType': 'ALL'
                },
                'ProvisionedThroughput': {
                    'ReadCapacityUnits': 2,
                    'WriteCapacityUnits': 2
                }
            }
        ],
        ProvisionedThroughput={
            'ReadCapacityUnits': 1,
            'WriteCapacityUnits': 1
        }
    )


def put_data_dynamodb():
    conn = boto3.client(
        'dynamodb',
        region_name='us-east-1',
        aws_access_key_id='mock',
        aws_secret_access_key='mock',
    )
    conn.put_item(
        TableName=BOOKINGS_MOCK_TABLE_NAME,
        Item={
            'bookingid': {'S': '1f290bf0-9be2-11eb-9326-b188c945553f'},
            'resourceid': {'S': 'f8216640-91a2-11eb-8ab9-57aa454facef'},
            'userid': {'S': 'bf6dbddc-db2e-4f70-a892-1b165556dede'},
            'timestamp': {'S': '2021-03-30T21:57:49.860Z'},
            'starttimeepochtime': {'N': '1617278400'}
        }
    )
    conn.put_item(
        TableName=BOOKINGS_MOCK_TABLE_NAME,
        Item={
            'bookingid': {'S': '31a9f940-1234-5678-1234-67837e2c40b0'},
            'resourceid': {'S': '86f0b180-9be1-11eb-a305-35487c0301a7'},
            'userid': {'S': '123456'},
            'timestamp': {'S': '2021-03-30T21:57:49.860Z'},
            'starttimeepochtime': {'N': '1617278400'}
        }
    )


@patch.dict(os.environ, {'BOOKINGS_TABLE': BOOKINGS_MOCK_TABLE_NAME, 'AWS_XRAY_CONTEXT_MISSING': 'LOG_ERROR'})
def test_get_bookings_by_user():
    with setup_test_environment():
        from src.api import bookings
        with open('./events/event-get-bookings-by-user.json', 'r') as f:
            apigw_event = json.load(f)
        expected_response = [
            {
                'bookingid': '1f290bf0-9be2-11eb-9326-b188c945553f',
                'resourceid': 'f8216640-91a2-11eb-8ab9-57aa454facef',
                'userid': 'bf6dbddc-db2e-4f70-a892-1b165556dede',
                'timestamp': '2021-03-30T21:57:49.860Z',
                'starttimeepochtime': 1617278400
            }
        ]
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 200
        data = json.loads(ret['body'])
        assert data == expected_response


def test_get_bookings_by_resource():
    with setup_test_environment():
        from src.api import bookings
        with open('./events/event-get-bookings-by-resource.json', 'r') as f:
            apigw_event = json.load(f)
        expected_response = [
            {
                'bookingid': '31a9f940-1234-5678-1234-67837e2c40b0',
                'resourceid': '86f0b180-9be1-11eb-a305-35487c0301a7',
                'userid': '123456',
                'timestamp': '2021-03-30T21:57:49.860Z',
                'starttimeepochtime': 1617278400
            }
        ]
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 200
        data = json.loads(ret['body'])
        assert data == expected_response


def test_get_single_booking():
    with setup_test_environment():
        from src.api import bookings
        with open('./events/event-get-booking-by-id.json', 'r') as f:
            apigw_event = json.load(f)
        expected_response = {
            'bookingid': '1f290bf0-9be2-11eb-9326-b188c945553f',
            'resourceid': 'f8216640-91a2-11eb-8ab9-57aa454facef',
            'userid': 'bf6dbddc-db2e-4f70-a892-1b165556dede',
            'timestamp': '2021-03-30T21:57:49.860Z',
            'starttimeepochtime': 1617278400
        }
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 200
        data = json.loads(ret['body'])
        assert data == expected_response


def test_get_single_booking_wrong_id():
    with setup_test_environment():
        from src.api import bookings
        with open('./events/event-get-booking-by-id.json', 'r') as f:
            apigw_event = json.load(f)
            apigw_event['pathParameters']['bookingid'] = '123456789'
        expected_response = {}
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 200
        data = json.loads(ret['body'])
        assert data == expected_response


@patch('uuid.uuid4', mock_uuid)
@pytest.mark.freeze_time('2001-01-01')
def test_add_booking():
    with setup_test_environment():
        from src.api import bookings
        with open('./events/event-put-booking.json', 'r') as f:
            apigw_event = json.load(f)
        expected_response = json.loads(apigw_event['body'])
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 200
        data = json.loads(ret['body'])
        assert data['resourceid'] == expected_response['resourceid']
        assert data['starttimeepochtime'] == expected_response['starttimeepochtime']
        assert data['userid'] == apigw_event['pathParameters']['userid']
        assert data['timestamp'] == '2001-01-01T00:00:00'
        assert data['bookingid'] == UUID_MOCK_VALUE


@pytest.mark.freeze_time('2001-01-01')
def test_add_booking_with_id():
    with setup_test_environment():
        from src.api import bookings
        with open('./events/event-put-booking.json', 'r') as f:
            apigw_event = json.load(f)
        expected_response = json.loads(apigw_event['body'])
        apigw_event['body'] = apigw_event['body'].replace('}', ', \"bookingid\":\"123456789\"}')
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 200
        data = json.loads(ret['body'])
        assert data['resourceid'] == expected_response['resourceid']
        assert data['starttimeepochtime'] == expected_response['starttimeepochtime']
        assert data['userid'] == apigw_event['pathParameters']['userid']
        assert data['timestamp'] == '2001-01-01T00:00:00'
        assert data['bookingid'] == '123456789'


def test_delete_booking():
    with setup_test_environment():
        from src.api import bookings
        with open('./events/event-delete-booking.json', 'r') as f:
            apigw_event = json.load(f)
            apigw_event['pathParameters']['bookingid'] = VICTIM_BOOKING_ID
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 200
        assert json.loads(ret['body']) == {}
        assert 'Item' not in bookings.ddbTable.get_item(Key={'bookingid': VICTIM_BOOKING_ID})


def test_get_another_users_booking_through_own_path_returns_empty():
    with setup_test_environment():
        from src.api import bookings
        apigw_event = as_caller(load_event('event-get-booking-by-id.json'), ATTACKER_USER_ID)
        apigw_event['pathParameters']['bookingid'] = VICTIM_BOOKING_ID
        ret = bookings.lambda_handler(apigw_event, '')
        # Same response as a booking that does not exist
        assert ret['statusCode'] == 200
        assert json.loads(ret['body']) == {}
        assert VICTIM_USER_ID not in ret['body']


def test_delete_another_users_booking_through_own_path_returns_404():
    with setup_test_environment():
        from src.api import bookings
        apigw_event = as_caller(load_event('event-delete-booking.json'), ATTACKER_USER_ID)
        apigw_event['pathParameters']['bookingid'] = VICTIM_BOOKING_ID
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 404
        stored = bookings.ddbTable.get_item(Key={'bookingid': VICTIM_BOOKING_ID})['Item']
        assert stored['userid'] == VICTIM_USER_ID


def test_delete_missing_booking_returns_404():
    with setup_test_environment():
        from src.api import bookings
        apigw_event = load_event('event-delete-booking.json')
        apigw_event['pathParameters']['bookingid'] = 'does-not-exist'
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 404


def test_put_booking_with_another_users_bookingid_returns_404():
    with setup_test_environment():
        from src.api import bookings
        apigw_event = as_caller(load_event('event-put-booking.json'), ATTACKER_USER_ID)
        body = json.loads(apigw_event['body'])
        body['bookingid'] = VICTIM_BOOKING_ID
        body['resourceid'] = 'attacker-resource'
        apigw_event['body'] = json.dumps(body)
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 404
        stored = bookings.ddbTable.get_item(Key={'bookingid': VICTIM_BOOKING_ID})['Item']
        assert stored['userid'] == VICTIM_USER_ID
        assert stored['resourceid'] == VICTIM_RESOURCE_ID


def test_put_booking_updates_your_own_booking():
    with setup_test_environment():
        from src.api import bookings
        apigw_event = load_event('event-put-booking.json')
        body = json.loads(apigw_event['body'])
        body['bookingid'] = VICTIM_BOOKING_ID
        body['starttimeepochtime'] = 1617282000
        apigw_event['body'] = json.dumps(body)
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 200
        stored = bookings.ddbTable.get_item(Key={'bookingid': VICTIM_BOOKING_ID})['Item']
        assert stored['userid'] == VICTIM_USER_ID
        assert stored['starttimeepochtime'] == 1617282000


@pytest.mark.parametrize('event_file', USER_ROUTE_EVENTS)
def test_user_routes_require_authenticated_caller(event_file):
    with setup_test_environment():
        from src.api import bookings
        apigw_event = load_event(event_file)
        apigw_event['requestContext'].pop('authorizer', None)
        apigw_event['pathParameters']['bookingid'] = VICTIM_BOOKING_ID
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 403
        assert VICTIM_RESOURCE_ID not in ret['body']
        stored = bookings.ddbTable.get_item(Key={'bookingid': VICTIM_BOOKING_ID})['Item']
        assert stored['userid'] == VICTIM_USER_ID


@pytest.mark.parametrize('event_file', USER_ROUTE_EVENTS)
def test_user_routes_reject_caller_not_matching_path(event_file):
    with setup_test_environment():
        from src.api import bookings
        # Path still names the victim, the authenticated caller is someone else
        apigw_event = set_authorizer(load_event(event_file), ATTACKER_USER_ID)
        apigw_event['pathParameters']['bookingid'] = VICTIM_BOOKING_ID
        ret = bookings.lambda_handler(apigw_event, '')
        assert ret['statusCode'] == 403
        assert VICTIM_RESOURCE_ID not in ret['body']
        stored = bookings.ddbTable.get_item(Key={'bookingid': VICTIM_BOOKING_ID})['Item']
        assert stored['userid'] == VICTIM_USER_ID
