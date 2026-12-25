"""Shared by every test."""


def pytest_configure(config) -> None:
    config.addinivalue_line("markers", "slow: takes more than a few seconds; leave out with -m 'not slow'")
    config.addinivalue_line("markers", "account: Cocoon starts with a false Google on this computer, and writes down what would leave")
