import logging

import pytest
from starlette.requests import Request

from family_api.config import get_settings
from family_api.security.client_key import client_key

SECRET = "shared-between-web-and-api"
DIRECT = "10.0.0.1"


def _request(**headers: str) -> Request:
    raw = [(k.replace("_", "-").encode(), v.encode("latin-1")) for k, v in headers.items()]
    return Request({"type": "http", "headers": raw, "client": (DIRECT, 1234)})


@pytest.fixture(autouse=True)
def _secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "web_proxy_secret", SECRET)


def test_the_web_names_the_visitor() -> None:
    assert client_key(_request(x_client_ip="203.0.113.7", x_proxy_secret=SECRET)) == "203.0.113.7"


def test_an_ipv6_visitor_counts_as_their_network() -> None:
    """A home gets a whole /64, so one address each would be one limit each."""
    keys = {
        client_key(_request(x_client_ip=ip, x_proxy_secret=SECRET))
        for ip in ("2001:db8:1:2::1", "2001:db8:1:2:ffff:ffff:ffff:ffff", "2001:DB8:1:2::9%eth0")
    }
    assert keys == {"2001:db8:1:2::/64"}
    other = client_key(_request(x_client_ip="2001:db8:1:3::1", x_proxy_secret=SECRET))
    assert other == "2001:db8:1:3::/64"


def test_an_ipv4_written_as_ipv6_is_that_ipv4() -> None:
    """Otherwise every IPv4 visitor would share the network ::/64."""
    mapped = _request(x_client_ip="::ffff:203.0.113.7", x_proxy_secret=SECRET)
    assert client_key(mapped) == "203.0.113.7"


@pytest.mark.parametrize("secret", ["wrong", "", "clavé"])
def test_a_wrong_secret_is_ignored_and_logged_without_values(
    secret: str, caplog: pytest.LogCaptureFixture
) -> None:
    key = client_key(_request(x_client_ip="203.0.113.7", x_proxy_secret=secret))
    assert key == DIRECT
    assert [r.levelno for r in caplog.records] == [logging.WARNING]
    assert "WEB_PROXY_SECRET" in caplog.text
    assert "203.0.113.7" not in caplog.text
    assert SECRET not in caplog.text
    assert not secret or secret not in caplog.text


def test_a_missing_secret_is_logged_too(caplog: pytest.LogCaptureFixture) -> None:
    assert client_key(_request(x_client_ip="203.0.113.7")) == DIRECT
    assert len(caplog.records) == 1


@pytest.mark.parametrize("address", ["", "not-an-ip", "203.0.113.7, 198.51.100.1"])
def test_an_invalid_address_is_ignored(address: str) -> None:
    assert client_key(_request(x_client_ip=address, x_proxy_secret=SECRET)) == DIRECT


def test_without_a_secret_configured_the_headers_mean_nothing(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(get_settings(), "web_proxy_secret", "")
    assert client_key(_request(x_client_ip="203.0.113.7", x_proxy_secret="")) == DIRECT
    assert not caplog.records


def test_a_plain_request_counts_by_its_connection(caplog: pytest.LogCaptureFixture) -> None:
    assert client_key(_request()) == DIRECT
    assert client_key(Request({"type": "http", "headers": [], "client": None})) == "unknown"
    assert not caplog.records
