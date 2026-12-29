"""The whole of Cocoon as a person uses it: the real gateway, a scripted assistant, a real browser.

The journeys live in tests/e2e, one file a subject. They need `npm run build` in packages/desktop.
Quick ones only: `pytest tests/test_workspace_e2e.py -m "not slow"`.
`COCOON_SCREENSHOT_DIR=<folder>` keeps a picture of the last screen of each.
"""

import pytest

pytest.importorskip("playwright.sync_api")
pytest.register_assert_rewrite(
    "e2e.server", "e2e.person", "e2e.journey_start", "e2e.journey_text", "e2e.journey_office",
    "e2e.journey_sources", "e2e.journey_links", "e2e.journey_layout", "e2e.journey_approvals", "e2e.journey_keep",
    "e2e.journey_remove", "e2e.journey_save", "e2e.journey_access", "e2e.journey_sheet",
    "e2e.journey_write", "e2e.journey_slides", "e2e.journey_composer", "e2e.journey_settings", "e2e.journey_open",
    "e2e.journey_home", "e2e.journey_email", "e2e.journey_ways",
    "e2e.journey_told", "e2e.journey_outside", "e2e.journey_many", "e2e.journey_compose", "e2e.journey_compared",
    "e2e.journey_versions", "e2e.journey_sourced", "e2e.journey_form", "e2e.journey_pdf_form", "e2e.journey_invoices",
    "e2e.journey_waiting", "e2e.journey_window", "e2e.journey_fast", "e2e.journey_find", "e2e.journey_lose", "e2e.journey_by_hand", "e2e.journey_pressed", "e2e.journey_speak", "e2e.journey_voice", "e2e.journey_memory", "e2e.journey_meeting",
)

from e2e.fixtures import browser, cocoon, locale, people, person  # noqa: E402, F401
from e2e.journey_access import *  # noqa: E402, F403
from e2e.journey_approvals import *  # noqa: E402, F403
from e2e.journey_compose import *  # noqa: E402, F403
from e2e.journey_compared import *  # noqa: E402, F403
from e2e.journey_versions import *  # noqa: E402, F403
from e2e.journey_sourced import *  # noqa: E402, F403
from e2e.journey_composer import *  # noqa: E402, F403
from e2e.journey_email import *  # noqa: E402, F403
from e2e.journey_fast import *  # noqa: E402, F403
from e2e.journey_find import *  # noqa: E402, F403
from e2e.journey_form import *  # noqa: E402, F403
from e2e.journey_pdf_form import *  # noqa: E402, F403
from e2e.journey_home import *  # noqa: E402, F403
from e2e.journey_invoices import *  # noqa: E402, F403
from e2e.journey_keep import *  # noqa: E402, F403
from e2e.journey_layout import *  # noqa: E402, F403
from e2e.journey_links import *  # noqa: E402, F403
from e2e.journey_many import *  # noqa: E402, F403
from e2e.journey_memory import *  # noqa: E402, F403
from e2e.journey_meeting import *  # noqa: E402, F403
from e2e.journey_office import *  # noqa: E402, F403
from e2e.journey_open import *  # noqa: E402, F403
from e2e.journey_outside import *  # noqa: E402, F403
from e2e.journey_remove import *  # noqa: E402, F403
from e2e.journey_save import *  # noqa: E402, F403
from e2e.journey_settings import *  # noqa: E402, F403
from e2e.journey_sheet import *  # noqa: E402, F403
from e2e.journey_slides import *  # noqa: E402, F403
from e2e.journey_sources import *  # noqa: E402, F403
from e2e.journey_start import *  # noqa: E402, F403
from e2e.journey_text import *  # noqa: E402, F403
from e2e.journey_by_hand import *  # noqa: E402, F403
from e2e.journey_pressed import *  # noqa: E402, F403
from e2e.journey_speak import *  # noqa: E402, F403
from e2e.journey_voice import *  # noqa: E402, F403
from e2e.journey_lose import *  # noqa: E402, F403
from e2e.journey_told import *  # noqa: E402, F403
from e2e.journey_waiting import *  # noqa: E402, F403
from e2e.journey_ways import *  # noqa: E402, F403
from e2e.journey_window import *  # noqa: E402, F403
from e2e.journey_write import *  # noqa: E402, F403
