import logging
import secrets
from ipaddress import IPv6Address, IPv6Network, ip_address

from fastapi import Request

from family_api.config import get_settings

logger = logging.getLogger(__name__)


def client_key(request: Request) -> str:
    """Who a rate limit counts.

    Everything reaches the API from the web's server, so the connection's own
    address is the same for every visitor. The web sends the visitor's, and the
    shared secret proves it was the web that wrote it.
    """
    direct = request.client.host if request.client else "unknown"
    address = request.headers.get("x-client-ip")
    expected = get_settings().web_proxy_secret
    if address is None or not expected:
        return direct
    # As bytes: compare_digest refuses text outside ASCII.
    received = request.headers.get("x-proxy-secret", "")
    if not secrets.compare_digest(received.encode(), expected.encode()):
        logger.warning(
            "Ignored X-Client-IP: X-Proxy-Secret does not match WEB_PROXY_SECRET. "
            "Attempts are being counted by connection."
        )
        return direct
    try:
        ip = ip_address(address)
    except ValueError:
        return direct
    if not isinstance(ip, IPv6Address):
        return str(ip)
    if ip.ipv4_mapped is not None:
        return str(ip.ipv4_mapped)
    # One home gets a whole /64, and may use a new address for every request.
    return str(IPv6Network((int(ip), 64), strict=False))
