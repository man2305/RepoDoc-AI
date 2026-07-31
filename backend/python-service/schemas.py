import json
import re
from typing import Optional

from pydantic import BaseModel, Field, ValidationError


class Feature(BaseModel):
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)


class Improvement(BaseModel):
    area: str = Field(min_length=1)
    description: str = Field(min_length=1)


class RouteInfo(BaseModel):
    endpoint: str = Field(min_length=1)
    purpose: str = Field(min_length=1)


class EnrichedRoute(BaseModel):
    method: Optional[str] = None
    endpoint: str = Field(min_length=1)
    purpose: str = Field(min_length=1)
    handler: Optional[str] = None


def extract_json_objects(text):
    """Find the outermost JSON array/object in text using bracket matching.

    Handles code fences, prose before/after the JSON, and multiple JSON blocks.
    Returns a list of successfully parsed JSON values (dicts/lists).
    """
    if not text:
        return []

    text = text.strip()

    # strip code fences
    if text.startswith('```'):
        text = re.sub(r'^```[a-zA-Z]*\n?', '', text)
        text = re.sub(r'\n?```$', '', text)

    results = []
    i = 0
    while i < len(text):
        if text[i] not in '[{':
            i += 1
            continue

        depth = 0
        in_string = False
        escape = False
        start = i

        for j in range(i, len(text)):
            ch = text[j]
            if in_string:
                if escape:
                    escape = False
                elif ch == '\\':
                    escape = True
                elif ch == '"':
                    in_string = False
                continue

            if ch == '"':
                in_string = True
            elif ch == '[' or ch == '{':
                depth += 1
            elif ch == ']' or ch == '}':
                depth -= 1
                if depth == 0:
                    try:
                        value = json.loads(text[start:j + 1])
                        results.append(value)
                    except json.JSONDecodeError:
                        pass
                    i = j + 1
                    break

        if depth != 0:
            break

    return results


def validate_features(text):
    """Parse and validate LLM output as a list of Feature objects."""
    values = extract_json_objects(text)
    valid = []
    for value in values:
        items = value if isinstance(value, list) else [value]
        for item in items:
            if not isinstance(item, dict):
                continue
            try:
                feature = Feature(**item)
                if feature.title and feature.description:
                    valid.append(feature.model_dump())
            except ValidationError:
                continue
    return valid


def validate_improvements(text):
    """Parse and validate LLM output as a list of Improvement objects."""
    values = extract_json_objects(text)
    valid = []
    for value in values:
        items = value if isinstance(value, list) else [value]
        for item in items:
            if not isinstance(item, dict):
                continue
            try:
                improvement = Improvement(**item)
                if improvement.area and improvement.description:
                    valid.append(improvement.model_dump())
            except ValidationError:
                continue
    return valid


def validate_routes(text, routes):
    """Parse and validate LLM output as RouteInfo objects, then merge onto routes."""
    values = extract_json_objects(text)
    purpose_map = {}
    for value in values:
        items = value if isinstance(value, list) else [value]
        for item in items:
            if not isinstance(item, dict):
                continue
            try:
                route_info = RouteInfo(**item)
                if route_info.endpoint and route_info.purpose:
                    purpose_map[route_info.endpoint] = route_info.purpose
            except ValidationError:
                continue

    enriched = []
    for r in routes:
        enriched.append({
            **r,
            'purpose': purpose_map.get(r.get('endpoint', ''), guess_route_purpose(r.get('endpoint', ''))),
        })
    return enriched


def guess_route_purpose(endpoint):
    if not endpoint:
        return ''
    lower = endpoint.lower()

    auth_patterns = {
        r'/login|/signin': 'Authenticate user credentials and return JWT token',
        r'/register|/signup': 'Register a new user account with email and password',
        r'/logout': 'Terminate user session and invalidate refresh token',
        r'/forgot-password': 'Send password reset email to user',
        r'/reset-password': 'Set new password using reset token from email',
        r'/verify-email': 'Verify user email address via token',
        r'/refresh-token': 'Generate new access token from refresh token',
    }
    for pattern, desc in auth_patterns.items():
        if re.search(pattern, lower):
            return desc

    if 'posts' in lower.split('/'):
        if re.search(r'/:id/like', lower): return 'Increment like count on a post'
        if re.search(r'/:id/unlike', lower): return 'Decrement like count on a post'
        if re.search(r'/:id/comments|/:postid/comments', lower): return 'Get or add comments on a specific post'
        if re.search(r'/:id', lower): return 'Get, update, or delete a specific post by ID'
        if re.search(r'/(search|tag|tags)', lower): return 'Search or filter posts by tag or query'
        if re.search(r'post$', lower): return 'Create a new post or list all published posts'

    if 'users' in lower.split('/'):
        if re.search(r'/:id', lower): return 'Get, update, or delete a specific user by ID'
        if re.search(r'user$', lower): return 'List all users or create a new user'

    if 'auth' in lower.split('/'):
        if re.search(r'/login', lower): return 'Authenticate user credentials and return JWT token'
        if re.search(r'/register|/signup', lower): return 'Register a new user account'
        if re.search(r'/logout', lower): return 'Terminate user session'

    if re.search(r'/:id/like', lower): return 'Like or upvote a resource'
    if re.search(r'/:id/unlike', lower): return 'Unlike or remove upvote from a resource'
    if re.search(r'/:id/comments', lower): return 'Get or add comments on a resource'
    if re.search(r'/:id', lower): return 'Get, update, or delete a specific resource by ID'

    if re.search(r'/upload', lower): return 'Upload file with validation'
    if re.search(r'/search', lower): return 'Search resources by query parameters'
    if re.search(r'/admin', lower): return 'Admin-only operation requiring elevated privileges'
    if re.search(r'/health', lower): return 'Health check endpoint for monitoring'
    if re.search(r'/status', lower): return 'Service status check'

    return ''
