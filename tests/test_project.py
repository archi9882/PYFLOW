"""Whole-project scan for Godeye: folders, files, definitions and the links between them."""

import textwrap

import pytest

from pyflow.project import scan_project

FILES = {
    "app/__init__.py": "",
    "app/api.py": """
        \"\"\"Entry point for the desktop app.\"\"\"
        from contracts import Project
        import engine.urban.inp as inp

        class Api:
            def open(self, path):
                project = Project(path)
                return self.check(inp.read(path, strict=True))

            def check(self, model):
                return model
    """,
    "contracts/__init__.py": """
        \"\"\"Shared data types.\"\"\"
        from contracts.project import Project
    """,
    "contracts/project.py": """
        class Project:
            def __init__(self, path: str):
                self.path = path
    """,
    "engine/urban/__init__.py": '"""Urban drainage."""\n',
    "engine/urban/inp.py": """
        from ..river import steady
        from . import helpers

        def read(path: str, *sections, strict: bool = False, **options) -> dict:
            \"\"\"Read an .inp file.

            Longer text.
            \"\"\"
            helpers.clean(path)
            return steady.solve(path)
    """,
    "engine/urban/helpers.py": "def clean(text):\n    return text.strip()\n",
    "engine/river/steady.py": "def solve(x):\n    return x\n",
    "engine/river/test_steady.py": "from engine.river.steady import solve\n",
    "engine/broken.py": "def f(:\n",
    ".venv/lib/skip.py": "x = 1\n",
}


@pytest.fixture
def project(tmp_path):
    for name, text in FILES.items():
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(textwrap.dedent(text), encoding="utf-8")
    return scan_project(str(tmp_path))


def test_modules_are_paths_without_py_and_skip_hidden_folders(project):
    assert sorted(project["modules"]) == [
        "app/__init__", "app/api", "contracts/__init__", "contracts/project",
        "engine/river/steady", "engine/urban/__init__", "engine/urban/helpers", "engine/urban/inp"]
    assert project["modules"]["app/api"]["path"] == "app/api.py"
    assert project["modules"]["app/api"]["doc"] == "Entry point for the desktop app."


def test_test_files_and_files_that_do_not_parse_are_listed_not_dropped(project):
    assert project["tests"] == ["engine/river/test_steady"]
    assert [u["path"] for u in project["unparsed"]] == ["engine/broken.py"]
    assert project["unparsed"][0]["error"]


def test_imports_reach_the_named_local_module(project):
    mods = project["modules"]
    assert mods["app/api"]["imports"] == ["contracts/__init__", "engine/urban/inp"]
    assert mods["engine/urban/inp"]["imports"] == ["engine/river/steady", "engine/urban/helpers"]


def test_folders_and_links(project):
    assert sorted(project["folders"]) == ["app", "contracts", "engine/river", "engine/urban"]
    assert project["links"] == [["app", "contracts"], ["app", "engine/urban"], ["engine/urban", "engine/river"]]
    urban = project["folders"]["engine/urban"]
    assert urban["doc"] == "Urban drainage."
    assert urban["modules"] == ["engine/urban/__init__", "engine/urban/helpers", "engine/urban/inp"]
    assert urban["uses"] == ["engine/river"] and urban["used_by"] == ["app"]


def test_definitions_with_parameters(project):
    defs = {d["id"]: d for d in project["modules"]["engine/urban/inp"]["defs"]}
    read = defs["engine/urban/inp:read"]
    assert (read["kind"], read["line"], read["doc"], read["returns"]) == ("function", 5, "Read an .inp file.", "dict")
    assert read["params"] == [
        {"name": "path", "kind": "positional", "annotation": "str", "default": None},
        {"name": "sections", "kind": "*", "annotation": None, "default": None},
        {"name": "strict", "kind": "keyword", "annotation": "bool", "default": "False"},
        {"name": "options", "kind": "**", "annotation": None, "default": None},
    ]


def test_methods_belong_to_their_class(project):
    defs = {d["id"]: d for d in project["modules"]["app/api"]["defs"]}
    assert defs["app/api:Api"]["kind"] == "class" and defs["app/api:Api"]["parent"] is None
    assert defs["app/api:Api.open"]["kind"] == "method"
    assert defs["app/api:Api.open"]["parent"] == "app/api:Api"
    assert [p["name"] for p in defs["app/api:Api.open"]["params"]] == ["self", "path"]


def test_calls_follow_imports_reexports_and_self(project):
    calls = {(c["source"], c["target"]) for c in project["calls"]}
    assert ("app/api:Api.open", "contracts/project:Project") in calls     # through contracts/__init__
    assert ("app/api:Api.open", "engine/urban/inp:read") in calls         # import a.b.c as m; m.f()
    assert ("app/api:Api.open", "app/api:Api.check") in calls             # self.check()
    assert ("engine/urban/inp:read", "engine/urban/helpers:clean") in calls   # from . import helpers
    assert ("engine/urban/inp:read", "engine/river/steady:solve") in calls    # from ..river import steady
    assert len(calls) == 5


def test_call_lines(project):
    line = {(c["source"], c["target"]): c["lines"] for c in project["calls"]}
    assert line[("app/api:Api.open", "engine/urban/inp:read")] == [9]
