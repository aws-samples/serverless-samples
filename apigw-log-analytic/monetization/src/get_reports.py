"""
API for retrieving usage reports. Supports listing reports,
filtering by customer/period, and fetching a single report.

Access is scoped by the caller's verified Cognito claims:
  - Admins (members of the admin group) can list and read every report.
  - Tenants (users with a custom:customerId attribute) can only list and
    read reports for that customerId. Fields meant for the API owner, such
    as the subscription profitability section, are removed, and no download
    URL is returned because the stored S3 copy contains those fields.
  - Anyone else gets 403.
"""

import os
import json
import boto3
from decimal import Decimal

from api_common import add_cors_headers, get_caller, preflight

dynamodb = boto3.resource("dynamodb")
s3 = boto3.client("s3")

REPORTS_TABLE = os.environ["REPORTS_TABLE"]
REPORTS_BUCKET = os.environ["REPORTS_BUCKET"]

# Report fields only the API owner should see.
OWNER_ONLY_FIELDS = ("profitability",)

table = dynamodb.Table(REPORTS_TABLE)


def handler(event, context):
    if event["httpMethod"] == "OPTIONS":
        return preflight(event, "GET,OPTIONS")
    return add_cors_headers(event, _route(event))


def _route(event):
    caller = get_caller(event)
    if caller is None:
        return _response(401, {"error": "Unauthorized"})
    if not caller.is_admin and not caller.customer_id:
        return _response(403, {"error": "Forbidden"})

    path_params = event.get("pathParameters") or {}
    query_params = event.get("queryStringParameters") or {}
    report_id = path_params.get("reportId")

    if report_id:
        return _get_report(caller, report_id)
    return _list_reports(caller, query_params)


def _list_reports(caller, query_params):
    customer_id = query_params.get("customerId")
    billing_period = query_params.get("billingPeriod")

    if not caller.is_admin:
        if customer_id and customer_id != caller.customer_id:
            return _response(403, {"error": "Forbidden"})
        customer_id = caller.customer_id

    if customer_id:
        key_expr = "customerId = :cid"
        values = {":cid": customer_id}
        if billing_period:
            key_expr += " AND billingPeriod = :bp"
            values[":bp"] = billing_period
        result = table.query(
            IndexName="customer-period-index",
            KeyConditionExpression=key_expr,
            ExpressionAttributeValues=values,
        )
    else:
        # Only admins reach this branch: tenants always have customer_id set.
        result = table.scan()

    items = _decimals(result.get("Items", []))
    summaries = [{
        "reportId": r["reportId"],
        "customerId": r["customerId"],
        "billingPeriod": r["billingPeriod"],
        "pricingModel": r.get("pricingModel", ""),
        "estimatedTotal": r.get("estimatedTotal", 0),
        "totalRequests": r.get("usage", {}).get("totalRequests", 0),
        "generatedAt": r.get("generatedAt", ""),
    } for r in items]

    return _response(200, {"reports": summaries})


def _get_report(caller, report_id):
    item = table.get_item(Key={"reportId": report_id}).get("Item")
    # Return the same 404 for a missing report and for another tenant's
    # report, so tenants can't probe which report IDs exist.
    if not item or not (caller.is_admin or item.get("customerId") == caller.customer_id):
        return _response(404, {"error": f"Report '{report_id}' not found"})

    report = _decimals(item)
    if not caller.is_admin:
        for field in OWNER_ONLY_FIELDS:
            report.pop(field, None)
        return _response(200, report)

    s3_key = f"reports/{report['billingPeriod']}/{report['customerId']}/{report_id}.json"
    try:
        report["downloadUrl"] = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": REPORTS_BUCKET, "Key": s3_key},
            ExpiresIn=3600,
        )
    except Exception:
        report["downloadUrl"] = None

    return _response(200, report)


def _response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, default=str),
    }


def _decimals(obj):
    if isinstance(obj, list):
        return [_decimals(i) for i in obj]
    if isinstance(obj, dict):
        return {k: _decimals(v) for k, v in obj.items()}
    if isinstance(obj, Decimal):
        return float(obj)
    return obj
