"""Loads the untouched business logic from core/gomobile.py.

The original Streamlit UI code is never executed: we strip the router section
and provide a no-op `streamlit` module so `import streamlit as st` is harmless.
Only the pure functions (Excel/CSV processing, report generation, API helpers)
are exposed to the FastAPI layer.
"""

from __future__ import annotations

import sys
import types
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
CORE_DIR = BACKEND_DIR / "core"
GOMOBILE_FILE = CORE_DIR / "gomobile.py"

_ROUTER_MARKER = "# ROUTEUR PRINCIPAL (MENU)"
_SESSION_STATE: dict = {}


class _NoOp:
    """A callable/attribute sink that safely absorbs any Streamlit call."""

    def __init__(self, name: str = "stub") -> None:
        self._name = name

    def __call__(self, *args, **kwargs):
        return None

    def __getattr__(self, name: str):
        if name == "session_state":
            return _SESSION_STATE
        return _NoOp(f"{self._name}.{name}")

    def __bool__(self) -> bool:
        return False

    def __iter__(self):
        return iter(())

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def __getitem__(self, key):
        return _NoOp(f"{self._name}[{key!r}]")


def _install_streamlit_stub() -> None:
    module = types.ModuleType("streamlit")
    module.__getattr__ = lambda name: (  # type: ignore[attr-defined]
        _SESSION_STATE if name == "session_state" else _NoOp(name)
    )
    sys.modules["streamlit"] = module
    sys.modules["streamlit.components"] = _NoOp("streamlit.components")
    sys.modules["streamlit.components.v1"] = _NoOp("streamlit.components.v1")


def load_core() -> dict:
    """Return the namespace of gomobile.py with only its pure logic executed."""
    if str(CORE_DIR) not in sys.path:
        sys.path.insert(0, str(CORE_DIR))
    _install_streamlit_stub()

    source = GOMOBILE_FILE.read_text(encoding="utf-8")
    if _ROUTER_MARKER in source:
        source = source.split(_ROUTER_MARKER, 1)[0]

    namespace: dict = {
        "__name__": "gomobile_core",
        "__file__": str(GOMOBILE_FILE),
        "__package__": "",
    }
    exec(compile(source, str(GOMOBILE_FILE), "exec"), namespace)  # noqa: S102

    # Keep the persistent mapping files next to the untouched scripts instead
    # of relying on the server's current working directory.
    codes_file = namespace.get("CODES_AGENCE_FILE")
    if codes_file and not str(codes_file).startswith(str(CORE_DIR)):
        namespace["CODES_AGENCE_FILE"] = str(CORE_DIR / Path(codes_file).name)

    return namespace


core = load_core()
