"""
Shared caller-identity and CORS helpers for the pricing and reports APIs.

Authentication happens in API Gateway: every non-OPTIONS method uses the
Cognito user pool authorizer, so requests without a valid ID token never
reach these functions. This module handles authorization, deciding what an
authenticated caller is allowed to do, from the verified token claims.
"""

import os
from dataclasses import dataclass

ADMIN_GROUP = os.environ.get("ADMIN_GROUP", "admins")
CUSTOMER_ID_CLAIM = "custom:customerId"

# Comma-separated list of browser origins allowed to call the API,
# e.g. "https://billing.example.com,https://admin.example.com".
# Empty means no cross-origin browser access. "*" is ignored on purpose.
ALLOWED_ORIGINS = frozenset(
    o.strip().rstrip("/")
    for o in os.environ.get("ALLOWED_ORIGINS", "").split(",")
    if o.strip() and o.strip() != "*"
)

ALLOWED_HEADERS = "Authorization,Content-Type"


@dataclass(frozen=True)
class Caller:
    username: str
    is_admin: bool
    customer_id: str | None


def get_caller(event):
    """Build the caller from the claims the Cognito authorizer verified.

    Returns None if the request has no verified claims, which only happens
    if a method was deployed without the authorizer. Callers treat None as
    unauthorized.
    """
    claims = ((event.get("requestContext") or {}).get("authorizer") or {}).get("claims")
    if not claims:
        return None
    groups = _parse_groups(claims.get("cognito:groups"))
    customer_id = (claims.get(CUSTOMER_ID_CLAIM) or "").strip() or None
    return Caller(
        username=claims.get("cognito:username") or claims.get("sub", ""),
        is_admin=ADMIN_GROUP in groups,
        customer_id=customer_id,
    )


def _parse_groups(value):
    # API Gateway passes claims as strings. Multiple groups can arrive as
    # "a,b" or "[a b]" depending on the integration, so accept both.
    if not value:
        return set()
    if isinstance(value, list):
        return set(value)
    return {g for g in value.strip("[]").replace(",", " ").split() if g}


def _origin(event):
    for name, value in (event.get("headers") or {}).items():
        if name.lower() == "origin":
            return (value or "").rstrip("/")
    return None


def cors_headers(event):
    """CORS headers for an allowed Origin; empty for anything else."""
    origin = _origin(event)
    if origin and origin in ALLOWED_ORIGINS:
        return {"Access-Control-Allow-Origin": origin, "Vary": "Origin"}
    return {"Vary": "Origin"} if ALLOWED_ORIGINS else {}


def add_cors_headers(event, response):
    response.setdefault("headers", {}).update(cors_headers(event))
    return response


def preflight(event, allowed_methods):
    """Answer a CORS preflight. Browsers send no credentials on preflight."""
    headers = cors_headers(event)
    if "Access-Control-Allow-Origin" not in headers:
        return {"statusCode": 403, "headers": headers, "body": ""}
    headers.update({
        "Access-Control-Allow-Methods": allowed_methods,
        "Access-Control-Allow-Headers": ALLOWED_HEADERS,
        "Access-Control-Max-Age": "600",
    })
    return {"statusCode": 204, "headers": headers, "body": ""}
