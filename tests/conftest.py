"""Shared by every test."""

import os

import pytest


def pytest_configure(config) -> None:
    config.addinivalue_line("markers", "slow: takes more than a few seconds; leave out with -m 'not slow'")
    config.addinivalue_line("markers", "account: Cocoon starts with a false Google on this computer, and writes down what would leave")


def pytest_collection_modifyitems(config, items) -> None:
    """`COCOON_PART=1/2` keeps every other test, `2/2` the others: two computers share one collection."""
    asked = os.environ.get("COCOON_PART")
    if not asked:
        return
    part, _, parts = asked.partition("/")
    if not (part.isdigit() and parts.isdigit() and 1 <= int(part) <= int(parts)):
        raise pytest.UsageError(f"COCOON_PART is « 1/2 » or the like, not « {asked} »")
    mine = items[int(part) - 1 :: int(parts)]
    kept = {id(item) for item in mine}
    config.hook.pytest_deselected(items=[item for item in items if id(item) not in kept])
    items[:] = mine
